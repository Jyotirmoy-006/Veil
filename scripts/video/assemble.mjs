import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ARTIFACTS_DIR,
  AUDIO_MANIFEST_PATH,
  CLIPS_DIR,
  CONTACT_SHEET_PATH,
  FINAL_MP4,
  SILENT_MP4,
  SRT_PATH,
  TIMELINE_PATH,
  loadScript,
} from './config.mjs';

function probeDuration(filePath) {
  const out = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath,
    ],
    { encoding: 'utf-8' },
  ).trim();
  return Number.parseFloat(out);
}

function buildSceneClipWithWaits(rawVideo, sceneTimeline, targetDurationSec, outClipPath) {
  const waits = sceneTimeline.waits || [];
  if (waits.length === 0) {
    const rawDur = Math.max(0.5, sceneTimeline.endSec - sceneTimeline.startSec);
    let factor = targetDurationSec / rawDur;
    let tpadSec = 0;
    if (factor > 1.25) {
      factor = 1.25;
      tpadSec = Math.min(1.5, Math.max(0, targetDurationSec - rawDur * factor));
    } else if (factor < 0.8) {
      factor = 0.8;
    }

    const vf = [
      'scale=1920:1080:force_original_aspect_ratio=decrease',
      'pad=1920:1080:(ow-iw)/2:(oh-ih)/2',
      `setpts=PTS*${factor.toFixed(4)}`,
      ...(tpadSec > 0 ? [`tpad=stop_mode=clone:stop_duration=${tpadSec.toFixed(3)}`] : []),
    ].join(',');

    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-ss',
        sceneTimeline.startSec.toFixed(3),
        '-to',
        sceneTimeline.endSec.toFixed(3),
        '-i',
        rawVideo,
        '-vf',
        vf,
        '-an',
        '-r',
        '30',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        outClipPath,
      ],
      { stdio: 'pipe' },
    );
    return;
  }

  // Split around wait segment(s) and speed up wait up to 6x with badge
  const w = waits[0];
  const preDur = Math.max(0.2, w.startSec - sceneTimeline.startSec);
  const waitDur = Math.max(0.2, w.endSec - w.startSec);
  const postDur = Math.max(0.2, sceneTimeline.endSec - w.endSec);

  const nonWaitBudget = preDur + postDur;
  const remainingForWait = Math.max(1.0, targetDurationSec - nonWaitBudget);
  const speed = Math.min(6, Math.max(1, waitDur / remainingForWait));

  const preClip = resolve(CLIPS_DIR, `${sceneTimeline.id}-pre.mp4`);
  const waitClip = resolve(CLIPS_DIR, `${sceneTimeline.id}-wait.mp4`);
  const postClip = resolve(CLIPS_DIR, `${sceneTimeline.id}-post.mp4`);

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-ss',
      sceneTimeline.startSec.toFixed(3),
      '-to',
      w.startSec.toFixed(3),
      '-i',
      rawVideo,
      '-vf',
      'scale=1920:1080',
      '-an',
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      preClip,
    ],
    { stdio: 'pipe' },
  );

  const badgeText = `sped up ${speed.toFixed(1)}x | ${w.label}`.replace(/:/g, '\\:');
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-ss',
      w.startSec.toFixed(3),
      '-to',
      w.endSec.toFixed(3),
      '-i',
      rawVideo,
      '-vf',
      `scale=1920:1080,setpts=PTS/${speed.toFixed(3)},drawtext=text='${badgeText}':x=40:y=40:fontsize=26:fontcolor=#FBF8EE:box=1:boxcolor=#1F5D3A@0.9:boxborderw=12`,
      '-an',
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      waitClip,
    ],
    { stdio: 'pipe' },
  );

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-ss',
      w.endSec.toFixed(3),
      '-to',
      sceneTimeline.endSec.toFixed(3),
      '-i',
      rawVideo,
      '-vf',
      'scale=1920:1080',
      '-an',
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      postClip,
    ],
    { stdio: 'pipe' },
  );

  const listFile = resolve(CLIPS_DIR, `${sceneTimeline.id}-parts.txt`);
  writeFileSync(
    listFile,
    `file '${preClip.replace(/\\/g, '/')}'\nfile '${waitClip.replace(/\\/g, '/')}'\nfile '${postClip.replace(/\\/g, '/')}'\n`,
    'utf-8',
  );
  execFileSync(
    'ffmpeg',
    ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', outClipPath],
    {
      stdio: 'pipe',
    },
  );
}

