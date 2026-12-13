// ESLint-Konfiguration: typgeprüfte Regeln für TypeScript, kein console.* im Code
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "docs/**",
      "e2e/.data/**",
      "e2e/.build/**",
      "test-results/**",
      "playwright-report/**",
      ".dev/**",
      "packages/sdk/runtime/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["vitest.config.ts", "vitest.package.config.ts"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "no-console": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Build- und Hilfsskripte sind reines JavaScript ohne Typprüfung
    files: ["**/*.js", "**/*.mjs"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Funktionen höchstens 20 Zeilen (CLAUDE.md § Konventionen); Tests und Test-Infrastruktur ausgenommen
    files: [
      "packages/*/src/**/*.{ts,tsx}",
      "packages/*/{bin,scripts}/**/*.mjs",
      "packages/*/build.mjs",
      "scripts/**/*.mjs",
    ],
    ignores: ["scripts/test/**"],
    rules: {
      "max-lines-per-function": ["error", { max: 20, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    // internal ohne Node und DOM (CLAUDE.md § Struktur); Node-Teile nur in internal/node.ts
    files: ["packages/sdk/src/internal/**/*.ts"],
    ignores: ["packages/sdk/src/internal/node.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["node:*"], message: "Node-Code gehört nach internal/node.ts" }] },
      ],
      "no-restricted-globals": ["error", "window", "document", "Buffer", "process"],
    },
  },
  {
    // Der Loader läuft im Browser
    files: ["packages/loader/src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@evcc-addons/sdk/internal/node",
              message: "Node-Code, nicht im Browser nutzbar",
            },
          ],
        },
      ],
    },
  },
);
