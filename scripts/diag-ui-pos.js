/**
 * diag-ui-pos.js — Prueba decisiva en la máquina del cliente Windows.
 *
 * Determina de qué lado está la pantalla vacía:
 *  A) Si el SERVIDOR standalone sirve HTML completo en ese equipo
 *     (entonces el problema está en la ventana de Chromium/Electron)
 *  B) Si el servidor TAMBIÉN sirve vacío ahí (entonces es del lado del
 *     servidor en esa máquina: antivirus bloqueando chunks, etc.)
 *
 * No toca la BD, no abre la app normal. Solo levanta un servidor temporal
 * en el puerto 3999 y le hace fetch. Súper seguro de correr.
 *
 * CÓMO (en el equipo del cliente, PowerShell):
 *   $exe = "C:\Program Files\Helios\Helios.exe"   # ajusta la ruta
 *   Copy-Item diag-ui-pos.js "$env:TEMP\diag-ui-pos.js"
 *   $env:ELECTRON_RUN_AS_NODE = "1"
 *   & $exe "$env:TEMP\diag-ui-pos.js" 2>&1 | Tee-Object "$env:USERPROFILE\Desktop\diag-ui.txt"
 * (cierra el POS normal antes, para evitar puertos ocupados)
 */
const { spawn } = require("child_process");
const path = require("path");

const EXE = process.execPath; // el mismo binario Electron corriendo como node
const PORT = 3999;
// Ruta por defecto del cliente; se puede sobreescribir: & $exe diag-ui-pos.js "C:\ruta\standalone"
let ROOT = path.join(process.env.ProgramFiles || "C:\\Program Files",
  "Helios", "resources", "standalone");
if (process.argv[2]) ROOT = process.argv[2];
const SERVER = path.join(ROOT, "server.js");
const fs = require("fs");

if (!fs.existsSync(SERVER)) {
  console.log("[X] No encuentro el servidor standalone en: " + SERVER);
  console.log("    Ajusta ROOT en este archivo a la carpeta que contiene server.js");
  process.exit(1);
}

console.log("=== DIAGNÓSTICO UI — " + new Date().toISOString() + " ===");
console.log("[1] Levantando servidor temporal en http://127.0.0.1:" + PORT + " ...");

const child = spawn(EXE, [SERVER], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOSTNAME: "127.0.0.1", ELECTRON_RUN_AS_NODE: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.on("data", d => process.stdout.write("[srv] " + d.toString()));
child.stderr.on("data", d => process.stdout.write("[srv!err] " + d.toString()));
child.on("close", code => console.log("[srv] terminó con código " + code));

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  await sleep(6000);

  for (const ruta of ["/", "/login"]) {
    try {
      const res = await fetch("http://127.0.0.1:" + PORT + ruta, { redirect: "manual" });
      const html = await res.text();
      console.log(`\n[2] GET ${ruta} → HTTP ${res.status}, ${html.length} bytes`);
      console.log("    primeros 300 chars: " + JSON.stringify(html.slice(0, 300)));
      const vacio = html.replace(/<script[\s\S]*?<\/script>/g, "").length < 500;
      console.log(vacio ? "    ⚠️ RESPUESTA CASI VACÍA → problema del SERVIDOR en esta máquina"
                        : "    ✓ HTML COMPLETO → el servidor sirve bien en esta máquina");
    } catch (e) {
      console.log(`\n[2] GET ${ruta} → ERROR: ${e.message}`);
    }
  }

  console.log("\n=== CONCLUSIÓN ===");
  console.log("Si ambas rutas dan HTML COMPLETO aquí, el problema NO es el servidor:");
  console.log("es la ventana de Chromium. Solución inmediata: cerrar Helios y borrar");
  console.log("(o renombrar) estas carpetas de caché — NO se toca pos.db:");
  console.log('  %APPDATA%\\pos-system-new\\Service Worker');
  console.log('  %APPDATA%\\pos-system-new\\Cache');
  console.log('  %APPDATA%\\pos-system-new\\Code Cache');
  console.log('  %APPDATA%\\pos-system-new\\GPUCache');
  console.log('  %APPDATA%\\pos-system-new\\Local Storage');
  console.log('  %APPDATA%\\pos-system-new\\IndexedDB');
  console.log("(renombrarlas a .bak es reversible; pos.db, config.json y server.log NO se tocan)");

  child.kill();
  process.exit(0);
})();
