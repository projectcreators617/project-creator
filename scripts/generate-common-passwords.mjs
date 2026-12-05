#!/usr/bin/env node
// Gera apps/api/src/modules/auth/password-policy/common-passwords.data.ts
// Uso: node scripts/generate-common-passwords.mjs <caminho do 10k-most-common.txt do SecLists>
// Fonte: https://github.com/danielmiessler/SecLists (Passwords/Common-Credentials/10k-most-common.txt), licença MIT.
import { readFileSync, writeFileSync } from "node:fs";

const source = process.argv[2];
if (!source) throw new Error("Informe o caminho do arquivo 10k-most-common.txt");

// Complemento pt-BR (escrito para este projeto): senhas e bases comuns no Brasil.
const PT_BR = `senha senhas minhasenha senhasegura segredo segura mudar mudar123 123mudar trocar
brasil brasileiro brasileira flamengo corinthians palmeiras saopaulo vasco gremio cruzeiro
santos botafogo fluminense internacional atletico bahia sport fortaleza vitoria
jesus deus deusefiel jesuscristo amor amorzinho meuamor teamo teamomuito familia felicidade
saudade paixao princesa principe estrela chocolate futebol cachorro gatinho abacaxi morango
batata banana pipoca bolacha biscoito brigadeiro gabriel lucas mateus pedro maria ana julia
beatriz joao jose carlos rafael bruno fernanda amanda camila juliana mariana leticia larissa
eduardo gustavo felipe guilherme vitor daniel thiago rodrigo leonardo matheus vinicius
admin administrador usuario teste testando qualquer projeto criador assinatura plataforma
mae pai vovo vovó filho filha bebe neném nenem casa carro moto escola trabalho
asdfgh asdfghjkl qwerty qwertyuiop zxcvbnm abcdef abc123 abcd1234`;

const words = new Set();
for (const line of readFileSync(source, "utf8").split(/\r?\n/)) {
  const word = line.trim().toLowerCase();
  if (word) words.add(word);
}
const original = words.size;
for (const word of PT_BR.split(/\s+/)) if (word) words.add(word.toLowerCase());

const sorted = [...words].sort();
const out = `// ARQUIVO GERADO por scripts/generate-common-passwords.mjs — não edite à mão.
// Lista base: SecLists "10k-most-common.txt" (${original} entradas), licença MIT,
// Copyright (c) 2018 Daniel Miessler — https://github.com/danielmiessler/SecLists
// Complemento pt-BR escrito para este projeto (${sorted.length - original} entradas novas).
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
${sorted.map((word) => `  ${JSON.stringify(word)},`).join("\n")}
]);
`;
writeFileSync("apps/api/src/modules/auth/password-policy/common-passwords.data.ts", out);
process.stdout.write(
  `[common-passwords] ${sorted.length} entradas (${original} SecLists + pt-BR)\n`,
);
