'use client';

import { useLayoutEffect } from 'react';
import { applySavedTheme } from '@/lib/themes';

// Aplica el tema guardado (paleta + fuente) antes del primer paint y lo
// re-aplica cuando cambia el modo claro/oscuro. useLayoutEffect evita el
// error de hidratación. El re-aplicar usa el set de variables claro/oscuro
// de la paleta — antes solo restauraba las vars guardadas y no existían
// sets por modo, así que bg-brand/text-brand volvían al verde por defecto.
export function ThemeApplier() {
 useLayoutEffect(() => {
 applySavedTheme();

 // UserThemeToggle toglea la clase .dark en <html>: re-aplicar para que
 // la paleta use los tonos del modo nuevo.
 const root = document.documentElement;
 const observer = new MutationObserver(() => {
 applySavedTheme();
 });
 observer.observe(root, { attributes: true, attributeFilter: ['class'] });
 return () => observer.disconnect();
 }, []);

 return null;
}
