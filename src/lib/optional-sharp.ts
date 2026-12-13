// PNG opcional: `sharp` trae un binario nativo (@img/sharp-win32-x64) que en
// algunas instalaciones de Windows no carga (ERR_DLOPEN_FAILED, código 126).
// Antes se importaba de forma estática, así que un fallo del binario tumbaba
// TODO el chunk del servidor: la app arrancaba y la pantalla quedaba en blanco.
// Aquí se carga en tiempo de ejecución y, si no está disponible, se devuelve
// null: el correo sale igual con HTML + CSV, sin el PNG de la tabla.
type SharpFactory = (input: Buffer) => {
  png: () => { toBuffer: () => Promise<Buffer> };
};

let sharpPromise: Promise<SharpFactory | null> | null = null;
let avisado = false;

async function loadSharp(): Promise<SharpFactory | null> {
  if (!sharpPromise) {
    sharpPromise = import("sharp")
      .then((m) => {
        const mod = m as unknown as { default?: SharpFactory };
        return mod.default ?? (m as unknown as SharpFactory);
      })
      .catch((e: unknown) => {
        if (!avisado) {
          avisado = true;
          console.warn(
            "[sharp] no disponible en este equipo; los correos saldrán sin PNG:",
            e instanceof Error ? e.message : e
          );
        }
        return null;
      });
  }
  return sharpPromise;
}

/** Convierte un SVG a PNG. Devuelve null si sharp no se puede cargar. */
export async function svgToPng(svg: string): Promise<Buffer | null> {
  const sharp = await loadSharp();
  if (!sharp) return null;
  try {
    return await sharp(Buffer.from(svg)).png().toBuffer();
  } catch (e) {
    console.warn("[sharp] fallo al renderizar PNG:", e instanceof Error ? e.message : e);
    return null;
  }
}
