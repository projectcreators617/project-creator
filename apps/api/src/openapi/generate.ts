// pnpm --filter @pc/api openapi — grava docs/api/openapi.json e a tabela de docs/API.md.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { endpointsTable, generateOpenApi } from "./document.js";

export const OPENAPI_FILE = fileURLToPath(
  new URL("../../../../docs/api/openapi.json", import.meta.url),
);
export const API_DOC_FILE = fileURLToPath(new URL("../../../../docs/API.md", import.meta.url));
export const TABLE_START = "<!-- endpoints:inicio (gerado por `pnpm --filter @pc/api openapi`) -->";
export const TABLE_END = "<!-- endpoints:fim -->";

const document = await generateOpenApi();
writeFileSync(OPENAPI_FILE, `${JSON.stringify(document, null, 2)}\n`);

const apiDoc = readFileSync(API_DOC_FILE, "utf8");
const start = apiDoc.indexOf(TABLE_START);
const end = apiDoc.indexOf(TABLE_END);
if (start === -1 || end === -1)
  throw new Error("Marcadores da tabela não encontrados em docs/API.md.");
writeFileSync(
  API_DOC_FILE,
  `${apiDoc.slice(0, start + TABLE_START.length)}\n\n${endpointsTable(document)}\n\n${apiDoc.slice(end)}`,
);
process.stdout.write(`[openapi] ${Object.keys(document.paths).length} caminhos documentados.\n`);
