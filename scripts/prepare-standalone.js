// Copia los assets que Next no incluye solo en `output: "standalone"`.
// Sin esto, el .exe sirve HTML pero los chunks JS/CSS dan 404: la interfaz se
// ve, pero botones, diálogos y formularios no responden.
const fs = require("fs");
const path = require("path");

const root = process.cwd();
const standaloneApp = path.join(root, ".next", "standalone", "pos-system");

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

if (!fs.existsSync(standaloneApp)) {
  console.error("[prepare-standalone] no existe .next/standalone/pos-system — ¿corriste next build?");
  process.exit(0);
}

const staticSrc = path.join(root, ".next", "static");
const staticDest = path.join(standaloneApp, ".next", "static");
const publicSrc = path.join(root, "public");
const publicDest = path.join(standaloneApp, "public");

const a = copyDir(staticSrc, staticDest);
const b = copyDir(publicSrc, publicDest);

const chunks = path.join(staticDest, "chunks");
const count = fs.existsSync(chunks) ? fs.readdirSync(chunks).length : 0;
console.log(`[prepare-standalone] static: ${a} archivos (${count} chunks) · public: ${b} archivos`);

if (count === 0) {
  console.error("[prepare-standalone] AVISO: no se copió ningún chunk; revisa .next/static");
  process.exit(1);
}
