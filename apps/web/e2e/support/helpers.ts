import { createHmac, randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { E2E } from "./env";

export const PASSWORD = "Ventania-azul-42";

/** E-mail único por teste: nenhum teste depende de dados de outro. */
export function uniqueEmail(label: string): string {
  return `e2e-${label}-${Date.now()}-${randomBytes(3).toString("hex")}@exemplo.test`;
}

interface MailpitSummary {
  ID: string;
  Subject: string;
  To: { Address: string }[];
}

/**
 * Espera um e-mail para `to` cujo assunto contenha `subject` e devolve o link do site
 * encontrado no texto. Lê a API do Mailpit (serviço local).
 */
export async function linkFromEmail(to: string, subject: string, path: string): Promise<string> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const search = await fetch(
      `${E2E.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    );
    const { messages } = (await search.json()) as { messages: MailpitSummary[] };
    const message = messages.find((m) => m.Subject.includes(subject));
    if (message) {
      const full = (await (
        await fetch(`${E2E.mailpitUrl}/api/v1/message/${message.ID}`)
      ).json()) as {
        Text: string;
      };
      const escaped = path.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
      const match = new RegExp(`https?://\\S+${escaped}#token=[\\w-]+`).exec(full.Text);
      if (!match) throw new Error(`E-mail "${message.Subject}" sem link para ${path}.`);
      return match[0];
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Nenhum e-mail "${subject}" para ${to} em 20 s.`);
}

/** Quantos e-mails `to` recebeu com esse assunto (para conferir que NADA foi enviado). */
export async function countEmails(to: string, subject: string): Promise<number> {
  const search = await fetch(
    `${E2E.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
  );
  const { messages } = (await search.json()) as { messages: MailpitSummary[] };
  return messages.filter((m) => m.Subject.includes(subject)).length;
}

/** Código TOTP (RFC 6238: SHA-1, 6 dígitos, 30 s), como um aplicativo autenticador. */
export function totp(secretBase32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secretBase32.replace(/=+$/, "")) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  }
  const bytes = bits.match(/.{8}/g)?.map((byte) => Number.parseInt(byte, 2)) ?? [];
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const hmac = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/**
 * Próximo código TOTP ainda não usado: a API recusa reutilizar o mesmo intervalo de 30 s
 * (proteção contra replay), então, se preciso, espera o próximo intervalo.
 */
export async function freshTotp(secret: string, used: Set<string>): Promise<string> {
  for (;;) {
    const code = totp(secret);
    if (!used.has(code)) {
      used.add(code);
      return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

/** Cadastro pela tela; devolve depois que a API aceitou. */
export async function registerViaUi(
  page: Page,
  email: string,
  name = "Pessoa Teste",
): Promise<void> {
  await page.goto("/criar-conta");
  await page.getByLabel("Nome").fill(name);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Data de nascimento").fill("1990-05-10");
  await page.getByRole("checkbox", { name: /Li e aceito/ }).check();
  await page.getByRole("checkbox", { name: /18 anos ou mais/ }).check();
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByRole("heading", { name: "Confira seu e-mail" })).toBeVisible();
}

/** Abre o link do e-mail de confirmação e confirma. */
export async function confirmEmail(page: Page, email: string): Promise<void> {
  const link = await linkFromEmail(email, "Confirme seu e-mail", "/verificar-email");
  await page.goto(link);
  await page.getByRole("button", { name: "Confirmar e-mail" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText("E-mail confirmado.");
}

/** Conta pronta (cadastrada e confirmada), sem sessão aberta. */
export async function createVerifiedAccount(page: Page, label: string): Promise<string> {
  const email = uniqueEmail(label);
  await registerViaUi(page, email);
  await confirmEmail(page, email);
  return email;
}

export async function loginViaUi(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

export async function logoutViaUi(page: Page): Promise<void> {
  await page.goto("/conta");
  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page).toHaveURL(/\/entrar$/);
}

/** Verificação automática de acessibilidade: nenhuma violação séria ou crítica (WCAG A/AA). */
export async function expectNoSeriousA11yViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    serious.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`),
  ).toEqual([]);
}

/** Falha o teste se o navegador acusar violação da CSP ou erro de JavaScript. */
export function watchBrowserErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy|Refused to/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/**
 * Alerta de erro da tela, procurado só no conteúdo da página (<main>): o anunciador de
 * rotas do Next.js e a região dos avisos globais (toasts) também usam role="alert".
 */
export function errorAlert(page: Page) {
  return page.getByRole("main").locator('[role="alert"]');
}

/** Ativa a verificação em duas etapas pela tela da conta; devolve o segredo. */
export async function enableTwoFactor(page: Page, used: Set<string>): Promise<string> {
  await page.goto("/conta");
  await page.getByRole("button", { name: "Ativar verificação em duas etapas" }).click();
  await page.locator("#tf-password").fill(PASSWORD);
  await page.getByRole("button", { name: "Continuar" }).click();
  const secret = (await page.locator("code").first().textContent())?.replace(/\s/g, "") ?? "";
  await page
    .getByLabel("Código de 6 dígitos mostrado no aplicativo")
    .fill(await freshTotp(secret, used));
  await page.getByRole("button", { name: "Ativar", exact: true }).click();
  await page.getByRole("button", { name: "Já guardei os códigos" }).click();
  return secret;
}
