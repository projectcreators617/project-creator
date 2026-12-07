/**
 * Modelos de e-mail transacional (pt-BR). Sempre com versão texto; HTML simples e responsivo.
 * Nunca incluir dados sensíveis além do necessário (PRODUCT_SPEC §11).
 */
import { BRAND } from "@pc/contracts";
import type { EmailMessage } from "../providers/email/index.js";
import { formatDateTimeSaoPaulo } from "../shared/dates.js";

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

/** "fulano@exemplo.com" -> "fu***@exemplo.com" (para avisos enviados a outro endereço). */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 2)}***@${domain}`;
}

const SECURITY_FOOTER =
  "Se não foi você, redefina sua senha agora e encerre as outras sessões na sua conta.";

export function passwordResetMessage(input: {
  to: string;
  displayName: string;
  url: string;
  ttlMinutes: number;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Redefinição de senha — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      "Recebemos um pedido para criar uma nova senha para a sua conta.",
      `O link vale por ${input.ttlMinutes} minutos e só pode ser usado uma vez. Ao trocar a senha, todas as sessões abertas serão encerradas.`,
    ],
    action: { label: "Criar nova senha", url: input.url },
    footer: "Se você não pediu, ignore este e-mail: sua senha continua a mesma.",
  });
}

export function passwordChangedMessage(input: {
  to: string;
  displayName: string;
  when: string;
  resetUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Sua senha foi alterada — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [`A senha da sua conta foi alterada em ${input.when} (horário de Brasília).`],
    action: { label: "Não fui eu: redefinir senha", url: input.resetUrl },
    footer: SECURITY_FOOTER,
  });
}

export function emailChangeConfirmMessage(input: {
  to: string;
  displayName: string;
  url: string;
  ttlHours: number;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Confirme seu novo e-mail — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      "Para usar este endereço na sua conta, confirme que ele é seu.",
      `O link vale por ${input.ttlHours} horas e só pode ser usado uma vez. Até a confirmação, o e-mail antigo continua valendo.`,
    ],
    action: { label: "Confirmar novo e-mail", url: input.url },
    footer: "Se você não pediu esta troca, ignore este e-mail.",
  });
}

export function emailChangeRequestedMessage(input: {
  to: string;
  displayName: string;
  newEmailMasked: string;
  resetUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Pedido de troca de e-mail — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      `Foi pedida a troca do e-mail da sua conta para ${input.newEmailMasked}. A troca só acontece depois que o novo endereço for confirmado.`,
    ],
    action: { label: "Não fui eu: redefinir senha", url: input.resetUrl },
    footer: SECURITY_FOOTER,
  });
}

export function emailChangedMessage(input: {
  to: string;
  displayName: string;
  newEmailMasked: string;
  when: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `O e-mail da sua conta foi alterado — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      `Em ${input.when} (horário de Brasília), o e-mail da sua conta passou a ser ${input.newEmailMasked}. Este endereço não recebe mais avisos da conta.`,
      "Se não foi você, fale com o suporte imediatamente.",
    ],
    footer: "Guardamos o registro desta alteração para sua segurança.",
  });
}

export function newDeviceLoginMessage(input: {
  to: string;
  displayName: string;
  device: string;
  when: string;
  resetUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Novo acesso à sua conta — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      `Sua conta foi acessada em ${input.when} (horário de Brasília) por um dispositivo que não reconhecemos: ${input.device}.`,
      "Se foi você, não precisa fazer nada.",
    ],
    action: { label: "Não fui eu: redefinir senha", url: input.resetUrl },
    footer: SECURITY_FOOTER,
  });
}

/** Aviso genérico de mudança de segurança da conta (2FA, códigos de recuperação). */
export function securityNoticeMessage(input: {
  to: string;
  displayName: string;
  subject: string;
  sentence: string;
  when: string;
  resetUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `${input.subject} — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [`${input.sentence} Data: ${input.when} (horário de Brasília).`],
    action: { label: "Não fui eu: redefinir senha", url: input.resetUrl },
    footer: SECURITY_FOOTER,
  });
}

// --- Criadores (Fase 2) -------------------------------------------------------------

const CREATOR_FOOTER = "Você recebeu este e-mail por causa de uma ação na sua conta.";

export function creatorApplicationReceivedMessage(input: {
  to: string;
  displayName: string;
  statusUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Recebemos sua candidatura de criador — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      "Sua candidatura para publicar na plataforma chegou e está na fila de análise.",
      "Avisaremos por e-mail assim que houver uma resposta.",
    ],
    action: { label: "Acompanhar candidatura", url: input.statusUrl },
    footer: CREATOR_FOOTER,
  });
}

export function creatorApplicationApprovedMessage(input: {
  to: string;
  displayName: string;
  handle: string;
  panelUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Sua candidatura foi aprovada — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      `Sua candidatura foi aprovada. Seu perfil @${input.handle} já existe e está em configuração.`,
      "No painel do criador você completa o perfil e a verificação de identidade antes de publicar conteúdo exclusivo.",
    ],
    action: { label: "Abrir o painel do criador", url: input.panelUrl },
    footer: CREATOR_FOOTER,
  });
}

export function creatorApplicationRejectedMessage(input: {
  to: string;
  displayName: string;
  reason: string;
  statusUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Resposta da sua candidatura de criador — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      "Analisamos sua candidatura e, por enquanto, ela não foi aprovada.",
      `Motivo: ${input.reason}`,
      "Você pode enviar uma nova candidatura quando quiser.",
    ],
    action: { label: "Ver candidatura", url: input.statusUrl },
    footer: CREATOR_FOOTER,
  });
}

export function creatorInviteMessage(input: {
  to: string;
  url: string;
  ttlDays: number;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Convite para publicar como criador — ${BRAND.name}`,
    greeting: "Olá!",
    paragraphs: [
      "Você foi convidado para publicar como criador, sem passar pela fila de candidaturas.",
      `Entre (ou crie sua conta) com este mesmo e-mail e abra o link abaixo. Ele vale por ${input.ttlDays} dias e só funciona uma vez.`,
    ],
    action: { label: "Aceitar convite", url: input.url },
    footer: "Se você não esperava este convite, ignore este e-mail.",
  });
}