function buildImageSceneClip(imagePath, durationSec, outClipPath) {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loop',
      '1',
      '-i',
      imagePath,
      '-t',
      durationSec.toFixed(3),
      '-vf',
      'scale=1920:1080',
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      outClipPath,
    ],
    { stdio: 'pipe' },
  );
}

export function assembleVideo({ silentOnly = false } = {}) {
  const script = loadScript();
  const audioManifest = JSON.parse(readFileSync(AUDIO_MANIFEST_PATH, 'utf-8'));
  const hasRecording = existsSync(TIMELINE_PATH);
  const timeline = hasRecording ? JSON.parse(readFileSync(TIMELINE_PATH, 'utf-8')) : null;

  const sceneVideoClips = [];
  const sceneAudioClips = [];

  for (const audioScene of audioManifest.scenes) {
    const outClip = resolve(CLIPS_DIR, `${audioScene.id}.mp4`);
    const targetDur = audioScene.durationSec + 0.15;

    if (audioScene.id === '06-engineering') {
      buildImageSceneClip(resolve(ARTIFACTS_DIR, 'scene-06-engineering.png'), targetDur, outClip);
    } else if (audioScene.id === '07-close') {
      buildImageSceneClip(resolve(ARTIFACTS_DIR, 'scene-07-close.png'), targetDur, outClip);
    } else if (timeline) {
      const tScene = timeline.scenes.find((s) => s.id === audioScene.id);
      const clipSrc = tScene?.rawClipPath || timeline.rawVideoPath;
      if (!tScene || !clipSrc || !existsSync(clipSrc)) {
        throw new Error(`Missing recorded footage for scene ${audioScene.id}`);
      }
      buildSceneClipWithWaits(clipSrc, tScene, targetDur, outClip);
    } else {
      throw new Error(`No recorded footage found for ${audioScene.id}. Run record.mjs first.`);
    }

    sceneVideoClips.push(outClip);
    sceneAudioClips.push(audioScene.wavPath);
  }

  const videoListPath = resolve(CLIPS_DIR, 'all-video.txt');
  writeFileSync(
    videoListPath,
    sceneVideoClips.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'),
    'utf-8',
  );

  const audioListPath = resolve(CLIPS_DIR, 'all-audio.txt');
  writeFileSync(
    audioListPath,
    sceneAudioClips.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'),
    'utf-8',
  );

  const rawConcatVideo = resolve(CLIPS_DIR, 'concat-silent.mp4');
  execFileSync(
    'ffmpeg',
    ['-y', '-f', 'concat', '-safe', '0', '-i', videoListPath, '-c', 'copy', rawConcatVideo],
    {
      stdio: 'pipe',
    },
  );

  if (silentOnly) {
    execFileSync('ffmpeg', ['-y', '-i', rawConcatVideo, '-c', 'copy', SILENT_MP4], {
      stdio: 'pipe',
    });
    console.log('Assembled silent video:', SILENT_MP4);
    return SILENT_MP4;
  }

  const rawConcatAudio = resolve(CLIPS_DIR, 'concat-audio.wav');
  execFileSync(
    'ffmpeg',
    ['-y', '-f', 'concat', '-safe', '0', '-i', audioListPath, '-c', 'copy', rawConcatAudio],
    {
      stdio: 'pipe',
    },
  );

  const srtEscaped = SRT_PATH.replace(/\\/g, '/').replace(/:/g, '\\:');
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      rawConcatVideo,
      '-i',
      rawConcatAudio,
      '-vf',
      `subtitles='${srtEscaped}':force_style='FontName=Inter,FontSize=20,PrimaryColour=&H00EEF8FB&,BackColour=&H8014261C&,BorderStyle=4,Outline=0,MarginV=36'`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-shortest',
      FINAL_MP4,
    ],
    { stdio: 'pipe' },
  );

  const finalDuration = probeDuration(FINAL_MP4);
  if (finalDuration > script.maxDurationSeconds) {
    throw new Error(
      `Final video duration (${finalDuration.toFixed(2)}s) exceeds max allowed (${String(script.maxDurationSeconds)}s / 2:55).`,
    );
  }

  // Generate 4x2 contact sheet in docs/video/
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      FINAL_MP4,
      '-vf',
      'fps=1/20,scale=480:270,tile=4x2',
      '-frames:v',
      '1',
      CONTACT_SHEET_PATH,
    ],
    { stdio: 'pipe' },
  );

  console.log(`Final video assembled: ${FINAL_MP4} (${finalDuration.toFixed(2)}s)`);
  return FINAL_MP4;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('scripts/video/assemble.mjs')) {
  assembleVideo();
}
