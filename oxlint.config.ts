import tsLint, { defineConfig } from "ts-lint/config"

export default defineConfig({
  extends: [tsLint],
  overrides: [
    {
      // Effect UI is a public preview: every one of its APIs is marked experimental.
      files: ["ui/**/*.ts"],
      rules: { "effecttsgo/experimental-api-usage": "off" },
    },
    {
      // The test preload sets OPT_PATH synchronously, before any module reads `src/paths.ts`.
      files: ["tests/data-dir.ts"],
      rules: { "effecttsgo/node-builtin-import": "off", "effecttsgo/process-env": "off" },
    },
  ],
})
