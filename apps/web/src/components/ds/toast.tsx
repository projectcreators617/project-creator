"use client";

/**
 * Avisos rápidos de retorno ("Salvo", "Não foi possível..."). As regiões ao vivo ficam
 * sempre no DOM para que leitores de tela anunciem cada aviso novo. Sucesso e informação
 * somem sozinhos; erros ficam até a pessoa fechar (WCAG 2.2.1).
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { MESSAGES } from "@/messages/pt-BR";
import { IconButton } from "./button";
import { cx } from "./cx";
import { IconAlert, IconCheckCircle, IconClose, IconInfo } from "./icons";

type ToastTone = "success" | "error" | "info";

interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastApi {
  show: (toast: Omit<Toast, "id">) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const AUTO_DISMISS_MS = 6000;

const TONES: Record<ToastTone, { icon: ReactNode; classes: string }> = {
  success: { icon: <IconCheckCircle />, classes: "text-success" },
  error: { icon: <IconAlert />, classes: "text-error" },
  info: { icon: <IconInfo />, classes: "text-info" },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback(
    (toast: Omit<Toast, "id">) => {
      const id = nextId.current++;
      setToasts((current) => [...current.slice(-2), { ...toast, id }]);
      if (toast.tone !== "error") setTimeout(() => dismiss(id), AUTO_DISMISS_MS);
    },
    [dismiss],
  );

  const api = useMemo(() => ({ show }), [show]);

  const renderList = (filter: (toast: Toast) => boolean) =>
    toasts.filter(filter).map((toast) => (
      <div
        key={toast.id}
        className="pointer-events-auto flex w-full items-start gap-3 rounded-lg border border-border bg-surface p-4 shadow-overlay"
      >
        <span className={cx("mt-0.5 shrink-0", TONES[toast.tone].classes)}>
          {TONES[toast.tone].icon}
        </span>
        <div className="flex flex-1 flex-col gap-0.5">
          <p className="text-[0.9375rem] font-semibold text-text">{toast.title}</p>
          {toast.description ? (
            <p className="text-sm text-text-muted">{toast.description}</p>
          ) : null}
        </div>
        <IconButton
          label={MESSAGES.ds.close}
          icon={<IconClose size={18} />}
          size="sm"
          onClick={() => dismiss(toast.id)}
          className="-mt-1.5 -mr-1.5"
        />
      </div>
    ));

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-(--z-toast) flex flex-col items-center gap-2 p-4 sm:items-end">
        <div role="status" aria-live="polite" className="flex w-full max-w-sm flex-col gap-2">
          {renderList((toast) => toast.tone !== "error")}
        </div>
        <div role="alert" aria-live="assertive" className="flex w-full max-w-sm flex-col gap-2">
          {renderList((toast) => toast.tone === "error")}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast precisa estar dentro de <ToastProvider>.");
  return api;
}
