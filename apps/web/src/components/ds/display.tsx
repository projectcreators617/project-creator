/**
 * Componentes de exibição (PRODUCT_SPEC §5.3): Card, Badge, Avatar, Skeleton,
 * EmptyState, ErrorState, MoneyDisplay, StatCard e LockedContent.
 */
import type { ComponentProps, ReactNode } from "react";
import { formatBRL } from "@/lib/format";
import { MESSAGES } from "@/messages/pt-BR";
import { ButtonLink } from "./button";
import { cx } from "./cx";
import {
  IconAlert,
  IconArrowDown,
  IconArrowUp,
  IconCheckCircle,
  IconInbox,
  IconInfo,
  IconLock,
} from "./icons";

/* Card ------------------------------------------------------------------ */

type CardProps = ComponentProps<"div"> & {
  /** Destaque com a cor da marca (ex.: plano recomendado). */
  highlighted?: boolean;
  padding?: "none" | "md" | "lg";
};

export function Card({ highlighted = false, padding = "md", className, ...props }: CardProps) {
  return (
    <div
      className={cx(
        "rounded-lg bg-surface",
        highlighted ? "border-2 border-brand" : "border border-border",
        padding === "md" && (highlighted ? "p-[1.0625rem]" : "p-[1.125rem]"),
        padding === "lg" && (highlighted ? "p-[1.4375rem]" : "p-6"),
        className,
      )}
      {...props}
    />
  );
}

/* Badge ----------------------------------------------------------------- */

export type BadgeTone =
  "neutral" | "brand" | "exclusive" | "success" | "warning" | "error" | "info";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-muted text-text-muted",
  brand: "bg-brand-soft text-text",
  exclusive: "bg-exclusive-soft text-exclusive",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  error: "bg-error-soft text-error",
  info: "bg-info-soft text-info",
};

export function Badge({
  tone = "neutral",
  icon,
  children,
  className,
}: {
  tone?: BadgeTone;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-caption font-semibold",
        BADGE_TONES[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

/* Avatar ---------------------------------------------------------------- */

const AVATAR_SIZES = { sm: "size-8 text-xs", md: "size-11 text-sm", lg: "size-18 text-xl" };

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase() || "?";
}

/**
 * Foto ou, sem foto, as iniciais do nome. O nome sempre aparece em texto ao lado do
 * avatar, então a imagem é decorativa (alt vazio) e as iniciais ficam ocultas.
 */
export function Avatar({
  name,
  src,
  size = "md",
  className,
}: {
  name: string;
  src?: string | null;
  size?: keyof typeof AVATAR_SIZES;
  className?: string;
}) {
  const classes = cx(
    "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand font-display font-bold text-on-brand",
    AVATAR_SIZES[size],
    className,
  );
  if (src) {
    // Imagens de perfil chegam por URL assinada (Fase 2); <img> evita configurar domínios aqui.
    // eslint-disable-next-line @next/next/no-img-element -- origem dinâmica, dimensões fixas pelo contêiner
    return <img src={src} alt="" className={cx(classes, "object-cover")} />;
  }
  return (
    <span aria-hidden="true" className={classes}>
      {initials(name)}
    </span>
  );
}

/* Skeleton -------------------------------------------------------------- */

/** Bloco de espera. Decorativo: quem o usa anuncia o carregamento (aria-busy ou texto). */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "block animate-pulse rounded-md bg-surface-sunken motion-reduce:animate-none",
        className,
      )}
    />
  );
}

/** Área carregando: anuncia o estado uma vez e mostra os blocos de espera. */
export function LoadingRegion({
  label = MESSAGES.common.loading,
  children,
  className,
}: {
  label?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div aria-busy="true" className={className}>
      <span role="status" className="sr-only">
        {label}
      </span>
      {children}
    </div>
  );
}

/* EmptyState / ErrorState ----------------------------------------------- */

interface StateProps {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
  /** Nível do título, para manter a hierarquia da página (padrão: h2). */
  headingLevel?: 2 | 3;
}

