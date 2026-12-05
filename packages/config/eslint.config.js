// Configuração ESLint compartilhada (flat config).
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/coverage/**",
      "**/playwright-report/**",
      "**/test-results/**",
      "**/generated/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-expect-error": "allow-with-description" },
      ],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "no-console": "error",
      eqeqeq: ["error", "always"],
    },
  },
  {
    // Regra 13 (SQL injection): uso de query bruta não segura é proibido.
    rules: {
      "no-restricted-properties": [
        "error",
        {
          property: "$queryRawUnsafe",
          message: "Proibido (PRODUCT_SPEC §13). Use $queryRaw com template.",
        },
        {
          property: "$executeRawUnsafe",
          message: "Proibido (PRODUCT_SPEC §13). Use $executeRaw com template.",
        },
      ],
    },
  },
  prettier,
);
