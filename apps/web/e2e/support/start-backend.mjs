// Sobe a API e o worker para os testes E2E (chamado pelo Playwright em webServer).
// O ambiente já vem pronto do playwright.config.ts; este script só inicia os dois
// processos e encerra ambos se um deles cair.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const apiDir = fileURLToPath(new URL("../../../api/", import.meta.url));
const children = ["src/server.ts", "src/worker.ts"].map((entry) =>
  // Comando fixo (sem dados externos); shell necessário para achar pnpm.cmd no Windows.
  spawn(`pnpm exec tsx ${entry}`, { cwd: apiDir, stdio: "inherit", shell: true }),
);

// No Windows, kill() encerra só o shell e deixa o processo do tsx órfão na porta: derruba a árvore.
function stop(child) {
  if (process.platform === "win32" && child.pid) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    child.kill();
  }
}

function stopAll(code) {
  for (const child of children) if (child.exitCode === null) stop(child);
  process.exit(code);
}

for (const child of children) child.on("exit", (code) => stopAll(code ?? 1));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stopAll(0));
