import { describe, it, expect } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('no descarta el color del texto cuando hay un tamaño propio del tema', () => {
    const c = cn('bg-fg text-canvas', 'text-caption');
    expect(c).toContain('text-canvas');
    expect(c).toContain('text-caption');
    const d = cn('text-fg-muted', 'text-small');
    expect(d).toContain('text-fg-muted');
    expect(d).toContain('text-small');
  });

  it('sigue fusionando colores en conflicto', () => {
    expect(cn('text-fg', 'text-fg-muted')).toBe('text-fg-muted');
    expect(cn('text-caption', 'text-body')).toBe('text-body');
  });
});
