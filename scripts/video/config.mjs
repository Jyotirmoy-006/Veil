import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const REPO_ROOT = process.cwd();
export const WORK_DIR = process.env.VIDEO_WORK_DIR || resolve(REPO_ROOT, 'video-work');
export const PROFILE_DIR = resolve(WORK_DIR, 'chrome-profile');
export const AUDIO_DIR = resolve(WORK_DIR, 'audio');
export const CLIPS_DIR = resolve(WORK_DIR, 'clips');
export const ARTIFACTS_DIR = resolve(WORK_DIR, 'artifacts');
export const FINAL_MP4 = resolve(WORK_DIR, 'veil-demo-1080p.mp4');
export const SILENT_MP4 = resolve(WORK_DIR, 'veil-demo-silent-1080p.mp4');
export const TIMELINE_PATH = resolve(WORK_DIR, 'timeline.json');
export const AUDIO_MANIFEST_PATH = resolve(AUDIO_DIR, 'manifest.json');

export const SCRIPT_PATH = resolve(REPO_ROOT, 'docs/video/script.json');
export const LONG_SAMPLE_PATH = resolve(REPO_ROOT, 'docs/video/long-sample.txt');
export const SRT_PATH = resolve(REPO_ROOT, 'docs/video/subtitles.srt');
export const TELEPROMPTER_PATH = resolve(REPO_ROOT, 'docs/video/teleprompter.md');
export const CONTACT_SHEET_PATH = resolve(REPO_ROOT, 'docs/video/contact-sheet.png');
export const ENV_LOCAL_PATH = resolve(REPO_ROOT, '.env.local');

export function ensureWorkDirs() {
  for (const dir of [WORK_DIR, PROFILE_DIR, AUDIO_DIR, CLIPS_DIR, ARTIFACTS_DIR]) {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }
}

export function loadScript() {
  return JSON.parse(readFileSync(SCRIPT_PATH, 'utf-8'));
}

function readEnvLocalMap() {
  const map = new Map();
  if (!existsSync(ENV_LOCAL_PATH)) {
    return map;
  }
  const lines = readFileSync(ENV_LOCAL_PATH, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
    }
  }
  return map;
}

export function getVideoUrls() {
  const envLocal = readEnvLocalMap();
  const liveUrl = process.env.VIDEO_LIVE_URL?.trim() || envLocal.get('VIDEO_LIVE_URL') || '';
  const repoUrl = process.env.VIDEO_REPO_URL?.trim() || envLocal.get('VIDEO_REPO_URL') || '';

  return {
    liveUrl: liveUrl || '[LIVE_URL_PLACEHOLDER — set VIDEO_LIVE_URL in .env.local]',
    repoUrl: repoUrl || '[REPO_URL_PLACEHOLDER — set VIDEO_REPO_URL in .env.local]',
    liveIsPlaceholder: !liveUrl,
    repoIsPlaceholder: !repoUrl,
  };
}

export function assertVideoUrlsEnv() {
  return getVideoUrls();
}
