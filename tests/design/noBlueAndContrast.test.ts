import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function parseHex(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.slice(0, 6);
  return {
    r: Number.parseInt(full.slice(0, 2), 16),
    g: Number.parseInt(full.slice(2, 4), 16),
    b: Number.parseInt(full.slice(4, 6), 16),
  };
}

function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return { h: h * 60, s, l };
}

function relativeLuminance({ r, g, b }: Rgb): number {
  const toLinear = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(fg: Rgb, bg: Rgb): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssVars(cssBlock: string): Record<string, string> {
  const vars: Record<string, string> = {};
  const re = /(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cssBlock)) !== null) {
    if (m[1] && m[2]) {
      vars[m[1]] = m[2];
    }
  }
  return vars;
}

describe('Design guardrails: NO BLUE & WCAG AA contrast', () => {
  const rootDir = process.cwd();
  const cssSource = readFileSync(resolve(rootDir, 'src/style.css'), 'utf-8');
  const htmlSource = readFileSync(resolve(rootDir, 'index.html'), 'utf-8');
  const iconSource = readFileSync(resolve(rootDir, 'public/icon.svg'), 'utf-8');
  const manifestSource = readFileSync(resolve(rootDir, 'public/manifest.webmanifest'), 'utf-8');
  const uiDir = resolve(rootDir, 'src/ui');
  const uiFiles = readdirSync(uiDir)
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => ({ name: `src/ui/${f}`, content: readFileSync(resolve(uiDir, f), 'utf-8') }));

  it('contains zero blue/cyan hues (180-260 deg) across CSS, HTML, manifest, and SVG icons', () => {
    const sources = [
      { name: 'src/style.css', content: cssSource },
      { name: 'index.html', content: htmlSource },
      { name: 'public/icon.svg', content: iconSource },
      { name: 'public/manifest.webmanifest', content: manifestSource },
      ...uiFiles,
    ];

    const hexRe = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
    for (const src of sources) {
      let m: RegExpExecArray | null;
      while ((m = hexRe.exec(src.content)) !== null) {
        const hex = m[0];
        const { h, s } = rgbToHsl(parseHex(hex));
        if (s > 0.08) {
          expect(
            h >= 180 && h <= 260,
            `Blue/cyan color ${hex} (hue=${h.toFixed(1)}°) found in ${src.name}`,
          ).toBe(false);
        }
      }
    }
  });

  it('meets WCAG AA contrast (>= 4.5:1 text, >= 3.0:1 UI) in both light and dark themes', () => {
    const lightBlock = cssSource.split(":root[data-theme='dark']")[0] ?? '';
    const darkBlock = cssSource.split(":root[data-theme='dark']")[1]?.split('*,')[0] ?? '';

    const light = extractCssVars(lightBlock);
    const dark = extractCssVars(darkBlock);

    const checkPair = (
      themeName: string,
      vars: Record<string, string>,
      fgVar: string,
      bgVar: string,
      minRatio: number,
    ): void => {
      const fgHex = vars[fgVar];
      const bgHex = vars[bgVar];
      expect(fgHex, `Missing ${fgVar} in ${themeName}`).toBeDefined();
      expect(bgHex, `Missing ${bgVar} in ${themeName}`).toBeDefined();
      if (!fgHex || !bgHex) return;
      const ratio = contrastRatio(parseHex(fgHex), parseHex(bgHex));
      expect(
        ratio,
        `${themeName} contrast ${fgVar} (${fgHex}) on ${bgVar} (${bgHex}) = ${ratio.toFixed(2)} < ${String(minRatio)}`,
      ).toBeGreaterThanOrEqual(minRatio);
    };

    for (const [name, vars] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      checkPair(name, vars, '--ink', '--bg', 4.5);
      checkPair(name, vars, '--ink', '--surface', 4.5);
      checkPair(name, vars, '--ink', '--bg-elev', 4.5);
      checkPair(name, vars, '--ink-muted', '--bg', 4.5);
      checkPair(name, vars, '--ink-muted', '--surface', 4.5);
      checkPair(name, vars, '--primary-contrast', '--primary', 4.5);
      checkPair(name, vars, '--primary', '--surface', 4.5);
      checkPair(name, vars, '--success', '--success-bg', 4.5);
      checkPair(name, vars, '--warning', '--warning-bg', 4.5);
      checkPair(name, vars, '--danger', '--danger-bg', 4.5);
      checkPair(name, vars, '--ink', '--sage-100', 4.5);
      checkPair(name, vars, '--primary', '--sage-100', 4.5);
    }
  });
});
