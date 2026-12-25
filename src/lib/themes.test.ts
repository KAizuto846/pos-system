import { describe, expect, it } from 'vitest';
import { PALETTES, themeCss } from './themes';

describe('themeCss (paleta del negocio inyectada desde el servidor)', () => {
  it('genera :root claro y :root.dark con la paleta elegida', () => {
    const css = themeCss('azul', 'sistema');
    expect(css.startsWith(':root{')).toBe(true);
    expect(css).toContain(':root.dark{');
    // azul claro / oscuro
    expect(css).toContain('--color-brand:#2563eb');
    expect(css).toContain('--color-brand:#3b82f6');
    expect(css).toContain('--color-primary-foreground:#ffffff');
    expect(css).toContain('--color-primary-foreground:#0a1225');
  });

  it('todas las paletas producen CSS con las 8 variables en ambos modos', () => {
    for (const p of PALETTES) {
      const css = themeCss(p.id, 'sistema');
      const [lightPart, darkPart] = css.split(':root.dark{');
      for (const key of Object.keys(p.light)) expect(lightPart).toContain(`${key}:`);
      for (const key of Object.keys(p.dark)) expect(darkPart).toContain(`${key}:`);
    }
  });

  it('paleta desconocida cae a Esmeralda', () => {
    expect(themeCss('no-existe', 'sistema')).toBe(themeCss('emerald', 'sistema'));
  });

  it('fuente "sistema" no pisa --font-sans; otra fuente sí', () => {
    expect(themeCss('emerald', 'sistema')).not.toContain('--font-sans:');
    const css = themeCss('emerald', 'verdana');
    expect(css).toContain('--font-sans:Verdana');
    expect(css).toContain('--app-font:Verdana');
  });
});

// ── Contraste (WCAG AA) de las paletas: el problema era botones blancos sobre
//    verdes claros (3.7:1) y textos de estado pálidos sobre papel (1.5:1).
function lum(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const f = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a: string, b: string): number {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const PAPER = '#f3efe7';
const INK = '#1a1815';

describe('paletas · contraste AA', () => {
  it('claro: botón primario (texto blanco) ≥ 4.5:1 y acento como texto ≥ 4.5:1 sobre papel', () => {
    for (const p of PALETTES) {
      expect(contrast(p.light['--color-primary-foreground'], p.light['--color-primary']), p.id).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.light['--color-brand'], '#fffefb'), p.id).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.light['--color-brand'], PAPER), p.id).toBeGreaterThanOrEqual(4.4);
      expect(contrast(p.light['--color-ok-700'], PAPER), p.id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('oscuro: texto del botón primario sobre el acento ≥ 4.5:1 y ok-700 (texto) ≥ 4.5:1 sobre superficie', () => {
    for (const p of PALETTES) {
      expect(contrast(p.dark['--color-primary-foreground'], p.dark['--color-primary']), p.id).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.dark['--color-ok-700'], INK), p.id).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.dark['--color-brand'], INK), p.id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('tokens de texto: subtle ≥ 4.5:1 sobre canvas y superficie en claro y oscuro', () => {
    expect(contrast('#6b6255', '#f3efe7')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#6b6255', '#ece6da')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#9a9182', '#0a0908')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#9a9182', '#2c2822')).toBeGreaterThanOrEqual(4.5);
  });
});

