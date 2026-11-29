import { assembleVideo } from './assemble.mjs';
import { renderArtifactCards } from './cards.mjs';
import { ensureWorkDirs, getVideoUrls } from './config.mjs';
import { runQa } from './qa.mjs';
import { recordScenes } from './record.mjs';
import { generateAllAudio } from './tts.mjs';

async function main() {
  ensureWorkDirs();
  const urls = getVideoUrls();
  if (urls.liveIsPlaceholder || urls.repoIsPlaceholder) {
    console.warn(
      'MANUAL: VIDEO_LIVE_URL and/or VIDEO_REPO_URL not set in .env.local; using placeholders.',
    );
  }

  const audioManifest = generateAllAudio();
  await renderArtifactCards();

  const maxRepairAttempts = 5;
  for (let attempt = 1; attempt <= maxRepairAttempts; attempt += 1) {
    console.log(`\n=== Video Run Attempt ${String(attempt)}/${String(maxRepairAttempts)} ===`);
    try {
      const timeline = await recordScenes();
      assembleVideo();
      const passed = runQa();
      if (passed) {
        console.log('\n=== Video Pipeline Summary ===');
        console.log('Voice engine:', audioManifest.engineUsed);
        console.log('Total audio:', audioManifest.totalAudioSeconds.toFixed(2), 's');
        for (const s of timeline.scenes) {
          const waits = (s.waits || []).map((w) => w.label).join(', ');
          console.log(
            `  ${s.id}: ${(s.endSec - s.startSec).toFixed(2)}s${waits ? ` [${waits}]` : ''}`,
          );
        }
        return;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('HARD_BLOCKER:')) {
        console.error(msg);
        process.exitCode = 1;
        return;
      }
      console.warn(`Attempt ${String(attempt)} failed: ${msg}`);
    }
  }

  console.error('Exhausted 5 self-repair attempts without passing QA.');
  process.exitCode = 1;
}

void main();
