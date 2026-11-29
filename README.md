# Veil

> **Understand any sensitive document without handing over your private data.**

Veil is a privacy-first sensitive-document explainer built for the **#BuildHybridAI** hackathon using Preact, strict TypeScript, Vite, **Firebase AI Logic Hybrid Inference**, and Chrome's built-in **Gemini Nano**. Before a single byte can leave your browser, Veil's pure local redaction engine masks Indian and global PII (Aadhaar, PAN, payment cards, bank accounts, IFSC, UPI IDs, phone numbers, emails, DOBs, PIN codes, and labeled names), keeping an opaque rehydration vault strictly in memory.

- **Demo Video:** _[Add demo video link here]_
- **Screenshots:** _[Add desktop & mobile screenshots of the Redaction Preview, Consent Gate, and Privacy Receipt here]_

---

## Why Hybrid?

Cloud-only AI forces an all-or-nothing tradeoff: either send private medical lab reports, loan contracts, and leases to external servers, or get no help at all. On-device-only AI struggles when a user's browser lacks Gemini Nano or when a document exceeds local context limits.

Veil uses **privacy-tiered hybrid routing** (`src/ai/routing.ts`):

1. **Always redact locally first** (`src/redaction/`).
2. **On-device first (`ONLY_ON_DEVICE`)** when Chrome Gemini Nano is available and the redacted text fits within `maxOnDeviceChars` (`6,000` chars by default) — **0 bytes leave the device**, and it works fully offline.
3. **Consent-gated cloud fallback (`ONLY_IN_CLOUD`)** only on the **redacted** text when Nano is unavailable or the document is too long — and only after the user inspects the exact redacted payload in the Consent Modal.
4. **"Never leave this device" mode** hard-disables cloud fallback and account sync, offering local truncation instead.

---

## Architecture

```mermaid
flowchart LR
  Input["Paste Text / PDF (pdfjs-dist)"] --> Redact["Local Redaction Engine (src/redaction/)"]
  Redact --> Vault[("In-Memory Vault (Never Leaves Device)")]
  Redact --> Route{"Routing Policy (src/ai/routing.ts)"}
  Route -->|"Nano available & <= threshold"| Local["Chrome Gemini Nano (ONLY_ON_DEVICE)"]
  Route -->|"Needs cloud & !neverLeaveDevice"| Gate["Consent Gate Modal (CloudConsentToken)"]
  Gate -->|"Explicit Approve"| Cloud["Firebase AI Logic Cloud (ONLY_IN_CLOUD + App Check)"]
  Local --> Validate["JSON Schema Validator + 1x Repair"]
  Cloud --> Validate
  Validate --> Rehydrate["Local Rehydration (Show/Hide Real Values)"]
  Validate --> Receipt["Privacy Receipt (0 raw PII)"]
```

### Request Flow

```mermaid
sequenceDiagram
  actor User
  participant UI as Preact UI (src/ui)
  participant Redact as Redaction Engine
  participant Route as Routing Policy
  participant Gate as Consent Modal
  participant AI as Firebase AI Logic
  User->>UI: Paste text or upload PDF
  UI->>Redact: redact(rawText) + un-redact overrides
  Redact-->>UI: redactedText, entities, in-memory vault
  User->>UI: Click Explain Document
  UI->>Route: decideRoute(length, nanoState, neverLeave, cloudEnabled)
  alt route == on_device
    UI->>AI: generate(ONLY_ON_DEVICE, redactedText)
  else route == cloud
    UI->>Gate: Show exact redacted payload
    User->>Gate: Click "Send redacted text"
    Gate->>AI: generate(ONLY_IN_CLOUD, redactedText, ConsentToken)
  end
  AI-->>UI: Streamed JSON -> validate (+ 1x repair)
  UI->>User: Explanation + Local Rehydration + Privacy Receipt
```

---

## Privacy Model

- **Detected locally (`src/redaction/`):**
  - Payment cards (13–19 digits, Luhn-validated)
  - Aadhaar (12 digits starting 2–9, Verhoeff-validated)
  - Bank account numbers (9–18 digits within 45 chars after account keywords)
  - IFSC (`[A-Z]{4}0[A-Z0-9]{6}`) and PAN (`[A-Z]{5}[0-9]{4}[A-Z]`)
  - Emails (`local@domain.tld`) and UPI IDs (`handle@psp` against a known Indian PSP handle allowlist)
  - Indian mobile numbers (`+91`/`91`/`0` prefix OR `phone`/`mobile`/`contact`/`tel` keyword within 30 chars in the same clause)
  - Dates of birth (only after `DOB` / `Date of Birth` / `born` labels)
  - PIN codes (6 digits starting 1–9 with address context in the same clause, excluding currency/EMI prefixes)
  - Person names (English role-label and honorific heuristics on a single line)