function StateBox({
  title,
  description,
  action,
  icon,
  className,
  headingLevel = 2,
  tone,
}: StateProps & { tone: "neutral" | "error" }) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={cx(
        "flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-10 text-center",
        tone === "error" ? "border-error bg-error-soft" : "border-border-strong bg-surface",
        className,
      )}
    >
      <span
        className={cx(
          "inline-flex size-12 items-center justify-center rounded-full",
          tone === "error" ? "bg-surface text-error" : "bg-surface-muted text-text-muted",
        )}
      >
        {icon}
      </span>
      <Heading className="font-display text-title-sm font-bold text-text">{title}</Heading>
      {description ? (
        <p className="max-w-md text-[0.9375rem] text-text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}

export function EmptyState(props: StateProps) {
  return <StateBox tone="neutral" icon={props.icon ?? <IconInbox size={24} />} {...props} />;
}

export function ErrorState(props: StateProps) {
  return <StateBox tone="error" icon={props.icon ?? <IconAlert size={24} />} {...props} />;
}

/* MoneyDisplay ---------------------------------------------------------- */

/** Valor em reais a partir de centavos inteiros, com algarismos de largura fixa. */
export function MoneyDisplay({
  cents,
  suffix,
  size = "md",
  className,
}: {
  cents: number;
  /** Periodicidade, ex.: "/mês". */
  suffix?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span className={cx("tabular font-semibold text-text", className)}>
      <span className={size === "lg" ? "text-title-md" : size === "md" ? "text-lg" : "text-base"}>
        {formatBRL(cents)}
      </span>
      {suffix ? <span className="ml-0.5 text-sm font-normal text-text-muted">{suffix}</span> : null}
    </span>
  );
}

/* StatCard -------------------------------------------------------------- */

/**
 * Indicador com variação opcional. A direção da variação é dita em texto e ícone,
 * nunca só pela cor (WCAG 1.4.1).
 */
export function StatCard({
  label,
  value,
  change,
  className,
}: {
  label: string;
  value: ReactNode;
  change?: { direction: "up" | "down"; text: string; positive: boolean };
  className?: string;
}) {
  return (
    <Card className={cx("flex flex-col gap-1.5", className)}>
      <p className="text-sm font-medium text-text-muted">{label}</p>
      <p className="tabular font-display text-title-md font-bold text-text">{value}</p>
      {change ? (
        <p
          className={cx(
            "inline-flex items-center gap-1 text-caption font-semibold",
            change.positive ? "text-success" : "text-error",
          )}
        >
          {change.direction === "up" ? <IconArrowUp size={14} /> : <IconArrowDown size={14} />}
          {change.text}
        </p>
      ) : null}
    </Card>
  );
}

/* LockedContent --------------------------------------------------------- */

/**
 * Post exclusivo para quem não assina. Recebe só o que a API libera para não
 * assinantes (título e, se houver, um trecho curto): nunca mídia nem texto completo
 * (PRODUCT_SPEC §4.1 e §7.3). A liberação real acontece no servidor.
 */
export function LockedContent({
  title,
  teaser,
  planName,
  subscribeHref,
  imageUrl,
  meta,
  headingLevel = 3,
  className,
}: {
  title: string;
  teaser?: string;
  /** Plano mínimo que libera o post. */
  planName?: string;
  /** Página de assinatura. Sem ela (planos chegam na Fase 3), o botão não aparece. */
  subscribeHref?: string;
  /** Imagem de prévia escolhida pelo criador: arquivo separado e público, nunca a mídia do post. */
  imageUrl?: string | null;
  meta?: ReactNode;
  headingLevel?: 2 | 3;
  className?: string;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <article
      className={cx("overflow-hidden rounded-lg border border-border bg-surface", className)}
    >
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- prévia pública servida pela API
        <img src={imageUrl} alt="" className="aspect-video w-full object-cover" />
      ) : (
        <div className="flex h-32 flex-col items-center justify-center gap-1.5 bg-exclusive-soft text-exclusive">
          <IconLock size={24} />
          <span className="text-caption font-semibold">{MESSAGES.ds.locked.forSubscribers}</span>
        </div>
      )}
      <div className="flex flex-col gap-2 p-4">
        <Badge tone="exclusive" className="self-start">
          {MESSAGES.ds.locked.badge}
        </Badge>
        <Heading className="font-display text-base font-bold text-text">{title}</Heading>
        {teaser ? <p className="line-clamp-2 text-sm text-text-muted">{teaser}</p> : null}
        {meta ? <div className="text-caption text-text-muted">{meta}</div> : null}
        {subscribeHref ? (
          <ButtonLink
            href={subscribeHref}
            variant="secondary"
            size="sm"
            className="mt-1 self-start"
          >
            {planName ? MESSAGES.ds.locked.subscribePlan(planName) : MESSAGES.ds.locked.subscribe}
          </ButtonLink>
        ) : null}
      </div>
    </article>
  );
}

/* Alert ----------------------------------------------------------------- */

const ALERT_TONES = {
  error: {
    classes: "border-error bg-error-soft",
    icon: <IconAlert size={18} />,
    iconClass: "text-error",
  },
  success: {
    classes: "border-success bg-success-soft",
    icon: <IconCheckCircle size={18} />,
    iconClass: "text-success",
  },
  warning: {
    classes: "border-warning bg-warning-soft",
    icon: <IconAlert size={18} />,
    iconClass: "text-warning",
  },
  info: {
    classes: "border-info bg-info-soft",
    icon: <IconInfo size={18} />,
    iconClass: "text-info",
  },
} as const;

/**
 * Mensagem de resultado dentro da página. Erro usa role="alert" (anunciado na hora);
 * os demais, role="status". O tom é dito pelo ícone e pelo texto, não só pela cor.
 */
export function Alert({
  kind,
  title,
  children,
  className,
}: {
  kind: keyof typeof ALERT_TONES;
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const tone = ALERT_TONES[kind];
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={cx(
        "flex gap-3 rounded-md border-l-4 px-4 py-3 text-[0.9375rem] text-text",
        tone.classes,
        className,
      )}
    >
      <span className={cx("mt-0.5 shrink-0", tone.iconClass)}>{tone.icon}</span>
      <div className="flex flex-col gap-0.5">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}
