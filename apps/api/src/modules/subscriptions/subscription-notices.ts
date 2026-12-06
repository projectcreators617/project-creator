/**
 * Avisos de assinatura (§11). O aviso no app é criado na mesma transação da mudança; o
 * e-mail fica registrado em SubscriptionNotice e sai pelo worker (`sendSubscriptionEmails`),
 * que marca o envio na mesma transação em que põe o e-mail na fila: nada se perde nem duplica.
 */
import { formatBRL, type NotificationType } from "@pc/contracts";
import type { PrismaClient, Prisma, SubscriptionNoticeKind } from "@pc/db";
import type { PgBoss } from "pg-boss";
import type { Config } from "../../config/env.js";
import { subscriptionNoticeMessage } from "../../emails/templates.js";
import { enqueueEmail } from "../../jobs/email.job.js";
import { formatDateSaoPaulo } from "../../shared/dates.js";
import type { DataEncryptor } from "../../shared/security/encryption.js";
import { notify } from "../notifications/notifications.service.js";
import { getFinanceParameters } from "../settings/settings.service.js";

const DAY_MS = 86_400_000;

const noticeInclude = {
  plan: { select: { id: true, name: true } },
  creator: {
    select: {
      handle: true,
      publicName: true,
      userId: true,
      user: { select: { email: true, displayName: true } },
    },
  },
  subscriber: { select: { email: true, displayName: true } },
} satisfies Prisma.SubscriptionInclude;

type NoticeSubscription = Prisma.SubscriptionGetPayload<{ include: typeof noticeInclude }>;

interface NoticeText {
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  actionLabel: string;
}

/** Textos do aviso para o assinante e, quando cabe, para o criador. */
function noticeTexts(
  kind: SubscriptionNoticeKind,
  sub: NoticeSubscription,
  graceDays: number,
): { subscriber: NoticeText; creator: NoticeText | null } {
  const plan = sub.plan.name;
  const name = sub.creator.publicName;
  const mine = `/conta/assinaturas/${sub.id}`;
  const end = sub.currentPeriodEnd ? formatDateSaoPaulo(sub.currentPeriodEnd) : "";
  const fan = sub.subscriber.displayName;
  switch (kind) {
    case "ACTIVATED":
      return {
        subscriber: {
          type: "SUBSCRIPTION_ACTIVATED",
          title: "Assinatura ativa",
          body: `Sua assinatura do plano ${plan} de ${name} está ativa até ${end}.`,
          link: mine,
          actionLabel: "Ver a assinatura",
        },
        creator: {
          type: "CREATOR_NEW_SUBSCRIBER",
          title: "Novo assinante",
          body: `${fan} assinou o plano ${plan}.`,
          link: "/criador",
          actionLabel: "Abrir o painel",
        },
      };
    case "PAYMENT_NOT_CONFIRMED":
      return {
        subscriber: {
          type: "SUBSCRIPTION_PAYMENT_NOT_CONFIRMED",
          title: "Pagamento não confirmado",
          body: `O pagamento da assinatura do plano ${plan} de ${name} não foi confirmado, e a assinatura não começou. Nenhum valor foi cobrado.`,
          link: `/assinar/${sub.plan.id}`,
          actionLabel: "Tentar de novo",
        },
        creator: null,
      };
    case "RENEWAL_CHARGE_CREATED":
      return {
        subscriber: {
          type: "SUBSCRIPTION_RENEWAL_CHARGE",
          title: "Pix da renovação disponível",
          body: `A renovação do plano ${plan} de ${name} (${formatBRL(sub.amountCents)}) vence em ${end}. Pague o Pix para continuar com acesso.`,
          link: mine,
          actionLabel: "Pagar o Pix",
        },
        creator: null,
      };
    case "PAST_DUE": {
      const graceEnd = sub.currentPeriodEnd
        ? formatDateSaoPaulo(new Date(sub.currentPeriodEnd.getTime() + graceDays * DAY_MS))
        : "";
      return {
        subscriber: {
          type: "SUBSCRIPTION_PAST_DUE",
          title: "Pagamento da renovação pendente",
          body: `Não recebemos o pagamento da renovação do plano ${plan} de ${name}. Pague até ${graceEnd} para não perder a assinatura.`,
          link: mine,
          actionLabel: "Pagar agora",
        },
        creator: null,
      };
    }
    case "CANCELED":
      return {
        subscriber: {
          type: "SUBSCRIPTION_CANCELED",
          title: "Assinatura cancelada",
          body: `Você cancelou o plano ${plan} de ${name}. O acesso continua até ${end}, e nada mais será cobrado.`,
          link: mine,
          actionLabel: "Ver a assinatura",
        },
        creator: {
          type: "CREATOR_SUBSCRIPTION_CANCELED",
          title: "Assinatura cancelada",
          body: `${fan} cancelou o plano ${plan}. O acesso continua até ${end}.`,
          link: "/criador",
          actionLabel: "Abrir o painel",
        },
      };
    case "EXPIRED":
      return {
        subscriber: {
          type: "SUBSCRIPTION_EXPIRED",
          title: "Assinatura encerrada",
          body: `Sua assinatura do plano ${plan} de ${name} terminou.`,
          link: `/@${sub.creator.handle}`,
          actionLabel: "Ver o perfil",
        },
        creator: {
          type: "CREATOR_SUBSCRIPTION_ENDED",
          title: "Assinatura encerrada",
          body: `A assinatura de ${fan} no plano ${plan} terminou.`,
          link: "/criador",
          actionLabel: "Abrir o painel",
        },
      };
    case "REFUNDED":
      return {
        subscriber: {
          type: "SUBSCRIPTION_REFUNDED",
          title: "Reembolso concluído",
          body: `Devolvemos ${formatBRL(sub.amountCents)} da assinatura do plano ${plan} de ${name}. A assinatura foi encerrada e o acesso aos posts exclusivos terminou.`,
          link: mine,
          actionLabel: "Ver a assinatura",
        },
        creator: {
          type: "CREATOR_SUBSCRIPTION_REFUNDED",
          title: "Assinatura reembolsada",
          body: `A assinatura de ${fan} no plano ${plan} foi reembolsada e encerrada. O valor saiu do seu saldo pendente.`,
          link: "/criador",
          actionLabel: "Abrir o painel",
        },
      };
    case "CHARGEBACK":
      return {
        subscriber: {
          type: "SUBSCRIPTION_CHARGEBACK",
          title: "Assinatura encerrada",
          body: `O pagamento da assinatura do plano ${plan} de ${name} foi contestado junto ao cartão. A assinatura foi encerrada.`,
          link: mine,
          actionLabel: "Ver a assinatura",
        },
        creator: {
          type: "CREATOR_CHARGEBACK",
          title: "Pagamento contestado",
          body: `Um pagamento de ${fan} no plano ${plan} foi contestado junto ao cartão. O valor foi descontado do seu saldo e a assinatura foi encerrada.`,
          link: "/criador",
          actionLabel: "Abrir o painel",
        },
      };
    case "PAYMENT_REFUNDED":
      return {
        subscriber: {
          type: "PAYMENT_REFUNDED",
          title: "Pagamento devolvido",
          body: `Devolvemos um pagamento de ${formatBRL(sub.amountCents)} do plano ${plan} de ${name} que não tinha período a pagar. A assinatura não mudou.`,
          link: mine,
          actionLabel: "Ver a assinatura",
        },
        creator: null,
      };
  }
}