- **Intentionally NOT redacted:** Clinical values (`Hemoglobin 9.1 g/dL`, `WBC 11,200`), currency/EMI amounts (`Rs. 4,50,000`, `EMI 12500`), non-DOB dates, `@mentions`, and bare reference numbers without account/phone context.
- **Placeholders & collision safety:** Same value always gets the same `[TYPE_N]` placeholder. If the input already contains literal `[NAME_1]`, `collectReservedPlaceholders()` skips that number so real entities never collide with existing text.
- **No raw PII storage or logging:** The `vault` (`Map<string, string>`) stays strictly in memory, is cleared on `Clear session` and `beforeunload`, and is never serialized, logged, or transmitted.

---

## Security

- **Firebase App Check (`src/firebase/app.ts`):** Enforced on all cloud Firebase calls using `ReCaptchaEnterpriseProvider` in production; debug tokens are strictly gated behind `import.meta.env.DEV`.
- **Content Security Policy (`vercel.json`):** Zero `'unsafe-inline'` or `'unsafe-eval'`:
  - `default-src 'self'` — Restricts unspecified resources to same-origin.
  - `script-src 'self' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/` — App bundle + reCAPTCHA Enterprise scripts.
  - `style-src 'self'` — Bundled CSS only (no inline `style=` attributes).
  - `img-src 'self' data: https://www.gstatic.com/recaptcha/` — Local SVG/data URIs and reCAPTCHA badge.
  - `font-src 'self'` — Same-origin fonts only.
  - `worker-src 'self'` — Locally bundled `pdfjs-dist` worker and PWA Service Worker (`/sw.js`).
  - `manifest-src 'self'` — Local PWA manifest (`/manifest.webmanifest`).
  - `connect-src 'self' https://firebase.googleapis.com https://firebaseinstallations.googleapis.com https://firebaseappcheck.googleapis.com https://content-firebaseappcheck.googleapis.com https://recaptchaenterprise.googleapis.com https://firebaseremoteconfig.googleapis.com https://firebasevertexai.googleapis.com https://generativelanguage.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.google.com/recaptcha/` — Firebase core, App Check, reCAPTCHA Enterprise, Remote Config, AI Logic, Auth, Firestore, and reCAPTCHA endpoints.
  - `frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/` — reCAPTCHA Enterprise verification iframe.
  - `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`.
- **Prompt injection & XSS defense:** Untrusted text is wrapped in `<UNTRUSTED_DOCUMENT>` tags (`src/ai/prompts.ts`); model output is rendered strictly as text (ESLint forbids `innerHTML`, `outerHTML`, and `dangerouslySetInnerHTML`).
- **Remote Config clamping (`src/firebase/remoteConfig.ts`):** Thresholds are clamped to `[1000, 20000]` (on-device) and `[1000, 200000]` (cloud), models are checked against `ALLOWED_CLOUD_MODELS`, and Remote Config can never disable redaction or the consent gate.
- **Firestore Rules (`firestore.rules`):** Deny-all default; `users/{uid}/explanations/{id}` allows read/create/delete only when `request.auth.uid == userId`, with strict key whitelist, type, and size validation.
- **PWA (`public/sw.js`):** Registered only in production (`import.meta.env.PROD`); dev mode unregisters existing SWs. Caches only same-origin static shell (`/`, `/index.html`, `/manifest.webmanifest`, `/icon.svg`, `/assets/*`) using a build-time cache ID (`__VEIL_BUILD_ID__`). Never caches cross-origin Firebase/Google requests or document content.

---

## Firebase Products Used

| Product                   | Purpose                                              | File Path                                                                        |
| ------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| Firebase App              | Core initialization from `VITE_FIREBASE_*`           | [src/firebase/app.ts](src/firebase/app.ts)                                       |
| Firebase App Check        | `ReCaptchaEnterpriseProvider` attestation            | [src/firebase/app.ts](src/firebase/app.ts)                                       |
| Firebase AI Logic         | Hybrid `ONLY_ON_DEVICE` / `ONLY_IN_CLOUD` streaming  | [src/ai/client.ts](src/ai/client.ts)                                             |
| Firebase Remote Config    | Lazy-loaded thresholds, model allowlist, kill switch | [src/firebase/remoteConfig.ts](src/firebase/remoteConfig.ts)                     |
| Firebase Auth (Anonymous) | Lazy-loaded opt-in sync identity                     | [src/firebase/sync.ts](src/firebase/sync.ts)                                     |
| Cloud Firestore           | Lazy-loaded opt-in placeholder-only history          | [src/firebase/sync.ts](src/firebase/sync.ts), [firestore.rules](firestore.rules) |

