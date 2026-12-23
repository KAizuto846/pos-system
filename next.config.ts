import type { NextConfig } from "next";

const nextConfig: NextConfig = {
 output: "standalone",
 // Sin basePath: el POS se sirve en la raíz del funnel de Tailscale puerto 10000
 // (https://riz0308.tail0820b4.ts.net:10000). El 443 quedó para Ares y demás
 // servicios con mounts por prefijo — no servir el POS por el 443.
 allowedDevOrigins: ["192.168.10.214", "192.168.1.229", "localhost", "127.0.0.1", "riz0308.tail0820b4.ts.net", "riz.tail0820b4.ts.net"],
 experimental: {
 serverActions: {
 bodySizeLimit: "2mb",
 },
 },
 images: {
 remotePatterns: [],
 },
 // Nunca empaquetar bases de datos locales dentro del standalone/instalador:
 // cada equipo usa %APPDATA%/POS System/pos.db (o el archivo indicado).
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
