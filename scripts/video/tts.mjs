import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AUDIO_DIR,
  AUDIO_MANIFEST_PATH,
  SRT_PATH,
  TELEPROMPTER_PATH,
  WORK_DIR,
  ensureWorkDirs,
  loadScript,
} from './config.mjs';

function applyPronunciation(text, overrides) {
  let result = text;
  for (const [word, replacement] of Object.entries(overrides)) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(`\\b${escaped}\\b`, 'g'), replacement);
  }
  return result;
}

function getDurationSeconds(wavPath) {
  const out = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      wavPath,
    ],
    { encoding: 'utf-8' },
  ).trim();
  return Number.parseFloat(out);
}

function normalizeToWav(inputPath, outputWavPath, targetLufs) {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-af',
      `loudnorm=I=${String(targetLufs)}:TP=-1.5:LRA=11`,
      '-ar',
      '48000',
      '-ac',
      '1',
      outputWavPath,
    ],
    { stdio: 'pipe' },
  );
}

function synthesizeWithPiper(spokenText, rawWavPath) {
  const piperExe = process.env.PIPER_EXE || resolve(WORK_DIR, 'piper', 'piper.exe');
  const piperModel =
    process.env.PIPER_MODEL || resolve(WORK_DIR, 'piper', 'en_US-lessac-medium.onnx');
  if (!existsSync(piperExe) || !existsSync(piperModel)) {
    return false;
  }
  const res = spawnSync(piperExe, ['--model', piperModel, '--output_file', rawWavPath], {
    input: spokenText,
    encoding: 'utf-8',
  });
  return res.status === 0 && existsSync(rawWavPath);
}

function synthesizeWithEdgeTts(spokenText, rawMp3Path) {
  const res = spawnSync(
    'python',
    [
      '-m',
      'edge_tts',
      '--voice',
      'en-US-AndrewNeural',
      '--text',
      spokenText,
      '--write-media',
      rawMp3Path,
    ],
    { encoding: 'utf-8' },
  );
  return res.status === 0 && existsSync(rawMp3Path);
}

function synthesizeWithSapi(spokenText, rawWavPath) {
  const psScript = `
    Add-Type -AssemblyName System.Speech
    $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $synth.Rate = 0
    $synth.SetOutputToWaveFile('${rawWavPath.replace(/'/g, "''")}')
    $synth.Speak('${spokenText.replace(/'/g, "''")}')
    $synth.Dispose()
  `;
  const res = spawnSync('powershell', ['-NoProfile', '-Command', psScript], { encoding: 'utf-8' });
  return res.status === 0 && existsSync(rawWavPath);
}

function formatSrtTime(totalSeconds) {
  const ms = Math.round(totalSeconds * 1000);
  const hours = Math.floor(ms / 3_600_000);
  const mins = Math.floor((ms % 3_600_000) / 60_000);
  const secs = Math.floor((ms % 60_000) / 1000);
  const remMs = ms % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(remMs).padStart(3, '0')}`;
}

export function generateAllAudio() {
  ensureWorkDirs();
  const script = loadScript();
  const results = [];
  let engineUsed = 'unknown';
  let cursor = 0;
  const srtBlocks = [];
  const teleprompterLines = [`# ${script.title} — Teleprompter`, ''];

  for (let i = 0; i < script.scenes.length; i += 1) {
    const scene = script.scenes[i];
    const spoken = applyPronunciation(scene.narration, script.pronunciationOverrides);
    const rawWav = resolve(AUDIO_DIR, `${scene.id}.raw.wav`);
    const rawMp3 = resolve(AUDIO_DIR, `${scene.id}.raw.mp3`);
    const normWav = resolve(AUDIO_DIR, `${scene.id}.wav`);

    let rawPath;
    if (process.env.VIDEO_TTS !== 'sapi' && synthesizeWithPiper(spoken, rawWav)) {
      engineUsed = 'piper';
      rawPath = rawWav;
    } else if (process.env.VIDEO_TTS !== 'sapi' && synthesizeWithEdgeTts(spoken, rawMp3)) {
      engineUsed = 'edge-tts (en-US-AndrewNeural)';
      rawPath = rawMp3;
    } else if (synthesizeWithSapi(spoken, rawWav)) {
      engineUsed = 'windows-sapi';
      rawPath = rawWav;
    } else {
      throw new Error(`All TTS engines failed on scene ${scene.id}`);
    }

    normalizeToWav(rawPath, normWav, script.targetLoudnessLUFS);
    const durationSec = getDurationSeconds(normWav);
    const startSec = cursor;
    const endSec = cursor + durationSec;
    cursor = endSec;

    srtBlocks.push(
      `${String(i + 1)}\n${formatSrtTime(startSec)} --> ${formatSrtTime(endSec)}\n${scene.narration}\n`,
    );

    teleprompterLines.push(
      `## ${scene.id} (${scene.title}) [${startSec.toFixed(1)}s - ${endSec.toFixed(1)}s, ${durationSec.toFixed(2)}s]`,
      '',
      scene.narration,
      '',
    );

    results.push({
      id: scene.id,
      title: scene.title,
      wavPath: normWav,
      durationSec,
      startSec,
      endSec,
    });
  }

  writeFileSync(SRT_PATH, srtBlocks.join('\n'), 'utf-8');
  writeFileSync(TELEPROMPTER_PATH, teleprompterLines.join('\n'), 'utf-8');

  const manifest = { engineUsed, totalAudioSeconds: cursor, scenes: results };
  writeFileSync(AUDIO_MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf-8');
  console.log(`TTS generated via ${engineUsed}. Total audio: ${cursor.toFixed(2)}s`);
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('scripts/video/tts.mjs')) {
  generateAllAudio();
}
