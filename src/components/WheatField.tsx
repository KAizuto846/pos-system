'use client';

// Paisaje 6:1 de campo de trigo con sol (flux-3-image-klein → panorama de
// 4032×672 → matriz de puntos 1-bit de 432×72). La máscara PNG usa el canal
// alfa para cada punto y el color viene de `bg-fg`: tinta en tema claro,
// claro en tema oscuro. Es responsive: el contenedor mantiene la proporción
// 6:1 y se adapta al ancho disponible.

import { WHEAT_MASK } from './wheat-mask';

export default function WheatField({ className = '' }: { className?: string }) {
  return (
    <div className={`w-full overflow-hidden rounded-xl border border-line bg-surface px-3 py-3 sm:px-5 ${className}`}>
      <div
        role="img"
        aria-label="Campo de trigo con el sol"
        className="w-full bg-fg"
        style={{
          aspectRatio: '6 / 1',
          WebkitMaskImage: `url("${WHEAT_MASK}")`,
          maskImage: `url("${WHEAT_MASK}")`,
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
          WebkitMaskSize: '100% 100%',
          maskSize: '100% 100%',
          WebkitMaskPosition: 'center',
          maskPosition: 'center',
        }}
      />
    </div>
  );
}
