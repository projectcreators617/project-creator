import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { backendEnv, E2E } from "./env";

/** Banco de teste com as migrações e o seed:base aplicados; Mailpit no ar. */
export default async function globalSetup(): Promise<void> {
  const dbDir = fileURLToPath(new URL("../../../../packages/db/", import.meta.url));
  const env = { ...process.env, DATABASE_URL: backendEnv()["DATABASE_URL"] };
  execSync("pnpm run migrate:deploy", { cwd: dbDir, env, stdio: "pipe" });
  execSync("pnpm run seed:base", { cwd: dbDir, env, stdio: "pipe" });

  const mailpit = await fetch(`${E2E.mailpitUrl}/api/v1/info`).catch(() => null);
  if (!mailpit?.ok) {
    throw new Error(`Mailpit não respondeu em ${E2E.mailpitUrl}. Rode \`pnpm services:start\`.`);
  }
}