/** Registra o aviso: no app agora, e o e-mail para o worker enviar. */
export async function recordSubscriptionNotice(
  tx: Prisma.TransactionClient,
  input: { subscriptionId: string; kind: SubscriptionNoticeKind; paymentId?: string | null },
): Promise<void> {
  const [sub, finance] = await Promise.all([
    tx.subscription.findUniqueOrThrow({
      where: { id: input.subscriptionId },
      include: noticeInclude,
    }),
    getFinanceParameters(tx),
  ]);
  const texts = noticeTexts(input.kind, sub, finance.pastDueGraceDays);
  const { type, title, body, link } = texts.subscriber;
  await notify(tx, { userId: sub.subscriberUserId, type, title, body, link });
  if (texts.creator) {
    const creator = texts.creator;
    await notify(tx, {
      userId: sub.creator.userId,
      type: creator.type,
      title: creator.title,
      body: creator.body,
      link: creator.link,
    });
  }
  await tx.subscriptionNotice.create({
    data: {
      subscriptionId: sub.id,
      kind: input.kind,
      paymentId: input.paymentId ?? null,
    },
  });
}

export interface NoticeEmailDeps {
  prisma: PrismaClient;
  boss: PgBoss;
  encryptor: DataEncryptor;
  config: Pick<Config, "APP_WEB_URL">;
}

/**
 * Envia os e-mails dos avisos ainda não enviados. Trava cada aviso (SKIP LOCKED): dois
 * workers ao mesmo tempo não mandam o mesmo e-mail. Devolve quantos avisos tratou.
 */
export async function sendSubscriptionEmails(deps: NoticeEmailDeps, limit = 50): Promise<number> {
  const finance = await getFinanceParameters(deps.prisma);
  let sent = 0;
  for (let index = 0; index < limit; index += 1) {
    const done = await deps.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "SubscriptionNotice"
        WHERE "emailSentAt" IS NULL
        ORDER BY "createdAt" ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED`;
      const row = rows[0];
      if (!row) return false;
      const notice = await tx.subscriptionNotice.findUniqueOrThrow({
        where: { id: row.id },
        include: { subscription: { include: noticeInclude } },
      });
      const sub = notice.subscription;
      const texts = noticeTexts(notice.kind, sub, finance.pastDueGraceDays);
      const url = (path: string) => new URL(path, deps.config.APP_WEB_URL).toString();
      const send = (to: { email: string; displayName: string }, text: NoticeText) =>
        enqueueEmail(
          deps,
          subscriptionNoticeMessage({
            to: to.email,
            displayName: to.displayName,
            title: text.title,
            body: text.body,
            actionLabel: text.actionLabel,
            url: url(text.link),
          }),
          { tx },
        );
      await send(sub.subscriber, texts.subscriber);
      if (texts.creator) await send(sub.creator.user, texts.creator);
      await tx.subscriptionNotice.update({
        where: { id: notice.id },
        data: { emailSentAt: new Date() },
      });
      return true;
    });
    if (!done) break;
    sent += 1;
  }
  return sent;
}
