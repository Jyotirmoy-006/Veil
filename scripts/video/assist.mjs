import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderArtifactCards } from './cards.mjs';
import { PROFILE_DIR, SRT_PATH, TELEPROMPTER_PATH, ensureWorkDirs } from './config.mjs';
import { generateAllAudio } from './tts.mjs';

async function runAssist() {
  ensureWorkDirs();
  const manifest = generateAllAudio();
  await renderArtifactCards();

  console.log('\n=== Veil Video Assist Ready ===');
  console.log(`TTS Engine: ${manifest.engineUsed}`);
  console.log(
    `Total Narration Duration: ${manifest.totalAudioSeconds.toFixed(2)}s (limit 175.00s)`,
  );
  console.log(`Subtitles (.srt): ${SRT_PATH}`);
  console.log(`Teleprompter: ${TELEPROMPTER_PATH}`);
  console.log(
    `Chrome Profile OptGuideOnDeviceModel present: ${String(existsSync(resolve(PROFILE_DIR, 'OptGuideOnDeviceModel')))}`,
  );
  console.log(
    'To record the full automated video with Gemini Nano + Cloud, close normal Chrome and run: npm run video',
  );
}

void runAssist().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
