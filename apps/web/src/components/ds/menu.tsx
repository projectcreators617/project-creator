"use client";

/**
 * DropdownMenu, Tooltip e Tabs seguindo os padrões do ARIA Authoring Practices:
 * setas movem o foco, Home/End vão às pontas, Esc fecha e devolve o foco.
 */
import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
  type ReactElement,
  type ReactNode,
} from "react";
import { cx } from "./cx";

/* DropdownMenu ---------------------------------------------------------- */

export type MenuItem =
  | { kind: "action"; label: string; onSelect: () => void; danger?: boolean; disabled?: boolean }
  | { kind: "link"; label: string; href: string };

function focusItem(container: HTMLElement | null, index: number) {
  const items = container?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled])');
  if (!items || items.length === 0) return;
  const target = items[(index + items.length) % items.length];
  target?.focus();
}

function currentIndex(container: HTMLElement | null): number {
  const items = Array.from(
    container?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled])') ?? [],
  );
  return items.findIndex((item) => item === document.activeElement);
}

/**
 * Menu de ações. O gatilho é renderizado por quem usa (recebe as props de ARIA), para
 * poder ser um botão de texto ou de ícone.
 */
export function DropdownMenu({
  items,
  align = "end",
  trigger,
}: {
  items: readonly MenuItem[];
  align?: "start" | "end";
  trigger: (props: {
    id: string;
    "aria-haspopup": "menu";
    "aria-expanded": boolean;
    "aria-controls": string;
    onClick: () => void;
    onKeyDown: (event: KeyboardEvent) => void;
    ref: Ref<HTMLButtonElement>;
  }) => ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const [focusOnOpen, setFocusOnOpen] = useState<"first" | "last">("first");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerId = useId();
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    focusItem(menuRef.current, focusOnOpen === "first" ? 0 : -1);
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, focusOnOpen]);

  const close = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  const onMenuKeyDown = (event: KeyboardEvent) => {
    const index = currentIndex(menuRef.current);
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusItem(menuRef.current, index + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusItem(menuRef.current, index - 1);
        break;
      case "Home":
        event.preventDefault();
        focusItem(menuRef.current, 0);
        break;
      case "End":
        event.preventDefault();
        focusItem(menuRef.current, -1);
        break;
      case "Escape":
        event.preventDefault();
        close(true);
        break;
      case "Tab":
        close(false);
        break;
    }
  };

  const itemClasses = (danger = false) =>
    cx(
      "flex min-h-11 w-full items-center rounded-sm px-3 text-left text-[0.9375rem] outline-offset-[-2px]",
      "hover:bg-surface-muted focus-visible:bg-surface-muted",
      "aria-disabled:cursor-not-allowed aria-disabled:text-text-subtle aria-disabled:hover:bg-transparent",
      danger ? "text-error" : "text-text",
    );

  return (
    <div ref={rootRef} className="relative inline-block">
      {trigger({
        id: triggerId,
        "aria-haspopup": "menu",
        "aria-expanded": open,
        "aria-controls": menuId,
        ref: triggerRef,
        onClick: () => {
          setFocusOnOpen("first");
          setOpen((value) => !value);
        },
        onKeyDown: (event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setFocusOnOpen(event.key === "ArrowDown" ? "first" : "last");
            setOpen(true);
          }
        },
      })}
      <div
        ref={menuRef}
        id={menuId}
        role="menu"
        aria-labelledby={triggerId}
        hidden={!open}
        onKeyDown={onMenuKeyDown}
        className={cx(
          "absolute top-full z-(--z-dropdown) mt-1 min-w-48 rounded-md border border-border bg-surface p-1 shadow-overlay",
          align === "end" ? "right-0" : "left-0",
        )}
      >
        {items.map((item) =>
          item.kind === "link" ? (
            <Link
              key={item.label}
              href={item.href}
              role="menuitem"
              tabIndex={-1}
              className={itemClasses()}
              onClick={() => close(false)}
            >
              {item.label}
            </Link>
          ) : (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={item.disabled || undefined}
              className={itemClasses(item.danger)}
              onClick={() => {
                if (item.disabled) return;
                close(true);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

/* Tooltip --------------------------------------------------------------- */

/**
 * Dica curta para um controle. Aparece no hover e no foco, some com Esc (WCAG 1.4.13)
 * e é ligada ao controle por aria-describedby. Nunca guarde informação essencial aqui.
 */
export function Tooltip({
  content,
  children,
  side = "top",
}: {
  content: string;
  children: (props: { "aria-describedby": string }) => ReactElement;
  side?: "top" | "bottom";
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setVisible(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [visible]);

  return (
    <span
      className="relative inline-flex"
      onPointerEnter={() => setVisible(true)}
      onPointerLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {children({ "aria-describedby": id })}
      <span
        id={id}
        role="tooltip"
        className={cx(
          "absolute left-1/2 z-(--z-tooltip) w-max max-w-60 -translate-x-1/2 rounded-sm bg-text px-2.5 py-1.5 text-caption text-surface",
          side === "top" ? "bottom-full mb-2" : "top-full mt-2",
          // Continua no DOM (para aria-describedby) e só fica invisível.
          visible ? "visible opacity-100" : "invisible opacity-0",
        )}
      >
        {content}
      </span>
    </span>
  );
}

/* Tabs ------------------------------------------------------------------ */

export interface TabItem {
  id: string;
  label: string;
  content: ReactNode;
}

/** Abas com ativação automática: setas trocam de aba, Tab entra no painel. */
export function Tabs({
  label,
  tabs,
  defaultTab,
}: {
  /** Nome do conjunto de abas, para leitores de tela. */
  label: string;
  tabs: readonly TabItem[];
  defaultTab?: string;
}) {
  const [active, setActive] = useState(defaultTab ?? tabs[0]?.id ?? "");
  const listRef = useRef<HTMLDivElement>(null);
  const baseId = useId();

  const select = (index: number) => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    if (!tab) return;
    setActive(tab.id);
    listRef.current
      ?.querySelector<HTMLElement>(`#${CSS.escape(`${baseId}-tab-${tab.id}`)}`)
      ?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const index = tabs.findIndex((tab) => tab.id === active);
    const keys: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: tabs.length - 1,
    };
    const next = keys[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(next);
  };

  return (
    <div className="flex flex-col gap-4">
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--pc-border)]"
      >
        {tabs.map((tab) => {
          const selected = tab.id === active;
          return (
            <button
              key={tab.id}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(tab.id)}
              className={cx(
                "min-h-11 border-b-2 px-4 text-[0.9375rem] font-medium whitespace-nowrap",
                selected
                  ? "border-brand text-text"
                  : "border-transparent text-text-muted hover:border-border-strong hover:text-text",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          id={`${baseId}-panel-${tab.id}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${tab.id}`}
          hidden={tab.id !== active}
          tabIndex={0}
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
