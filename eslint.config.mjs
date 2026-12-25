import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Artefactos y dependencias locales:
    "dist-electron/**",
    "coverage/**",
    "tests/.tmp/**",
    "relay/node_modules/**",
    "whatsapp-bridge/node_modules/**",
  ]),

  // Scripts de Node/Electron/relay/bridge: CommonJS y sin React.
  // El proyecto usa require() legítimamente en estos procesos (no son bundle
  // de Next ni TypeScript estricto); no se aplican reglas de React/TS.
  {
    files: [
      "electron/**/*.js",
      "relay/**/*.js",
      "scripts/**/*.js",
      "whatsapp-bridge/**/*.mjs",
      "scan-nesting.js",
    ],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "react-hooks/rules-of-hooks": "off",
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/purity": "off",
      "react-hooks/immutability": "off",
      "react-hooks/refs": "off",
      "no-empty": "off",
      "no-unused-vars": "off",
    },
  },

  // React Compiler (eslint-plugin-react-hooks v6): las reglas de "set state
  // in effect", pureza e inmutabilidad marcan patrones heredados de la UI que
  // funcionan y no forman parte de la estabilización de integridad (P0/P1).
  // Se dejan como aviso para que el gate de CI sea accionable y para que el
  // seguimiento de limpieza de UI sea visible sin bloquear el release.
  {
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/refs": "warn",
    },
  },
]);

export default eslintConfig;
