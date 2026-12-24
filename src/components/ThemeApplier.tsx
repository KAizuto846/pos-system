'use client';

import { useLayoutEffect } from 'react';
import { applySavedTheme, applyTheme } from '@/lib/themes';

// Aplica el tema guardado (paleta + fuente) antes del primer paint y lo
// re-aplica cuando cambia el modo claro/oscuro. useLayoutEffect evita el
// error de hidratación. El re-aplicar usa el set de variables claro/oscuro
// de la paleta — antes solo restauraba las vars guardadas y no existían
// sets por modo, así que bg-brand/text-brand volvían al verde por defecto.
export function ThemeApplier() {
 useLayoutEffect(() => {
 // La paleta vigente viene del servidor (BD) en data-palette/data-font del
 // <html>; localStorage solo es respaldo para pantallas sin hidratación.
 const root = document.documentElement;
 const applyCurrent = () => {
 const paletteId = root.dataset.palette;
 const fontId = root.dataset.font;
 if (paletteId && fontId) applyTheme(paletteId, fontId);
 else applySavedTheme();
 };

 applyCurrent();

 // UserThemeToggle toglea la clase .dark en <html>: re-aplicar para que
 // la paleta use los tonos del modo nuevo.
 const observer = new MutationObserver(() => {
 applyCurrent();
 });
 observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-palette', 'data-font'] });
 return () => observer.disconnect();
 }, []);

 return null;
}
