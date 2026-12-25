import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// BOOT-01: configuración oficial del runner de pruebas.
// - Alias "@" → src (igual que tsconfig) para importar módulos del proyecto.
// - Entorno node (la mayoría de la lógica es servidor; los componentes se
//   prueban por lógica pura o con mocks explícitos).
// - globalSetup crea una base SQLite plantilla aplicando TODAS las migraciones
//   reales; cada prueba recibe una copia aislada (tests/helpers/test-db.ts).
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    exclude: ["node_modules", ".next", "dist-electron", "tests/e2e/**", "tests/.tmp/**"],
    globalSetup: ["tests/helpers/global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    pool: "forks",
  },
});
