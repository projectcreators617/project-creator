import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { endpointsTable, generateOpenApi } from "./document.js";

const docsDir = new URL("../../../../docs/", import.meta.url);

/** O Prettier alinha as colunas da tabela; a comparação ignora esse preenchimento. */
function normalizeTable(markdown: string): string {
  return markdown
    .replace(/\r\n/g, "\n")
    .replace(/-{3,}/g, "---")
    .replace(/[ \t]+/g, " ");
}

describe("documentação OpenAPI", () => {
  it("docs/api/openapi.json e a tabela do docs/API.md estão em dia com as rotas", async () => {
    const document = await generateOpenApi();
    const committed: unknown = JSON.parse(
      readFileSync(fileURLToPath(new URL("api/openapi.json", docsDir)), "utf8"),
    );
    // Se falhar: rode `pnpm --filter @pc/api openapi` e versione o resultado.
    expect(committed).toEqual(JSON.parse(JSON.stringify(document)));
    expect(
      normalizeTable(readFileSync(fileURLToPath(new URL("API.md", docsDir)), "utf8")),
    ).toContain(normalizeTable(endpointsTable(document)));
  });

  it("documenta as rotas de autenticação com os schemas de entrada", async () => {
    const document = await generateOpenApi();
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining(["/v1/auth/register", "/v1/auth/login", "/v1/auth/session"]),
    );
    // /health e /ready são de infraestrutura (monitores), não fazem parte do contrato.
    expect(Object.keys(document.paths)).not.toContain("/health");
    expect(JSON.stringify(document.paths["/v1/auth/register"])).toContain("birthDate");
  });
});
