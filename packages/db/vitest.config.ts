import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Testes de integração compartilham o mesmo banco de teste: um arquivo por vez.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
