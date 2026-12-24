export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-canvas px-4">
      {/* Marca de agua: sol Helios en 1-bit dithering */}
      <img
        src="/helios-watermark.svg"
        alt=""
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-24 h-[600px] w-[600px] opacity-[0.06] [image-rendering:pixelated] dark:invert"
      />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-xl border border-line bg-[#1f1b16] shadow-card">
            <img src="/icons/helios-mark-light.svg" alt="Helios" className="h-11 w-11 [image-rendering:pixelated]" style={{ aspectRatio: '1 / 1' }} />
          </div>
          <h1 className="text-title font-medium tracking-tight text-fg">
            Helios
          </h1>
          <p className="mt-1.5 text-small text-fg-muted">
            Punto de venta · Gestión de inventario
          </p>
        </div>
        {children}
      </div>
    </div>
  );
}
