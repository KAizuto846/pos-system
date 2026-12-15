import { describe, it, expect } from 'vitest';
import { isEditableTarget, isPaletteShortcut, pageForLetter, fuzzyScore, filterCommands } from './shortcuts';

describe('shortcuts (DISENO-MEJORAS-13 §13)', () => {
  it('ignora atajos dentro de campos de texto', () => {
    expect(isEditableTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'textarea' })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV' })).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it('Ctrl+K y Cmd+K abren la paleta; K sola no', () => {
    expect(isPaletteShortcut({ key: 'k', ctrlKey: true })).toBe(true);
    expect(isPaletteShortcut({ key: 'K', metaKey: true })).toBe(true);
    expect(isPaletteShortcut({ key: 'k' })).toBe(false);
  });

  it('G+letra resuelve la página y respeta el rol', () => {
    expect(pageForLetter('p', true)?.href).toBe('/pos');
    expect(pageForLetter('I', true)?.href).toBe('/products');
    expect(pageForLetter('t', true)?.href).toBe('/rentabilidad');
    // Un cajero no puede ir a Rentabilidad aunque pulse G T
    expect(pageForLetter('t', false)).toBeNull();
    expect(pageForLetter('p', false)?.href).toBe('/pos');
    expect(pageForLetter('z', true)).toBeNull();
  });

  it('búsqueda difusa encuentra por subsecuencia y ordena mejor primero', () => {
    expect(fuzzyScore('inv', 'Inventario')).not.toBeNull();
    expect(fuzzyScore('xyz', 'Inventario')).toBeNull();
    const result = filterCommands('ven', [
      { label: 'Rentabilidad', hint: '/rentabilidad' },
      { label: 'Ventas', hint: '/sales' },
      { label: 'POS', hint: '/pos' },
    ]);
    expect(result[0].label).toBe('Ventas');
    expect(result.some((r) => r.label === 'POS')).toBe(false);
  });
});
