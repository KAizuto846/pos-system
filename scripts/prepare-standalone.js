// Copia los assets que Next no incluye solo en `output: "standalone"`.
// Sin esto, el .exe sirve HTML pero los chunks JS/CSS dan 404: la interfaz se
// ve, pero botones, diálogos y formularios no responden.
//
// Next 16 (turbopack) deja el servidor en `.next/standalone/server.js` (raíz
// plana); versiones anteriores lo dejaban en `.next/standalone/<app>/server.js`.
// Aquí se detectan ambos casos: si solo se asumía el segundo, el script no
// copiaba nada y el instalador salía sin JS/CSS (pantalla en blanco).
const fs = require("fs");
const path = require("path");

const root = process.cwd();
const standaloneRoot = path.join(root, ".next", "standalone");

function resolveStandaloneApp() {
  if (!fs.existsSync(standaloneRoot)) return null;
  // Caso plano: server.js directamente en .next/standalone
  if (fs.existsSync(path.join(standaloneRoot, "server.js"))) return standaloneRoot;
  // Caso con subcarpeta: .next/standalone/<nombre>/server.js
  for (const entry of fs.readdirSync(standaloneRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(standaloneRoot, entry.name);
    if (fs.existsSync(path.join(candidate, "server.js"))) return candidate;
  }
  return null;
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dest, { recursive: true });
  let n = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      n += copyDir(from, to);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
      n++;
    }
  }
  return n;
}

const standaloneApp = resolveStandaloneApp();
if (!standaloneApp) {
  console.error("[prepare-standalone] no se encontró server.js en .next/standalone — ¿corriste next build?");
  process.exit(1);
}

const staticSrc = path.join(root, ".next", "static");
const staticDest = path.join(standaloneApp, ".next", "static");
const publicSrc = path.join(root, "public");
const publicDest = path.join(standaloneApp, "public");

const a = copyDir(staticSrc, staticDest);
const b = copyDir(publicSrc, publicDest);

const chunks = path.join(staticDest, "chunks");
const count = fs.existsSync(chunks) ? fs.readdirSync(chunks).length : 0;
console.log(
  `[prepare-standalone] destino: ${path.relative(root, standaloneApp)} · static: ${a} archivos (${count} chunks) · public: ${b} archivos`
);

if (count === 0) {
  console.error("[prepare-standalone] ERROR: no se copió ningún chunk; el instalador saldría en blanco.");
  process.exit(1);
}
