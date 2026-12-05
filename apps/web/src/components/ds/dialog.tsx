"use client";

/**
 * Modal, Drawer e ConfirmDialog sobre o <dialog> nativo com showModal(): o navegador
 * prende o foco dentro dele, torna o resto da página inerte, fecha com Esc e devolve o
 * foco a quem o abriu. Aqui só ligamos o estado do React a isso.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { MESSAGES } from "@/messages/pt-BR";
import { Button, IconButton } from "./button";
import { cx } from "./cx";
import { IconClose } from "./icons";

interface BaseDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** Clicar fora fecha (padrão: sim). Desligue em formulários longos. */
  closeOnBackdrop?: boolean;
  /** Impede fechar enquanto uma ação está em andamento. */
  busy?: boolean;
}

function useNativeDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return ref;
}

function DialogShell({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  closeOnBackdrop = true,
  busy = false,
  variant,
  role,
}: BaseDialogProps & { variant: "modal" | "drawer"; role?: "alertdialog" }) {
  const ref = useNativeDialog(open);
  const titleId = useId();
  const descriptionId = useId();

  return (
    <dialog
      ref={ref}
      role={role}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        // Esc: o React decide se fecha (ex.: não fechar durante uma ação).
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (closeOnBackdrop && !busy && event.target === event.currentTarget) onClose();
      }}
      className={cx(
        "m-0 max-h-none max-w-none bg-surface p-0 text-text shadow-overlay backdrop:bg-overlay",
        variant === "modal" &&
          "top-1/2 left-1/2 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl",
        variant === "drawer" && "top-0 left-0 h-dvh w-[min(22rem,calc(100%-3rem))]",
      )}
    >
      {/* Conteúdo num contêiner próprio: cliques nele nunca contam como "fora". */}
      <div className={cx("flex flex-col", variant === "drawer" ? "h-full" : "max-h-[85dvh]")}>
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="flex flex-col gap-1">
            <h2 id={titleId} className="font-display text-title-sm font-bold">
              {title}
            </h2>
            {description ? (
              <div id={descriptionId} className="text-[0.9375rem] text-text-muted">
                {description}
              </div>
            ) : null}
          </div>
          <IconButton
            label={MESSAGES.ds.close}
            icon={<IconClose />}
            onClick={onClose}
            disabled={busy}
            className="-mt-1.5 -mr-2"
          />
        </div>
        {children ? <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div> : null}
        {footer ? (
          <div className="flex flex-col-reverse gap-2 border-t border-border px-5 py-4 sm:flex-row sm:justify-end">
            {footer}
          </div>
        ) : null}
      </div>
    </dialog>
  );
}

export function Modal(props: BaseDialogProps) {
  return <DialogShell variant="modal" {...props} />;
}

/** Painel lateral (menus no celular, filtros). */
export function Drawer(props: BaseDialogProps) {
  return <DialogShell variant="drawer" {...props} />;
}

/**
 * Confirmação de ação destrutiva (PRODUCT_SPEC §5.4): o texto explica a consequência,
 * o botão diz exatamente o que acontece e "Cancelar" vem primeiro no foco.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  consequence,
  confirmLabel,
  cancelLabel = MESSAGES.common.cancel,
  destructive = true,
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  consequence: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
}) {
  return (
    <DialogShell
      variant="modal"
      role="alertdialog"
      open={open}
      onClose={onClose}
      title={title}
      description={consequence}
      closeOnBackdrop={false}
      busy={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy} autoFocus>
            {cancelLabel}
          </Button>
          <Button variant={destructive ? "danger" : "primary"} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
