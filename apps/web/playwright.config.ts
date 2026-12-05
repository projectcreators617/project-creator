import { defineConfig, devices } from "@playwright/test";
import { backendEnv, E2E, webEnv } from "./e2e/support/env";

/**
 * Testes de ponta a ponta (PRODUCT_SPEC §18): navegador real contra API, worker e site
 * de verdade, com e-mails lidos no Mailpit. Pré-requisito: `pnpm services:start`.
 * Ver docs/DEVELOPMENT.md e docs/adr/0013.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/support/global-setup.ts",
  // Em série: os fluxos compartilham o rate limit por IP da API (todos vêm da mesma máquina).
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env["CI"]),
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: E2E.webUrl,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      // Celular: telas e acessibilidade. Os fluxos completos rodam no desktop, para não
      // estourar o limite de cadastros por hora vindos do mesmo IP.
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      grep: /@mobile/,
    },
  ],
  webServer: [
    {
      command: "node e2e/support/start-backend.mjs",
      url: `${E2E.apiUrl}/health`,
      env: backendEnv(),
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: "pipe",
    },
    {
      // Build de produção: valida a CSP estrita (sem 'unsafe-inline'/'unsafe-eval').
      command: `pnpm exec next build && pnpm exec next start --port ${E2E.webPort}`,
      url: E2E.webUrl,
      env: webEnv(),
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
});
