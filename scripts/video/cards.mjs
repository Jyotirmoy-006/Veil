import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ARTIFACTS_DIR, REPO_ROOT, assertVideoUrlsEnv, ensureWorkDirs } from './config.mjs';

const require = createRequire(resolve(REPO_ROOT, 'package.json'));
const { chromium } = require('playwright-core');

function extractMermaidFromReadme(readmeText) {
  const marker = '```mermaid';
  const start = readmeText.indexOf(marker);
  if (start === -1) {
    return 'flowchart LR\n  Input --> Redact --> Route';
  }
  const bodyStart = start + marker.length;
  const end = readmeText.indexOf('```', bodyStart);
  if (end === -1) {
    return 'flowchart LR\n  Input --> Redact --> Route';
  }
  return readmeText.slice(bodyStart, end).trim() || 'flowchart LR\n  Input --> Redact --> Route';
}

function captureCoverageSummary() {
  const raw = execSync('npm run test:coverage', { cwd: REPO_ROOT, encoding: 'utf-8' });
  const lines = raw.split(/\r?\n/);
  const startIdx = lines.findIndex((l) => l.includes('Test Files'));
  const tableStart = Math.max(0, startIdx - 1);
  return lines.slice(tableStart, tableStart + 28).join('\n');
}

export async function renderArtifactCards() {
  ensureWorkDirs();
  const { liveUrl, repoUrl } = assertVideoUrlsEnv();
  const readme = readFileSync(resolve(REPO_ROOT, 'README.md'), 'utf-8');
  const mermaidSrc = extractMermaidFromReadme(readme);
  const coverageText = captureCoverageSummary();
  const iconSvg = readFileSync(resolve(REPO_ROOT, 'public/icon.svg'), 'utf-8');

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });

  // Scene 6: Engineering Card from real README & real npm run test:coverage
  await page.setContent(`
    <!doctype html>
    <html>
    <head>
      <style>
        body {
          margin: 0; width: 1920px; height: 1080px; background: #F6F1E3; color: #14261C;
          font-family: system-ui, -apple-system, sans-serif; padding: 56px 72px; box-sizing: border-box;
          display: flex; flex-direction: column; gap: 28px;
        }
        h1 { margin: 0; font-family: Georgia, serif; font-size: 46px; color: #1F5D3A; }
        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; flex: 1; }
        .card {
          background: #FFFDF6; border: 2px solid #E2DAC3; border-radius: 20px; padding: 28px;
          display: flex; flex-direction: column; gap: 16px;
        }
        h2 { margin: 0; font-size: 24px; color: #1F5D3A; }
        pre {
          margin: 0; background: #FBF8EE; border: 1px solid #E2DAC3; border-radius: 12px;
          padding: 18px; font-size: 16px; line-height: 1.45; overflow: hidden; white-space: pre-wrap;
        }
        ul { margin: 0; padding-left: 22px; font-size: 20px; line-height: 1.6; }
      </style>
    </head>
    <body>
      <h1>Under the Hood — Real Architecture, Coverage & Firebase Stack</h1>
      <div class="grid">
        <div class="card">
          <h2>Architecture (README.md Mermaid Source)</h2>
          <pre>${mermaidSrc.replace(/</g, '&lt;')}</pre>
          <h2>Firebase Products & Rules</h2>
          <ul>
            <li><strong>Firebase AI Logic</strong>: Hybrid ONLY_ON_DEVICE / ONLY_IN_CLOUD</li>
            <li><strong>App Check</strong>: ReCaptchaEnterpriseProvider on all cloud calls</li>
            <li><strong>Remote Config</strong>: Clamped limits + cloud kill switch</li>
            <li><strong>Anonymous Auth & Firestore</strong>: Opt-in placeholder-only history</li>
          </ul>
        </div>
        <div class="card">
          <h2>Live Test & Coverage Run (npm run test:coverage)</h2>
          <pre>${coverageText.replace(/</g, '&lt;')}</pre>
        </div>
      </div>
    </body>
    </html>
  `);
  await page.screenshot({ path: resolve(ARTIFACTS_DIR, 'scene-06-engineering.png') });

  // Scene 7: End Card
  await page.setContent(`
    <!doctype html>
    <html>
    <head>
      <style>
        body {
          margin: 0; width: 1920px; height: 1080px; background: #F6F1E3; color: #14261C;
          font-family: system-ui, -apple-system, sans-serif;
          display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 28px;
          text-align: center;
        }
        .logo svg { width: 120px; height: 120px; }
        h1 { margin: 0; font-family: Georgia, serif; font-size: 64px; color: #1F5D3A; }
        p { margin: 0; font-size: 28px; color: #53655A; max-width: 900px; }
        .links {
          background: #FFFDF6; border: 2px solid #E2DAC3; border-radius: 18px;
          padding: 24px 42px; display: flex; flex-direction: column; gap: 12px; font-size: 24px;
        }
        .tag {
          background: #E4ECD9; color: #1F5D3A; padding: 10px 24px; border-radius: 999px;
          font-weight: 700; font-size: 22px;
        }
      </style>
    </head>
    <body>
      <div class="logo">${iconSvg}</div>
      <h1>Veil</h1>
      <p>Understand any sensitive document without handing over your private data.</p>
      <div class="links">
        <div><strong>Live App:</strong> ${liveUrl}</div>
        <div><strong>Source Code:</strong> ${repoUrl}</div>
      </div>
      <div class="tag">#BuildHybridAI · Apache-2.0</div>
    </body>
    </html>
  `);
  await page.screenshot({ path: resolve(ARTIFACTS_DIR, 'scene-07-close.png') });

  // 1280x720 Thumbnail (cream/green, Veil logo mark + one-line value proposition, no blue)
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.setContent(`
    <!doctype html>
    <html>
    <head>
      <style>
        body {
          margin: 0; width: 1280px; height: 720px; background: #F6F1E3; color: #14261C;
          font-family: system-ui, -apple-system, sans-serif;
          display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px;
          text-align: center; padding: 48px; box-sizing: border-box;
        }
        .logo svg { width: 112px; height: 112px; }
        h1 { margin: 0; font-family: Georgia, serif; font-size: 72px; color: #1F5D3A; letter-spacing: -0.02em; }
        p { margin: 0; font-size: 30px; color: #14261C; max-width: 920px; line-height: 1.35; }
        .pill {
          background: #E4ECD9; color: #1F5D3A; border: 2px solid #C8D8B8;
          padding: 10px 24px; border-radius: 999px; font-weight: 700; font-size: 20px;
        }
      </style>
    </head>
    <body>
      <div class="logo">${iconSvg}</div>
      <h1>Veil</h1>
      <p>Understand any sensitive document without handing over your private data.</p>
      <div class="pill">Local PII Redaction · Gemini Nano · Consent-Gated Cloud</div>
    </body>
    </html>
  `);
  await page.screenshot({ path: resolve(REPO_ROOT, 'docs/video/thumbnail.png') });

  await browser.close();
  console.log('Rendered Engineering and End artifact cards.');
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('scripts/video/cards.mjs')) {
  void renderArtifactCards();
}
