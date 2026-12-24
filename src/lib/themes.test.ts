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
