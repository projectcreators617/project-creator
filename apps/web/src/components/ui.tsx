/**
 * Peças das telas de autenticação e de conta, montadas sobre o design system
 * (components/ds). Mantêm a mesma API das telas da Fase 1A: ids, rótulos e papéis
 * de acessibilidade não mudaram, só a aparência.
 */
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Button as DsButton } from "./ds/button";
import { Card } from "./ds/display";
import { Checkbox as DsCheckbox, FormField, Input } from "./ds/form";

export { Alert } from "./ds/display";

interface FieldProps extends ComponentProps<"input"> {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
}

/** Campo de texto com rótulo, ajuda e erro ligados por id. */
export function Field({ id, label, error, hint, required, ...input }: FieldProps) {
  return (
    <FormField id={id} label={label} hint={hint} error={error} required={required ?? false}>
      {(control) => <Input {...input} {...control} />}
    </FormField>
  );
}

interface CheckboxProps extends Omit<ComponentProps<"input">, "type"> {
  id: string;
  label: ReactNode;
  error?: string | undefined;
}

export function Checkbox(props: CheckboxProps) {
  return <DsCheckbox {...props} />;
}

type ButtonProps = ComponentProps<"button"> & { variant?: "primary" | "secondary" | "danger" };

export function Button({ variant = "primary", ...props }: ButtonProps) {
  return <DsButton variant={variant} {...props} />;
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="font-medium text-brand underline underline-offset-2 hover:text-brand-hover"
    >
      {children}
    </Link>
  );
}

/** Moldura das telas de autenticação: título único (h1) num card centralizado. */
export function AuthPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 sm:py-4">
      <Card padding="lg" className="flex flex-col gap-6 sm:p-8">
        <h1 className="font-display text-title-md font-bold text-text">{title}</h1>
        {children}
      </Card>
    </div>
  );
}
