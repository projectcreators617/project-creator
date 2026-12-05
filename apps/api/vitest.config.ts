import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Integração usa o mesmo banco de teste e o mesmo Mailpit: um arquivo por vez.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
