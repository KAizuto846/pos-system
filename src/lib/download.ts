// Descarga un archivo desde una URL de la API respetando Content-Disposition.
// Mismo patrón que usa el botón "Exportar CSV" de Productos (funciona en
// navegador y en Electron: el ancla con download dispara la descarga/guarda).

export async function downloadFromUrl(url: string, fallbackName: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('No se pudo descargar el archivo');
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/);
  const filename = match?.[1] || fallbackName;
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(objectUrl);
}
