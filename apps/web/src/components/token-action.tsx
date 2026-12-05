"use client";

import { useState, type ReactNode } from "react";
import { Alert, Button } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useTokenFromHash } from "@/lib/forms";
import { MESSAGES } from "@/messages/pt-BR";

/**
 * Confirmação por link de e-mail com um clique explícito: abrir o link não basta.
 * Assim, robôs que abrem links (antivírus de e-mail) não confirmam nada por conta própria.
 */
export function TokenAction(props: {
  path: "/auth/verify-email" | "/auth/email/confirm";
  lead: string;
  submitLabel: string;
  missingToken: string;
  /** Mostrado quando o link falha ou está incompleto (ex.: pedir um novo). */
  onFailure?: ReactNode;
  /** Mostrado depois do sucesso (ex.: próximo passo). */
  onSuccess?: ReactNode;
}) {
  const token = useTokenFromHash();
  const { refresh } = useAuth();
  const [result, setResult] = useState<{ kind: "success" | "error"; message: string } | null>(null);
  const [pending, setPending] = useState(false);

  if (token === undefined) return <p>{MESSAGES.common.loading}</p>;
  if (token === null) {
    return (
      <div className="flex flex-col gap-4">
        <Alert kind="error">{props.missingToken}</Alert>
        {props.onFailure}
      </div>
    );
  }
  if (result) {
    return (
      <div className="flex flex-col gap-4">
        <Alert kind={result.kind}>{result.message}</Alert>
        {result.kind === "success" ? props.onSuccess : props.onFailure}
      </div>
    );
  }

  async function confirm() {
    setPending(true);
    try {
      const response = await api<{ message: string }>(props.path, { body: { token } });
      setResult({ kind: "success", message: response.message });
      // Se houver sessão aberta neste navegador, mostra o e-mail atualizado.
      void refresh();
    } catch (error) {
      setResult({ kind: "error", message: errorMessage(error) });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p>{props.lead}</p>
      <Button onClick={() => void confirm()} disabled={pending}>
        {props.submitLabel}
      </Button>
    </div>
  );
}
