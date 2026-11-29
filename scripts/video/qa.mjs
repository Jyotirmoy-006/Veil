import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AUDIO_MANIFEST_PATH,
  CONTACT_SHEET_PATH,
  FINAL_MP4,
  SRT_PATH,
  loadScript,
} from './config.mjs';

export function runQa() {
  const script = loadScript();
  const failures = [];

  if (!existsSync(SRT_PATH) || readFileSync(SRT_PATH, 'utf-8').trim().length === 0) {
    failures.push(`Missing or empty subtitles file: ${SRT_PATH}`);
  } else {
    const srtText = readFileSync(SRT_PATH, 'utf-8');
    for (const [original, override] of Object.entries(script.pronunciationOverrides)) {
      if (srtText.includes(override)) {
        failures.push(`SRT contains TTS override "${override}" instead of "${original}".`);
      }
    }
    for (const requiredWord of ['Aadhaar', 'Firestore', 'Apache 2.0']) {
      if (!srtText.includes(requiredWord)) {
        failures.push(`SRT is missing original spelling "${requiredWord}".`);
      }
    }
  }

  if (!existsSync(AUDIO_MANIFEST_PATH)) {
    failures.push(`Missing audio manifest: ${AUDIO_MANIFEST_PATH}`);
  } else {
    const manifest = JSON.parse(readFileSync(AUDIO_MANIFEST_PATH, 'utf-8'));
    if (manifest.totalAudioSeconds > script.maxDurationSeconds) {
      failures.push(
        `Total audio (${manifest.totalAudioSeconds.toFixed(2)}s) exceeds ${String(script.maxDurationSeconds)}s.`,
      );
    }
  }

  if (!existsSync(FINAL_MP4)) {
    failures.push(`Final MP4 not found at ${FINAL_MP4}.`);
  } else {
    const probeJson = JSON.parse(
      execFileSync(
        'ffprobe',
        ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', FINAL_MP4],
        { encoding: 'utf-8' },
      ),
    );
    const duration = Number.parseFloat(probeJson.format?.duration || '0');
    const videoStream = (probeJson.streams || []).find((s) => s.codec_type === 'video');
    const audioStream = (probeJson.streams || []).find((s) => s.codec_type === 'audio');

    if (duration <= 0 || duration > script.maxDurationSeconds) {
      failures.push(
        `Duration ${duration.toFixed(2)}s outside (0, ${String(script.maxDurationSeconds)}s].`,
      );
    }
    if (!videoStream || videoStream.width !== 1920 || videoStream.height !== 1080) {
      failures.push(
        `Expected 1920x1080 video, got ${String(videoStream?.width)}x${String(videoStream?.height)}.`,
      );
    }
    if (!audioStream) {
      failures.push('Missing audio stream in final MP4.');
    }
    if (!existsSync(CONTACT_SHEET_PATH)) {
      failures.push(`Missing contact sheet: ${CONTACT_SHEET_PATH}`);
    }
    console.log(
      `QA Video: ${duration.toFixed(2)}s, ${String(videoStream?.width)}x${String(videoStream?.height)}, audio=${String(Boolean(audioStream))}`,
    );
  }

  if (failures.length > 0) {
    for (const f of failures) {
      console.error(`QA FAIL: ${f}`);
    }
    process.exitCode = 1;
    return false;
  }

  console.log('VIDEO QA PASSED.');
  return true;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('scripts/video/qa.mjs')) {
  runQa();
}
