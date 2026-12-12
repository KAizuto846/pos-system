// Limpia artefactos que no deben viajar en el paquete (instalador):
//  - bases SQLite locales (dev.db y sus WAL/SHM) que Next copia al standalone
//  - copias recursivas de dist-electron dentro del standalone
// Cada equipo crea su propia BD en %APPDATA%/POS System/pos.db.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '.next', 'standalone');
let removed = 0;

function walk(dir, depth = 0) {
  if (depth > 8 || !fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'dist-electron' || entry.name === 'backups') {
        fs.rmSync(full, { recursive: true, force: true });
        removed++;
        continue;
      }
      walk(full, depth + 1);
    } else if (/\.db(-wal|-shm)?$/i.test(entry.name)) {
      fs.rmSync(full, { force: true });
      removed++;
    }
  }
}

walk(root);
console.log(`[clean-standalone] artefactos eliminados: ${removed}`);