export function kycApprovedMessage(input: {
  to: string;
  displayName: string;
  panelUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Identidade verificada — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      "Sua verificação de identidade foi aprovada.",
      "Agora você pode publicar conteúdo exclusivo para assinantes, e seu perfil passa a aparecer na busca.",
    ],
    action: { label: "Abrir o painel do criador", url: input.panelUrl },
    footer: CREATOR_FOOTER,
  });
}

export function kycRejectedMessage(input: {
  to: string;
  displayName: string;
  reason: string;
  verificationUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Verificação de identidade não aprovada — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      "Sua verificação de identidade não foi aprovada.",
      `Motivo: ${input.reason}`,
      "Você pode iniciar uma nova verificação pelo painel do criador.",
    ],
    action: { label: "Verificar de novo", url: input.verificationUrl },
    footer: CREATOR_FOOTER,
  });
}

/** Aviso de assinatura (§11): mesmo texto do aviso no app, com o link para ver. */
export function subscriptionNoticeMessage(input: {
  to: string;
  displayName: string;
  title: string;
  body: string;
  actionLabel: string;
  url: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `${input.title} — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [input.body],
    action: { label: input.actionLabel, url: input.url },
    footer:
      "Você recebe este e-mail porque tem uma assinatura na plataforma ou recebe assinaturas nela.",
  });
}

/** Aviso financeiro ao criador (saldo liberado, repasse, dados de recebimento, §11). */
export function creatorFinanceNoticeMessage(input: {
  to: string;
  displayName: string;
  title: string;
  body: string;
  url: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `${input.title} — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [input.body],
    action: { label: "Abrir o financeiro", url: input.url },
    footer: CREATOR_FOOTER,
  });
}

export function dataExportReadyMessage(input: {
  to: string;
  displayName: string;
  expiresAt: Date;
  panelUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Sua cópia dos dados está pronta — ${BRAND.name}`,
    greeting: `Olá, ${input.displayName}!`,
    paragraphs: [
      "A cópia dos seus dados que você pediu está pronta para baixar no painel, em Conta → Privacidade.",
      `Ela fica disponível até ${formatDateTimeSaoPaulo(input.expiresAt)} e depois é apagada. Por segurança, o link de download só aparece com você logado.`,
    ],
    action: { label: "Abrir Privacidade", url: input.panelUrl },
    footer: SECURITY_FOOTER,
  });
}

export function accountDeletedMessage(input: {
  to: string;
  displayName: string;
  brandName: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `Conta excluída — ${input.brandName}`,
    greeting: `Olá, ${input.displayName}.`,
    paragraphs: [
      "Sua conta foi excluída a seu pedido. Seus dados pessoais foram anonimizados e você foi desconectado de todos os aparelhos.",
      "Registros de pagamentos e repasses são mantidos pelo prazo exigido por lei, sem ligação com seu nome ou e-mail.",
      "Este é o último e-mail que você recebe de nós.",
    ],
    footer: CREATOR_FOOTER,
  });
}

/** Alerta operacional para a equipe (§18). Só contagens: nenhum dado pessoal. */
export function opsAlertMessage(input: {
  to: string;
  summary: string;
  lines: string[];
  panelUrl: string;
}): EmailMessage {
  return render({
    to: input.to,
    subject: `[Alerta] ${input.summary} — ${BRAND.name}`,
    greeting: "Olá, equipe!",
    paragraphs: [
      input.summary,
      ...input.lines,
      "O que fazer em cada caso está nos runbooks (docs/runbooks).",
    ],
    action: { label: "Abrir a administração", url: input.panelUrl },
    footer: "Você recebeu este e-mail porque está na lista de alertas da operação (ALERT_EMAILS).",
  });
}
