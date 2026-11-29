import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compileFunction } from 'node:vm';
import { describe, expect, it } from 'vitest';

describe('Service Worker (public/sw.js) security & caching rules', () => {
  const swSource = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf-8');

  it('parses as valid plain JavaScript without TypeScript or build-time syntax', () => {
    expect(() => compileFunction(swSource)).not.toThrow();
  });

  it('uses a build-injected cache version and cleans up older veil-shell-* caches', () => {
    expect(swSource).toContain("const CACHE_VERSION = '__VEIL_BUILD_ID__'");
    expect(swSource).toContain("key.startsWith('veil-shell-') && key !== CACHE_NAME");
  });

  it('uses network-first for navigation and cache-first for /assets/', () => {
    expect(swSource).toContain("if (request.mode === 'navigate')");
    expect(swSource).toContain("pathname.startsWith('/assets/')");
  });

  it('skips non-GET requests and all cross-origin requests (Firebase/Google/reCAPTCHA)', () => {
    expect(swSource).toContain("if (request.method !== 'GET')");
    expect(swSource).toContain('if (url.origin !== self.location.origin)');
  });

  it('only caches static app shell and /assets/ paths', () => {
    expect(swSource).toContain("pathname.startsWith('/assets/')");
    expect(swSource).toContain('!isCacheableStaticPath(url.pathname)');
  });
});
