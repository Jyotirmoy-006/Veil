# Video Pipeline Decisions

- **Browser attachment**: Connects to the user's running Chrome via `chromium.connectOverCDP` using `%LOCALAPPDATA%\Google\Chrome\User Data\DevToolsActivePort` (where Gemini Nano is already `available`). Opens a new dedicated demo window at 1920x1080, brings it to front, and closes only that window when done without touching other tabs, cookies, or storage.
- **Target URL**: Defaults to `http://localhost:5173/` (`npm run dev -- --port 5173`, using `.env.local` App Check debug token without printing it). `VIDEO_LIVE_URL` is only used if explicitly set with `VIDEO_USE_LIVE=1`.
- **Screen capture**: Uses `ffmpeg -f gdigrab -framerate 30 -i desktop` per scene (started right before each scene and stopped right after via `'q'`) because Playwright `recordVideo` is unsupported on CDP-attached browsers.
- **Offline isolation**: Uses tab-scoped CDP `Network.emulateNetworkConditions({ offline: true })` so only the demo tab goes offline and the host machine's network is never touched.
- **TTS engine**: `edge-tts` (`en-US-AndrewNeural`), normalized to `-16 LUFS` via `ffmpeg loudnorm=I=-16:TP=-1.5:LRA=11`. Pronunciation overrides (`Aadhaar` → `Ahdhaar`, `Apache 2.0` → `Apache two point oh`, `Firestore` → `Fire-store`) are applied strictly to the spoken TTS input; `docs/video/subtitles.srt` and `docs/video/teleprompter.md` preserve the original spellings.
- **Env URLs (`MANUAL`)**: `VIDEO_LIVE_URL` and `VIDEO_REPO_URL` are read from `.env.local` (or environment variables). When unset, clearly marked placeholders are rendered on the Scene 7 end card.
