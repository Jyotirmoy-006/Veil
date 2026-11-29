import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {
  CLIPS_DIR,
  LONG_SAMPLE_PATH,
  REPO_ROOT,
  TIMELINE_PATH,
  ensureWorkDirs,
  getVideoUrls,
} from './config.mjs';

const require = createRequire(resolve(REPO_ROOT, 'package.json'));
const { chromium } = require('playwright-core');

function readCdpEndpoint() {
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const activePortPath = resolve(localAppData, 'Google\\Chrome\\User Data\\DevToolsActivePort');
    if (existsSync(activePortPath)) {
      const lines = readFileSync(activePortPath, 'utf-8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length >= 2) {
        return `ws://127.0.0.1:${lines[0]}${lines[1]}`;
      }
      if (lines.length === 1) {
        return `http://127.0.0.1:${lines[0]}`;
      }
    }
  }
  return 'http://127.0.0.1:9222';
}

async function waitForDevServer(url, timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Dev server did not become ready at ${url} within ${String(timeoutMs)}ms.`);
}

async function checkNanoAvailability(page) {
  return await page.evaluate(async () => {
    const lm = globalThis.LanguageModel;
    if (!lm || typeof lm.availability !== 'function') return 'unavailable';
    return await lm.availability({
      expectedInputs: [{ type: 'text', languages: ['en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
    });
  });
}

async function injectHarnessCursor(page) {
  await page.evaluate(() => {
    if (document.getElementById('__veil_harness_cursor')) return;
    const cursor = document.createElement('div');
    cursor.id = '__veil_harness_cursor';
    cursor.style.cssText =
      'position:fixed;z-index:99999;width:22px;height:22px;border-radius:50%;' +
      'background:rgba(31,93,58,0.85);border:3px solid #FBF8EE;pointer-events:none;' +
      'transform:translate(-50%,-50%);transition:left 0.35s ease,top 0.35s ease,transform 0.15s ease;' +
      'left:640px;top:360px;box-shadow:0 4px 12px rgba(0,0,0,0.25);';
    document.body.appendChild(cursor);
  });
}

async function moveAndClick(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) {
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.evaluate(
      ([cx, cy]) => {
        const el = document.getElementById('__veil_harness_cursor');
        if (el) {
          el.style.left = `${String(cx)}px`;
          el.style.top = `${String(cy)}px`;
          el.style.transform = 'translate(-50%,-50%) scale(0.85)';
          setTimeout(() => {
            el.style.transform = 'translate(-50%,-50%) scale(1)';
          }, 160);
        }
      },
      [x, y],
    );
    await page.waitForTimeout(420);
  }
  await locator.click();
}

function startGdigrabCapture(outPath) {
  const proc = spawn(
    'ffmpeg',
    [
      '-y',
      '-f',
      'gdigrab',
      '-framerate',
      '30',
      '-draw_mouse',
      '1',
      '-i',
      'desktop',
      '-vf',
      'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      outPath,
    ],
    { stdio: ['pipe', 'ignore', 'ignore'] },
  );
  return proc;
}

async function stopGdigrabCapture(proc) {
  if (!proc || proc.killed) return;
  await new Promise((resolveStop) => {
    const timer = setTimeout(() => {
      proc.kill();
      resolveStop();
    }, 4000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolveStop();
    });
    try {
      proc.stdin.write('q\n');
    } catch {
      proc.kill();
    }
  });
}

async function recordSingleScene(sceneId, fn) {
  const rawClipPath = resolve(CLIPS_DIR, `${sceneId}.raw.mp4`);
  const capProc = startGdigrabCapture(rawClipPath);
  await new Promise((r) => setTimeout(r, 350));
  const tStart = Date.now();
  try {
    const meta = await fn(() => (Date.now() - tStart) / 1000);
    const endSec = (Date.now() - tStart) / 1000;
    return { id: sceneId, rawClipPath, startSec: 0, endSec, ...meta };
  } finally {
    await stopGdigrabCapture(capProc);
  }
}

export async function recordScenes() {
  ensureWorkDirs();
  const urls = getVideoUrls();
  const useLive = !urls.liveIsPlaceholder && process.env.VIDEO_USE_LIVE === '1';
  const targetUrl = useLive ? urls.liveUrl : 'http://localhost:5173/';

  let devProc = null;
  if (!useLive) {
    devProc = spawn('npm', ['run', 'dev', '--', '--port', '5173'], {
      cwd: REPO_ROOT,
      shell: true,
      stdio: 'ignore',
    });
    await waitForDevServer(targetUrl);
  }

  const cdpEndpoint = readCdpEndpoint();
  const browser = await chromium.connectOverCDP(cdpEndpoint);
  const context = browser.contexts()[0];
  if (!context) {
    devProc?.kill();
    throw new Error('HARD_BLOCKER: Connected to Chrome CDP, but no browser context was found.');
  }

  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);

  try {
    // Maximize the new demo window cleanly (do not override width/height on scaled DPI displays)
    try {
      const { windowId } = await cdp.send('Browser.getWindowForTarget');
      await cdp.send('Browser.setWindowBounds', {
        windowId,
        bounds: { windowState: 'maximized' },
      });
    } catch {
      await page.setViewportSize({ width: 1920, height: 1080 });
    }

    await page.bringToFront();
    await page.goto(targetUrl, { waitUntil: 'networkidle' });

    const nanoState = await checkNanoAvailability(page);
    if (nanoState !== 'available') {
      throw new Error(
        `HARD_BLOCKER: Gemini Nano availability is "${String(nanoState)}" in your Chrome window (expected "available").`,
      );
    }

    await injectHarnessCursor(page);
    const timeline = { targetUrl, scenes: [] };

    // Scene 01: Problem (Home page)
    timeline.scenes.push(
      await recordSingleScene('01-problem', async () => {
        await page.waitForTimeout(3500);
        return { waits: [] };
      }),
    );

    // Scene 02: How it works (Hero + 3 steps + Status strip)
    timeline.scenes.push(
      await recordSingleScene('02-how-it-works', async () => {
        await page.evaluate(() => window.scrollTo({ top: 260, behavior: 'smooth' }));
        await page.waitForTimeout(3800);
        return { waits: [] };
      }),
    );

    // Scene 03: Redaction (Load Lab Report, show preview, toggle chip & back)
    timeline.scenes.push(
      await recordSingleScene('03-redaction', async () => {
        await moveAndClick(page, page.getByRole('button', { name: 'Try a sample' }));
        await page.waitForTimeout(1400);
        await page.evaluate(() => window.scrollTo({ top: 520, behavior: 'smooth' }));
        await page.waitForTimeout(1200);
        const firstChip = page.locator('.entity-chip').first();
        await moveAndClick(page, firstChip);
        await page.waitForTimeout(800);
        await moveAndClick(page, firstChip);
        await page.waitForTimeout(800);
        return { waits: [] };
      }),
    );

    // Scene 04: Offline on-device (tab-scoped CDP offline)
    timeline.scenes.push(
      await recordSingleScene('04-offline-on-device', async (elapsed) => {
        try {
          await cdp.send('Network.enable');
          await cdp.send('Network.emulateNetworkConditions', {
            offline: true,
            latency: 0,
            downloadThroughput: -1,
            uploadThroughput: -1,
          });
          await page.evaluate(() => window.dispatchEvent(new Event('offline')));
          await page.locator('.pill-offline').waitFor({ state: 'visible', timeout: 5000 });
          await page.waitForTimeout(700);
          console.log('Scene 04: clicking Explain document (offline Nano)...');
          await moveAndClick(page, page.getByRole('button', { name: 'Explain document' }));

          const waitStart = elapsed();
          await Promise.race([
            page.locator('.receipt-summary-strip').waitFor({ state: 'visible', timeout: 150_000 }),
            page
              .locator('.results-card .error-box')
              .waitFor({ state: 'visible', timeout: 150_000 }),
          ]);
          const waitEnd = elapsed();
          console.log(`Scene 04: Nano finished in ${(waitEnd - waitStart).toFixed(1)}s`);

          if (await page.locator('.results-card .error-box').count()) {
            const errTxt = await page.locator('.results-card .error-box').innerText();
            throw new Error(`HARD_BLOCKER: On-device offline inference failed: ${errTxt}`);
          }

          await page.waitForTimeout(1400);
          await moveAndClick(page, page.getByRole('tab', { name: 'Red flags' }));
          await page.waitForTimeout(1400);
          await moveAndClick(page, page.getByRole('tab', { name: 'Questions to ask' }));
          await page.waitForTimeout(1400);
          await moveAndClick(page, page.getByRole('button', { name: 'View full receipt' }));
          await page.waitForTimeout(1800);

          const summaryText = await page.locator('.receipt-summary-strip').innerText();
          return {
            summaryText,
            waits: [
              {
                startSec: waitStart,
                endSec: waitEnd,
                label: `Gemini Nano: ${(waitEnd - waitStart).toFixed(1)}s`,
              },
            ],
          };
        } finally {
          await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: 0,
            downloadThroughput: -1,
            uploadThroughput: -1,
          });
          await page.evaluate(() => window.dispatchEvent(new Event('online')));
        }
      }),
    );

    // Scene 05: Cloud with consent (long-sample.txt)
    timeline.scenes.push(
      await recordSingleScene('05-cloud-consent', async (elapsed) => {
        await page.locator('.pill-online').waitFor({ state: 'visible', timeout: 5000 });
        const longText = readFileSync(LONG_SAMPLE_PATH, 'utf-8');
        await page.locator('#doc-input').fill(longText);
        await page.waitForTimeout(900);
        await moveAndClick(page, page.getByRole('button', { name: 'Explain document' }));
        await page.locator('[role="dialog"]').waitFor({ state: 'visible', timeout: 5000 });
        await page.waitForTimeout(2200);
        console.log('Scene 05: clicking Send redacted text (Cloud)...');
        await moveAndClick(page, page.getByRole('button', { name: 'Send redacted text' }));

        const waitStart = elapsed();
        await Promise.race([
          page.locator('.receipt-summary-strip').waitFor({ state: 'visible', timeout: 90_000 }),
          page.locator('.results-card .error-box').waitFor({ state: 'visible', timeout: 90_000 }),
        ]);
        const waitEnd = elapsed();
        console.log(`Scene 05: Cloud finished in ${(waitEnd - waitStart).toFixed(1)}s`);

        if (await page.locator('.results-card .error-box').count()) {
          const errTxt = await page.locator('.results-card .error-box').innerText();
          throw new Error(`HARD_BLOCKER: Cloud inference failed: ${errTxt}`);
        }

        await page.waitForTimeout(1200);
        await moveAndClick(page, page.getByRole('button', { name: 'View full receipt' }));
        await page.waitForTimeout(2000);

        const summaryText = await page.locator('.receipt-summary-strip').innerText();
        return {
          summaryText,
          waits: [
            {
              startSec: waitStart,
              endSec: waitEnd,
              label: `Cloud Gemini: ${(waitEnd - waitStart).toFixed(1)}s`,
            },
          ],
        };
      }),
    );

    writeFileSync(TIMELINE_PATH, JSON.stringify(timeline, null, 2), 'utf-8');
    console.log('Recording complete. Timeline saved to', TIMELINE_PATH);
    return timeline;
  } finally {
    await cdp.detach().catch(() => {});
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
    devProc?.kill();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('scripts/video/record.mjs')) {
  void recordScenes().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
