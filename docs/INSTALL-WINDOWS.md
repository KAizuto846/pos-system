# Instalación en Windows (INSTALL-01)

## Instalador

- `install.bat` eleva a Administrador y ejecuta `install.ps1`.
- `install.ps1` soporta `-PerUser`, `-Uninstall` y verificación de
  prerrequisitos (Windows 10+, x64, espacio).
- El instalador NSIS de electron-builder es el artefacto principal
  (`Helios-Setup-<version>.exe`, `perMachine: true`, `oneClick: false`).
- `install.ps1` declara `Show-Banner` (línea 81) y la invoca en el punto de
  entrada (línea 367); `Write-Header`, `Write-Success`, `Write-Warning`,
  `Write-ErrorMsg`, `Write-Info` y `$Cyan/$Green/$Yellow/$Red/$Gray` existen.
  Revisión estática: no se reproduce el error `Show-Banner` de la issue #4.

## Estado de la issue #4

El reporte original (función `Show-Banner` no reconocida) no es reproducible
contra el `install.ps1` vigente por lectura y análisis de símbolos. **No se
cerró la issue**: falta la prueba de instalación en una VM Windows 10/11
limpia, que no está disponible en este entorno (Linux).

## Checklist de prueba en VM limpia (pendiente, G-REL/G-RELEASE)

1. VM Windows 10 y 11 x64, usuario estándar y administrador.
2. Ejecutar `Helios-Setup-<version>.exe` → instalación por máquina.
3. Probar `install.ps1 -PerUser` en carpeta con espacios.
4. Primer arranque: wizard (local / compartido), carga del POS, login.
5. Verificar que datos en `%APPDATA%/Helios` sobreviven una desinstalación.
6. Probar `install.bat` con PowerShell disponible y ausente (mensaje claro).
7. Adjuntar capturas y cerrar/actualizar la issue #4 con la evidencia.

## Notas

- El build de Windows (`npm run electron:build`) debe ejecutarse en Windows o
  en el runner `windows-latest` del workflow de release; no se valida por un
  build Linux.
- La firma Authenticode (`win.sign: null`, `verifyUpdateCodeSignature: false`)
  queda pendiente (G-RELEASE); el release se produce como borrador.
