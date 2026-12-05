/**
 * Campos de formulário (PRODUCT_SPEC §5.3). FormField liga rótulo, ajuda e erro ao
 * controle por id, aria-describedby e aria-invalid; o erro é anunciado ao aparecer.
 * Os controles nativos (input, select, checkbox, radio) mantêm teclado e leitores de
 * tela funcionando sem JavaScript extra.
 */
import type { ComponentProps, ReactNode } from "react";
import { cx } from "./cx";
import { IconChevronDown } from "./icons";

export interface ControlProps {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
  required?: boolean;
}

interface FormFieldProps {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  /** Marca o campo como obrigatório (atributo required e indicação visível). */
  required?: boolean;
  /** Indicação visível para campos opcionais quando a maioria é obrigatória. */
  optionalLabel?: string;
  className?: string;
  children: (control: ControlProps) => ReactNode;
}

export function describedBy(id: string, hint: unknown, error: unknown): string | undefined {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

export function FieldHint({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="text-caption text-text-muted">
      {children}
    </p>
  );
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="text-caption font-medium text-error" role="alert">
      {children}
    </p>
  );
}

export function FormField({
  id,
  label,
  hint,
  error,
  required = false,
  optionalLabel,
  className,
  children,
}: FormFieldProps) {
  const control: ControlProps = { id };
  if (error) control["aria-invalid"] = true;
  const description = describedBy(id, hint, error);
  if (description) control["aria-describedby"] = description;
  if (required) control.required = true;

  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-semibold text-text">
        {label}
        {optionalLabel ? (
          <span className="ml-1 font-normal text-text-muted">({optionalLabel})</span>
        ) : null}
      </label>
      {children(control)}
      {hint ? <FieldHint id={`${id}-hint`}>{hint}</FieldHint> : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  );
}

const CONTROL =
  "w-full rounded-md border border-border-strong bg-surface px-3.5 text-base text-text " +
  "placeholder:text-text-subtle transition-colors duration-(--duration-fast) " +
  "hover:border-text-muted " +
  "disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-muted disabled:text-text-subtle " +
  "aria-invalid:border-2 aria-invalid:border-error";

export function Input({ className, type = "text", ...props }: ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cx(CONTROL, "min-h-11 read-only:bg-surface-muted", className)}
      {...props}
    />
  );
}

export function Textarea({ className, rows = 4, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      rows={rows}
      className={cx(CONTROL, "py-2.5 leading-6 read-only:bg-surface-muted", className)}
      {...props}
    />
  );
}

/** Select nativo: no celular abre o seletor do sistema, que já é acessível. */
export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <div className="relative">
      <select
        className={cx(CONTROL, "min-h-11 cursor-pointer appearance-none pr-10", className)}
        {...props}
      >
        {children}
      </select>
      <IconChevronDown
        size={18}
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-text-muted"
      />
    </div>
  );
}

const CHOICE =
  "mt-0.5 size-5 shrink-0 cursor-pointer accent-(--pc-brand) disabled:cursor-not-allowed";

interface ChoiceProps extends Omit<ComponentProps<"input">, "type"> {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
}

export function Checkbox({ id, label, hint, error, className, ...props }: ChoiceProps) {
  return (
    <div className={cx("flex flex-col gap-1", className)}>
      <div className="flex items-start gap-2.5">
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          className={CHOICE}
          {...props}
        />
        <label
          htmlFor={id}
          className={cx("text-[0.9375rem] text-text", props.disabled && "text-text-subtle")}
        >
          {label}
        </label>
      </div>
      {hint ? <FieldHint id={`${id}-hint`}>{hint}</FieldHint> : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  );
}

interface RadioOption {
  value: string;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

interface RadioGroupProps {
  name: string;
  legend: ReactNode;
  options: readonly RadioOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  error?: string | undefined;
  disabled?: boolean;
  className?: string;
}

/** Grupo de opções exclusivas: fieldset + legend, setas do teclado nativas. */
export function RadioGroup({
  name,
  legend,
  options,
  value,
  defaultValue,
  onChange,
  error,
  disabled = false,
  className,
}: RadioGroupProps) {
  const errorId = `${name}-error`;
  return (
    <fieldset
      className={cx("flex flex-col gap-2.5", className)}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
      disabled={disabled}
    >
      <legend className="mb-1 text-sm font-semibold text-text">{legend}</legend>
      {options.map((option) => {
        const id = `${name}-${option.value}`;
        const hintId = option.hint ? `${id}-hint` : undefined;
        return (
          <div key={option.value} className="flex items-start gap-2.5">
            <input
              id={id}
              type="radio"
              name={name}
              value={option.value}
              disabled={option.disabled}
              aria-describedby={hintId}
              className={CHOICE}
              {...(value === undefined
                ? { defaultChecked: defaultValue === option.value }
                : { checked: value === option.value })}
              onChange={(event) => onChange?.(event.target.value)}
            />
            <div className="flex flex-col">
              <label
                htmlFor={id}
                className={cx(
                  "text-[0.9375rem] text-text",
                  (disabled || option.disabled) && "text-text-subtle",
                )}
              >
                {option.label}
              </label>
              {option.hint && hintId ? <FieldHint id={hintId}>{option.hint}</FieldHint> : null}
            </div>
          </div>
        );
      })}
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </fieldset>
  );
}

interface SwitchProps extends Omit<ComponentProps<"input">, "type" | "role"> {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
}

/**
 * Liga/desliga de efeito imediato. Por baixo é um checkbox com role="switch": espaço
 * alterna, e o leitor de tela anuncia "ligado"/"desligado".
 */
export function Switch({ id, label, hint, className, ...props }: SwitchProps) {
  return (
    <div className={cx("flex items-start justify-between gap-4", className)}>
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="text-[0.9375rem] font-medium text-text">
          {label}
        </label>
        {hint ? <FieldHint id={`${id}-hint`}>{hint}</FieldHint> : null}
      </div>
      <span className="relative inline-flex shrink-0">
        <input
          id={id}
          type="checkbox"
          role="switch"
          aria-describedby={hint ? `${id}-hint` : undefined}
          className={cx(
            "peer h-7 w-12 cursor-pointer appearance-none rounded-full border-2 border-border-strong bg-surface-sunken",
            "transition-colors duration-(--duration-base)",
            "checked:border-brand checked:bg-brand",
            "disabled:cursor-not-allowed disabled:opacity-50",
          )}
          {...props}
        />
        <span
          aria-hidden="true"
          className={cx(
            "pointer-events-none absolute top-1 left-1 size-5 rounded-full bg-surface shadow-raised",
            "border border-border-strong transition-transform duration-(--duration-base)",
            "peer-checked:translate-x-5 peer-checked:border-brand",
          )}
        />
      </span>
    </div>
  );
}
