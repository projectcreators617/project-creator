"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

interface LoaderState<T> {
  /** Último resultado recebido (mantido enquanto recarrega). */
  data: T | undefined;
  /** A carga mais recente falhou. */
  failed: boolean;
  /** Há uma carga em andamento para a busca atual. */
  loading: boolean;
  reload: () => void;
}

/**
 * Carrega dados da API ao montar e sempre que `fetcher` mudar (use useCallback) ou
 * `reload()` for chamado. Respostas de buscas antigas são descartadas.
 */
export function useLoader<T>(fetcher: () => Promise<T>): LoaderState<T> {
  const [version, setVersion] = useState(0);
  // Identidade de cada busca: muda com o fetcher ou com reload().
  const request = useMemo(() => ({ fetcher, version }), [fetcher, version]);
  const [result, setResult] = useState<{
    request: object | null;
    data: T | undefined;
    failed: boolean;
  }>({ request: null, data: undefined, failed: false });

  useEffect(() => {
    let active = true;
    request.fetcher().then(
      (data) => {
        if (active) setResult({ request, data, failed: false });
      },
      () => {
        if (active) setResult((previous) => ({ ...previous, request, failed: true }));
      },
    );
    return () => {
      active = false;
    };
  }, [request]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return {
    data: result.data,
    failed: result.request === request && result.failed,
    loading: result.request !== request,
    reload,
  };
}