---

## Setup & Remote Config

1. Install dependencies: `npm ci`
2. Copy `.env.example` to `.env.local` and fill in `VITE_FIREBASE_*` and `VITE_RECAPTCHA_SITE_KEY`. (Firebase web config is public; App Check, Firestore rules, and domain restrictions enforce security.)
3. In **Firebase Console**: enable **Firebase AI Logic** (Gemini Developer API), **App Check** (reCAPTCHA Enterprise), **Anonymous Auth** (if using opt-in sync), and **Firestore** (deploy `firestore.rules` via `npx firebase-tools deploy --only firestore:rules` or paste in Console).
4. Optional **Remote Config** JSON template:
   ```json
   {
     "veil_max_on_device_chars": 6000,
     "veil_max_cloud_chars": 200000,
     "veil_cloud_model": "gemini-4-hydrogen",
     "veil_prompt_version": "v1",
     "veil_cloud_enabled": true
   }
   ```
5. Run locally: `npm run dev` (and `npm run build && npm run preview` to test the production PWA build).

## Deploy to Vercel

1. Framework Preset: **Vite** | Build Command: `npm run build` | Output Directory: `dist`.
2. Add `VITE_FIREBASE_*` and `VITE_RECAPTCHA_SITE_KEY` in Vercel Environment Variables (never set `VITE_APP_CHECK_DEBUG_TOKEN` in production).
3. Add your `*.vercel.app` domain(s) to Firebase Auth Authorized Domains, reCAPTCHA Enterprise allowed domains (Google Cloud Console), and Google Cloud Browser API Key HTTP referrers.

---

## Testing & Coverage

```bash
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

- **Covered (`vite.config.ts`):** `src/redaction/**` (excluding barrel `index.ts` and `types.ts`), `src/ai/**`, `src/pipeline/**`, `src/firebase/**`, `src/lib/**`, `src/state/**`, and `src/ui/ConsentModal.tsx`.
- **Not covered in unit tests:** Browser-only DOM wiring in `src/ui/App.tsx`, `StatusBar.tsx`, `ResultsPanel.tsx`, `HistoryTab.tsx`, `PrivacyReceiptTab.tsx`, `DebugSmokeTest.tsx`, and live Firebase/Chrome Nano network calls.

---

## Known Limitations

- **Best-effort name detection:** Regex-based name detection uses English role labels and honorifics only; unlabeled names in free prose are not redacted without a future on-device NER pass (`redactAsync`).
- **English only:** Prompts, labels, and date/address heuristics target English documents.
- **Text-layer PDFs only:** Scanned image-only PDFs without a text layer are rejected honestly (no OCR). Offline PDF extraction requires at least one prior online PDF load to cache the lazy `pdfjs-dist` chunk and worker.
- **Chrome Gemini Nano hardware requirements:** Requires Chrome Desktop 139+, ~22 GB free disk space, 16 GB+ RAM, 4+ CPU cores, and >4 GB VRAM (or developer bypass flag).

---

## Judging Criteria Mapping

| Criterion                    | How Veil Addresses It                                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Innovation**               | Privacy-tiered hybrid routing + local Verhoeff/Luhn redaction + opaque in-memory vault + verifiable Privacy Receipt                                     |
| **Technical Implementation** | Pure TypeScript redaction engine, `ConsentToken` capability guard, streaming + JSON schema repair, lazy-loaded PDF & Firebase modules, build-hashed PWA |
| **Impact**                   | Helps everyday people understand medical lab reports, loan contracts, and leases without exposing sensitive PII                                         |
| **Design & Presentation**    | Calm dual-theme UI, side-by-side redaction preview with false-positive un-redaction, data-flow Privacy Receipt, print/copy                              |
| **Code Quality**             | Strict TypeScript, ESLint `strictTypeChecked` + XSS rules, 49+ Vitest tests with high coverage, GitHub Actions CI                                       |
| **Security**                 | Strict CSP (`vercel.json`), App Check, `<UNTRUSTED_DOCUMENT>` prompt isolation, clamped Remote Config, strict `firestore.rules`                         |

## License

Apache License, Version 2.0 — see [LICENSE](LICENSE).
