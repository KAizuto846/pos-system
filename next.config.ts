import type { NextConfig } from "next";

// WEBSEC-01: cabeceras de seguridad y CSP mínima (DEC-09).
// - Producción: sin `unsafe-eval`; `script-src`/`style-src` requieren
//   `unsafe-inline` porque Next inyecta scripts y estilos inline en la
//   hidratación (no se usa nonce para no romper el App Router standalone).
// - `connect-src` permite http(s)/ws(s) porque la impresión remota y el funnel
//   se configuran por equipo desde la UI.
// - `allowedDevOrigins` ya no incluye hosts personales: en producción no se
//   configura y en desarrollo solo localhost/127.0.0.1.
const isDev = process.env.NODE_ENV === "development";

const csp = [
  "default-src 'self'",
  isDev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' http: https: ws: wss:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Cámara/lector y micrófono solo para el propio origen (POS, dictado).
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), bluetooth=()" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=15552000" }]),
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Sin basePath: el POS se sirve en la raíz del funnel de Tailscale.
  // Orígenes de desarrollo: solo locales y únicamente en dev; el bundle de
  // producción no depende de hosts personales.
  ...(isDev ? { allowedDevOrigins: ["localhost", "127.0.0.1"] } : {}),
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },
  images: {
    remotePatterns: [],
  },
  // Nunca empaquetar bases de datos locales dentro del standalone/instalador:
  // cada equipo usa %APPDATA%/Helios/pos.db (o el archivo indicado).
  outputFileTracingExcludes: {
    "*": ["prisma/**/*.db", "prisma/**/*.db-wal", "prisma/**/*.db-shm", "backups/**"],
  },
  // Paquetes que se cargan con import() dinámico: el trazador de Next no los
  // incluye solo, y sin ellos la importación de DBF/XLSX/CSV falla en el .exe
  // con "Cannot find module".
  outputFileTracingIncludes: {
    "/api/import/**": [
      "./node_modules/dbffile/**",
      "./node_modules/xlsx/**",
      "./node_modules/papaparse/**",
      "./node_modules/cfb/**",
      "./node_modules/codepage/**",
      "./node_modules/ssf/**",
      "./node_modules/wmf/**",
      "./node_modules/word/**",
      "./node_modules/adler-32/**",
      "./node_modules/crc-32/**",
      "./node_modules/frac/**",
    ],
  },
};

export default nextConfig;
