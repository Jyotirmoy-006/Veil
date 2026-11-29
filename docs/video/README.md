# Veil Demo Video Pipeline

## Commands

- `npm run video` — Full automated pipeline: TTS generation → Engineering/End cards → Playwright Chrome recording (Nano offline + Cloud consent) → FFmpeg 1080p assembly with burned-in subtitles → `video:qa`.
- `npm run video:assist` — Generates all `-16 LUFS` TTS audio, `docs/video/subtitles.srt`, `docs/video/teleprompter.md`, and Scene 6/7 artifact cards without launching the full recording.
- `npm run video:qa` — Validates `subtitles.srt` (including original spellings `Aadhaar`, `Firestore`, `Apache 2.0`), duration (`<= 175s`), 1920x1080 resolution, audio stream, and `docs/video/contact-sheet.png`.
