"use client";

import { useEffect, useRef, useState } from "react";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { ApiError, errorMessage } from "@/lib/api";

/**
 * Coloca os erros por campo da API nos campos do formulário. Devolve a mensagem geral
 * (para o alerta do formulário) quando o erro não é de um campo conhecido.
 */
export function applyApiError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): string | null {
  if (error instanceof ApiError) {
    let matched = false;
    for (const field of fields) {
      const message = error.fieldErrors[field];
      if (message) {
        setError(field, { type: "server", message }, { shouldFocus: !matched });
        matched = true;
      }
    }
    if (matched) return null;
  }
  return errorMessage(error);
}

/**
 * Token dos links enviados por e-mail. Vem no fragmento (#token=...), que nunca chega a
 * servidores nem ao cabeçalho Referer; é lido uma vez e apagado da barra de endereço.
 * undefined = ainda lendo; null = ausente.
 */
export function useTokenFromHash(): string | null | undefined {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  // Guarda o que foi lido: o efeito pode rodar de novo (React em modo estrito) e, aí, o
  // fragmento já foi apagado.
  const captured = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (captured.current === undefined) {
      const value = new URLSearchParams(window.location.hash.slice(1)).get("token");
      captured.current = value && value.length >= 20 ? value : null;
      if (window.location.hash) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    }
    setToken(captured.current);
  }, []);
  return token;
}
