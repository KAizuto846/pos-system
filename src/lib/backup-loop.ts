// Loop automático de respaldos. Corre dentro del servidor (funciona en Electron
// y en web). Revisa cada 60 segundos si toca ejecutar un respaldo según la
// configuración (intervalo en horas). El lock evita solapamientos.
// Al arrancar hace una revisión a los 15 s (catch-up si el equipo estuvo
// apagado y ya tocaba respaldar).

import { getBackupConfig, shouldRunBackup, runBackup } from "@/lib/backup";

let loopStarted = false;
let backupInFlight = false;

async function tick() {
 if (backupInFlight) return;
 backupInFlight = true;
 try {
 const config = await getBackupConfig();
 if (!shouldRunBackup(config)) return;

 const result = await runBackup(config);
 if (result.ok) {
 console.log(`[backup] ${config.lastResult || "Respaldo completado"}`);
 } else {
 console.warn(`[backup] Fallo: ${result.error}`);
 }
 } catch (e) {
 console.error("[backup] Loop error:", e instanceof Error ? e.message : e);
 } finally {
 backupInFlight = false;
 }
}

export function startBackupLoop() {
 if (loopStarted) return;
 loopStarted = true;

 setTimeout(() => { void tick(); }, 15_000);
 setInterval(() => { void tick(); }, 60000);
 console.log("[backup] Loop iniciado (revisión cada 60 s, primera a los 15 s)");
}
