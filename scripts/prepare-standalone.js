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

// Puente de WhatsApp (§5.3): el .exe debe traer el proceso hijo con Baileys.
// Se copia la carpeta completa (server.mjs + package.json + node_modules) al
// standalone; sin node_modules el instalador saldría sin puente.
const bridgeSrc = path.join(root, "whatsapp-bridge");
const bridgeDest = path.join(standaloneApp, "whatsapp-bridge");
if (fs.existsSync(path.join(bridgeSrc, "server.mjs"))) {
 const hasModules = fs.existsSync(path.join(bridgeSrc, "node_modules", "baileys"));
 const copied = copyDir(bridgeSrc, bridgeDest);
 console.log(`[prepare-standalone] whatsapp-bridge: ${copied} archivos copiados${hasModules ? "" : " (AVISO: sin node_modules/baileys; el .exe no podrá abrir WhatsApp)"}`);
 if (!hasModules) console.error("[prepare-standalone] ERROR: whatsapp-bridge/node_modules/baileys no existe (corre: npm ci --prefix whatsapp-bridge --omit=dev)");
 // Podar lo que no se usa en tiempo de ejecución (mapas, docs, tests, .ts):
 // el puente pesa ~36 MB y así el instalador no crece de más.
 let pruned = 0;
 const prune = (dir) => {
 for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
 if (e.isDirectory()) {
 if (/^(test|tests|docs|doc|example|examples|\.github)$/i.test(e.name)) {
 fs.rmSync(path.join(dir, e.name), { recursive: true, force: true });
 pruned++;
 } else {
 prune(path.join(dir, e.name));
 }
 } else if (/\.(map|md|ts|tsx|flow)$/i.test(e.name) || /^(README|CHANGELOG|LICENSE)/i.test(e.name)) {
 fs.rmSync(path.join(dir, e.name), { force: true });
 pruned++;
 }
 }
 };
 if (hasModules) prune(path.join(bridgeDest, "node_modules"));
 console.log(`[prepare-standalone] whatsapp-bridge: ${pruned} elementos podados (.map/.md/tests)`);
} else {
 console.log("[prepare-standalone] whatsapp-bridge no presente: se omite");
}

// Módulos externos con hash de Next: `.next/node_modules/@prisma/client-<hash>`
// y `sharp-<hash>` son SYMLINKS que el servidor standalone requiere por nombre
// y que no viven dentro de `.next/standalone`. Si no se copian al paquete, al
// arrancar fuera del repo falla la carga del instrumentation hook
// ("Cannot find module '@prisma/client-<hash>'") y la app no abre.
// Se copian dereferenciados (contenido real) al node_modules del standalone.
const nextModules = path.join(root, ".next", "node_modules");
const standaloneModules = path.join(standaloneApp, "node_modules");
if (fs.existsSync(nextModules)) {
 let externals = 0;
 const copySymlinkTarget = (linkPath, destPath) => {
 try {
 const real = fs.realpathSync(linkPath);
 const st = fs.statSync(real);
 if (st.isDirectory()) externals += copyDir(real, destPath);
 else {
 fs.mkdirSync(path.dirname(destPath), { recursive: true });
 fs.copyFileSync(real, destPath);
 externals++;
 }
 } catch (e) {
 console.error(`[prepare-standalone] no se pudo copiar módulo externo ${linkPath}: ${e.message}`);
 }
 };
 for (const entry of fs.readdirSync(nextModules, { withFileTypes: true })) {
 const from = path.join(nextModules, entry.name);
 if (entry.name.startsWith("@") && entry.isDirectory()) {
 for (const sub of fs.readdirSync(from, { withFileTypes: true })) {
 if (!sub.isSymbolicLink()) continue;
 copySymlinkTarget(path.join(from, sub.name), path.join(standaloneModules, entry.name, sub.name));
 }
 } else if (entry.isSymbolicLink()) {
 copySymlinkTarget(from, path.join(standaloneModules, entry.name));
 }
 }
 console.log(`[prepare-standalone] módulos externos con hash: ${externals} archivos copiados desde .next/node_modules`);
 // Guardia: si algún externo con hash no quedó en el standalone, el paquete no
 // abriría fuera del repo. Mejor romper el build que publicar un .exe muerto.
 let missing = 0;
 for (const entry of fs.readdirSync(nextModules, { withFileTypes: true })) {
 const rel = entry.name.startsWith("@") && entry.isDirectory()
 ? fs.readdirSync(path.join(nextModules, entry.name)).map((n) => path.join(entry.name, n))
 : [entry.name];
 for (const r of rel) {
 if (!fs.existsSync(path.join(standaloneModules, r))) {
 console.error(`[prepare-standalone] FALTA el módulo externo ${r} en el standalone`);
 missing++;
 }
 }
 }
 if (missing > 0) {
 console.error(`[prepare-standalone] ERROR: ${missing} módulo(s) externo(s) sin copiar; el .exe no arrancaría.`);
 process.exit(1);
 }
}

if (count === 0) {
  console.error("[prepare-standalone] ERROR: no se copió ningún chunk; el instalador saldría en blanco.");
  process.exit(1);
}
