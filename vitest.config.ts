import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Alias "@" → src para que las pruebas puedan importar módulos que usan rutas
// del proyecto (p. ej. src/lib/agent/config.ts importa "@/lib/db").
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
  },
});
