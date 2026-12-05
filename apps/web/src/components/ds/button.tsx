/**
 * Botões (PRODUCT_SPEC §5.3). Estados: padrão, hover, foco visível, desabilitado,
 * carregando (aria-busy, sem segundo clique) e perigo. Altura mínima de 44 px no
 * tamanho padrão, para toque no celular (WCAG 2.5.8).
 */
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { MESSAGES } from "@/messages/pt-BR";
import { cx } from "./cx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "md" | "sm";

const BASE =
  "inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap select-none " +
  "transition-colors duration-(--duration-fast) " +
  "disabled:cursor-not-allowed aria-busy:cursor-wait";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-brand text-on-brand not-disabled:hover:bg-brand-hover " +
    "disabled:bg-surface-sunken disabled:text-text-subtle",
  secondary:
    "border border-brand bg-surface text-brand not-disabled:hover:bg-brand-soft not-disabled:hover:text-text " +
    "disabled:border-border disabled:bg-surface disabled:text-text-subtle",
  ghost:
    "bg-transparent text-brand not-disabled:hover:bg-surface-muted " + "disabled:text-text-subtle",
  danger:
    "bg-error text-surface not-disabled:hover:bg-error-hover " +
    "disabled:bg-surface-sunken disabled:text-text-subtle",
};

const SIZES: Record<ButtonSize, string> = {
  md: "min-h-11 px-5 text-[0.9375rem]",
  sm: "min-h-9 px-3.5 text-sm",
};

export function buttonClasses({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className,
}: {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
  fullWidth?: boolean | undefined;
  className?: string | undefined;
} = {}): string {
  return cx(BASE, VARIANTS[variant], SIZES[size], fullWidth && "w-full", className);
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none",
        className,
      )}
    />
  );
}

type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  /** Mostra o indicador, anuncia "carregando" e bloqueia novos cliques. */
  loading?: boolean;
  /** Texto lido por leitores de tela enquanto carrega (padrão: "Carregando…"). */
  loadingLabel?: string;
};

export function Button({
  variant,
  size,
  fullWidth,
  loading = false,
  loadingLabel = MESSAGES.common.loading,
  className,
  disabled,
  children,
  type = "button",
  onClick,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      // Durante o carregamento o botão continua focável (aria-disabled), para o foco não se perder.
      disabled={disabled}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={loading ? (event) => event.preventDefault() : onClick}
      className={buttonClasses({ variant, size, fullWidth, className })}
      {...props}
    >
      {loading ? <Spinner /> : null}
      {children}
      {loading ? <span className="sr-only">{loadingLabel}</span> : null}
    </button>
  );
}

type ButtonLinkProps = ComponentProps<typeof Link> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
};

/** Link com aparência de botão: para navegação, nunca para ações. */
export function ButtonLink({ variant, size, fullWidth, className, ...props }: ButtonLinkProps) {
  return <Link className={buttonClasses({ variant, size, fullWidth, className })} {...props} />;
}

type IconButtonProps = Omit<ComponentProps<"button">, "children"> & {
  /** Nome acessível obrigatório: o ícone sozinho não diz o que o botão faz. */
  label: string;
  icon: ReactNode;
  variant?: "ghost" | "secondary";
  size?: ButtonSize;
};

export function IconButton({
  label,
  icon,
  variant = "ghost",
  size = "md",
  className,
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-md transition-colors duration-(--duration-fast) disabled:cursor-not-allowed disabled:text-text-subtle",
        variant === "ghost"
          ? "text-text hover:bg-surface-muted"
          : "border border-border-strong bg-surface text-text hover:bg-surface-muted",
        size === "md" ? "size-11" : "size-9",
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  );
}
