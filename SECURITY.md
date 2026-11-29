# Security Policy

## Reporting a Vulnerability

If you discover a security or privacy vulnerability in Veil (such as a PII redaction bypass, CSP gap, consent-gate bypass, or Firestore rule issue), please report it privately via GitHub Security Advisories ("Report a vulnerability" in the Security tab) rather than opening a public issue.

## Data Handling & Threat Model Summary

- **No server-side document storage:** Veil is a static SPA. Raw document text and the in-memory `vault` (`Map<string, string>`) never leave the browser and are cleared on session clear and page unload.
- **On-device first:** When Chrome Gemini Nano is available and input fits within `maxOnDeviceChars`, 0 bytes leave the device.
- **Consent-gated cloud fallback:** Cloud inference (`ONLY_IN_CLOUD`) is blocked by a capability token (`CloudConsentToken`) unless the user explicitly inspects the redacted payload and clicks "Send redacted text".
- **Prompt injection mitigation:** Untrusted document text is delimited inside `<UNTRUSTED_DOCUMENT>` tags; model output is strictly validated against a JSON schema and rendered solely as text (no `innerHTML` / `dangerouslySetInnerHTML`, enforced by ESLint).
- **Platform protections:** Firebase App Check (reCAPTCHA Enterprise), strict CSP in `vercel.json` (no `'unsafe-inline'` or `'unsafe-eval'`), clamped Remote Config parameters, and per-user `firestore.rules` with key/type/size validation.
