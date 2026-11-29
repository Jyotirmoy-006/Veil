import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

function swCacheBustPlugin(): Plugin {
  return {
    name: 'veil-sw-cache-bust',
    closeBundle() {
      const distDir = resolve(process.cwd(), 'dist');
      const swPath = resolve(distDir, 'sw.js');
      const indexPath = resolve(distDir, 'index.html');
      if (!existsSync(swPath) || !existsSync(indexPath)) {
        return;
      }
      const indexHash = createHash('sha256')
        .update(readFileSync(indexPath))
        .digest('hex')
        .slice(0, 12);
      const swContent = readFileSync(swPath, 'utf-8').replace('__VEIL_BUILD_ID__', indexHash);
      writeFileSync(swPath, swContent, 'utf-8');
    },
  };
}

export default defineConfig({
  plugins: [preact(), swCacheBustPlugin()],
  server: {
    strictPort: true,
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'firebase-core',
              test: /node_modules[\\/]@firebase[\\/](?:app|app-check|ai|util|component)/,
            },
            { name: 'preact', test: /node_modules[\\/]preact/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: [
        'src/ai/**/*.ts',
        'src/firebase/**/*.ts',
        'src/lib/**/*.ts',
        'src/pipeline/**/*.ts',
        'src/redaction/**/*.ts',
        'src/state/**/*.ts',
        'src/ui/ConsentModal.tsx',
      ],
      exclude: ['src/redaction/index.ts', 'src/redaction/types.ts'],
      thresholds: {
        'src/redaction/**/*.ts': {
          lines: 90,
          functions: 90,
          branches: 85,
          statements: 90,
        },
        'src/ai/routing.ts': {
          lines: 90,
          functions: 90,
          branches: 85,
          statements: 90,
        },
        'src/pipeline/**/*.ts': {
          lines: 90,
          functions: 90,
          branches: 85,
          statements: 90,
        },
      },
    },
  },
});
