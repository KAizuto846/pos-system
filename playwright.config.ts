import { defineConfig } from "@playwright/test";
import path from "node:path";

// E2E-01: pruebas de humo de navegador contra el build standalone.
// - BD SQLite aislada en tests/.tmp/e2e.db (scripts/e2e-prepare.mjs).
// - SYNC_SECRET definido para que se pueda comprobar el fail-closed.
// - Requiere `npm run build` previo (el webServer usa .next/standalone/server.js).
const dbFile = path.resolve(__dirname, "tests", ".tmp", "e2e.db");
const dbUrl = `file:${dbFile}`;
const PORT = 3100;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "node scripts/e2e-prepare.mjs && node .next/standalone/server.js",
    url: `${BASE_URL}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(PORT),
      HOSTNAME: "127.0.0.1",
      DATABASE_URL: dbUrl,
      AUTH_SECRET: "e2e-secret-not-for-production-00000000000000000000",
      NEXT_PUBLIC_APP_URL: BASE_URL,
      SYNC_SECRET: "e2e-sync-secret",
    },
  },
});
