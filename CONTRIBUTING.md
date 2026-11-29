# Contributing to Veil

Thank you for contributing to Veil!

## Local Setup

1. Install dependencies: `npm ci`
2. Copy `.env.example` to `.env.local` and fill in your Firebase web config and reCAPTCHA v3 site key.
3. Start the dev server: `npm run dev`

## Quality Checks

All pull requests must pass:

```bash
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

## Guidelines

- Keep TypeScript `strict: true` with zero `any` and zero `innerHTML` / `dangerouslySetInnerHTML`.
- Never log user document text or vault entries to `console`, `localStorage`, or URLs.
- License: Contributions are licensed under the Apache License, Version 2.0.
