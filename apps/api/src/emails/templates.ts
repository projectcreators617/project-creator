/**
 * Modelos de e-mail transacional (pt-BR). Sempre com versão texto; HTML simples e responsivo.
 * Nunca incluir dados sensíveis além do necessário (PRODUCT_SPEC §11).
 */
import { BRAND } from "@pc/contracts";
import type { EmailMessage } from "../providers/email/index.js";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

interface Layout {
  to: string;
  subject: string;
  greeting: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  footer: string;
}

function render({ to, subject, greeting, paragraphs, action, footer }: Layout): EmailMessage {
  const text = [
    greeting,
    "",
    ...paragraphs.flatMap((p) => [p, ""]),
    ...(action ? [`${action.label}: ${action.url}`, ""] : []),
    footer,
    "",
    `— ${BRAND.name}`,
  ].join("\n");

  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f5f5f4;font-family:Arial,Helvetica,sans-serif;color:#1c1917">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px">
<tr><td>
<p style="margin:0 0 16px;font-size:16px">${escapeHtml(greeting)}</p>
${paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5">${escapeHtml(p)}</p>`).join("\n")}
${
  action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#1c1917;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-size:16px">${escapeHtml(action.label)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#57534e;word-break:break-all">Se o botão não funcionar, copie e cole este endereço no navegador:<br>${escapeHtml(action.url)}</p>`
    : ""
}
<p style="margin:24px 0 0;font-size:13px;color:#57534e">${escapeHtml(footer)}</p>
<p style="margin:8px 0 0;font-size:13px;color:#57534e">— ${escapeHtml(BRAND.name)}</p>
</td></tr></table></body></html>`;

  return { to, subject, text, html };
}

export function verifyEmailMessage(input: {
  to: string;
  displayName: string;
  url: string;
  ttlHours: number;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Confirme seu e-mail — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      "Para concluir seu cadastro, confirme que este endereço de e-mail é seu.",
      `O link vale por ${input.ttlHours} horas e só pode ser usado uma vez.`,
    ],
    action: { label: "Confirmar e-mail", url: input.url },
    footer: "Se você não criou uma conta, ignore este e-mail: nenhuma conta será ativada.",
  });
}

export function accountAlreadyExistsMessage(input: {
  to: string;
  displayName: string;
  loginUrl: string;
  resetUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Tentativa de cadastro com seu e-mail — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      "Alguém tentou criar uma conta usando este e-mail, mas você já tem uma conta conosco.",
      `Para entrar, acesse ${input.loginUrl}. Se esqueceu a senha, você pode criar uma nova pelo link abaixo.`,
    ],
    action: { label: "Criar nova senha", url: input.resetUrl },
    footer: "Se não foi você, pode ignorar este e-mail. Sua conta continua protegida.",
  });
}
