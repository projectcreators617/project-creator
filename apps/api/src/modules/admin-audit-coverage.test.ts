/**
 * "Nenhuma ação admin sem auditoria (testado)" (PRODUCT_SPEC §22 item 11).
 *
 * Toda rota administrativa que muda algo precisa estar nesta tabela, com a ação de auditoria
 * que ela grava. O teste falha se surgir rota nova sem entrada aqui, se a ação não for gravada
 * pelo código ou se nenhum teste de integração conferir que ela ficou na auditoria.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const AUDITED_ADMIN_ROUTES: Record<string, string[]> = {
  "POST /admin/jobs/:id/retry": ["admin.job.retried"],
  "POST /admin/users/:id/status": ["admin.user.status.updated"],
  "PUT /admin/commission/global": ["commission.global.updated"],
  "PUT /admin/commission/creators/:handle": [
    "commission.creator.updated",
    "commission.creator.cleared",
  ],
  "POST /admin/creator-applications/:id/approve": ["creator.application.approved"],
  "POST /admin/creator-applications/:id/reject": ["creator.application.rejected"],
  "POST /admin/creator-invites": ["creator.invite.created"],
  "POST /admin/payouts/:id/approve": ["payout.approved"],
  "POST /admin/payouts/:id/reject": ["payout.rejected"],
  "POST /admin/payments/:id/refund": ["refund.granted"],
  "POST /admin/reconciliation/:id/resolve": ["reconciliation.resolved"],
  "POST /admin/reconciliation/run": ["reconciliation.run.manual"],
  "POST /admin/reports/:id/decision": ["moderation.report.decided"],
  "POST /admin/appeals/:id/decision": ["moderation.appeal.decided"],
  "PUT /admin/staff": ["admin.staff.updated"],
  "PUT /admin/access/invite-only": ["access.invite_only.updated"],
  "POST /admin/access/invites": ["access.invites.added"],
  "POST /admin/access/invites/:id/revoke": ["access.invite.revoked"],
};

const modulesDir = dirname(fileURLToPath(import.meta.url));

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

const files = filesUnder(modulesDir).filter((path) => path.endsWith(".ts"));
const read = (path: string) => readFileSync(path, "utf8");
const productionSource = files
  .filter((path) => !path.endsWith(".test.ts"))
  .map(read)
  .join("\n");
const integrationTests = files
  .filter((path) => path.endsWith(".integration.test.ts"))
  .map(read)
  .join("\n");

function mutatingAdminRoutes(): string[] {
  const routes: string[] = [];
  const pattern = /\.(post|put|patch|delete)\(\s*"(\/admin[^"]*)"/g;
  for (const path of files.filter((file) => file.endsWith(".routes.ts"))) {
    for (const match of read(path).matchAll(pattern)) {
      routes.push(`${match[1]?.toUpperCase()} ${match[2]}`);
    }
  }
  return routes.sort();
}

describe("auditoria das ações administrativas", () => {
  it("toda rota administrativa que muda algo tem ação de auditoria declarada", () => {
    expect(mutatingAdminRoutes()).toEqual(Object.keys(AUDITED_ADMIN_ROUTES).sort());
  });

  it.each(Object.entries(AUDITED_ADMIN_ROUTES))(
    "%s grava a auditoria e um teste de integração confere",
    (_route, actions) => {
      for (const action of actions) {
        expect(productionSource, `código não grava "${action}"`).toContain(`"${action}"`);
        expect(integrationTests, `nenhum teste confere "${action}"`).toContain(`"${action}"`);
      }
    },
  );
});
