"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { SessionResponse } from "@pc/contracts";
import { api, ApiError, setCsrfToken } from "@/lib/api";

export type CurrentUser = SessionResponse["user"];

type AuthState =
  | { status: "loading"; user: null; csrfToken: null }
  | { status: "anonymous"; user: null; csrfToken: null }
  | { status: "authenticated"; user: CurrentUser; csrfToken: string };

interface AuthContextValue {
  state: AuthState;
  /** Guarda a sessão devolvida pela API (login, 2FA). */
  setSession: (session: SessionResponse) => void;
  /** Recarrega a sessão no servidor (ex.: após ativar 2FA). */
  refresh: () => Promise<void>;
  /** Esquece a sessão localmente (o cookie já foi apagado pela API). */
  clear: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const LOADING: AuthState = { status: "loading", user: null, csrfToken: null };
const ANONYMOUS: AuthState = { status: "anonymous", user: null, csrfToken: null };

/** Tentativas da leitura da sessão quando a falha é passageira (429, 5xx, rede). */
const SESSION_ATTEMPTS = 3;
const MAX_RETRY_WAIT_MS = 5_000;

/**
 * Lê a sessão na API. Só 401 quer dizer "sem sessão"; limite (429), erro do servidor ou da rede
 * são passageiros e não podem mandar quem está logado para o login: tenta de novo algumas vezes.
 */
export async function fetchSession(
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<SessionResponse> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await api<SessionResponse>("/auth/session");
    } catch (error) {
      const definitive = error instanceof ApiError && error.status < 500 && error.status !== 429;
      if (definitive || attempt >= SESSION_ATTEMPTS) throw error;
      const hinted = error instanceof ApiError ? error.retryAfterSeconds : null;
      await wait(Math.min(hinted !== null ? hinted * 1_000 : attempt * 1_000, MAX_RETRY_WAIT_MS));
    }
  }
}

/**
 * Estado da sessão no navegador. A fonte da verdade é sempre a API: este contexto só
 * guarda o que GET /auth/session devolveu, para mostrar a tela certa e enviar o CSRF.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(LOADING);

  const setSession = useCallback((session: SessionResponse) => {
    setCsrfToken(session.csrfToken);
    setState({ status: "authenticated", user: session.user, csrfToken: session.csrfToken });
  }, []);

  const clear = useCallback(() => {
    setCsrfToken(null);
    setState(ANONYMOUS);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setSession(await fetchSession());
    } catch {
      // 401 (sem sessão) ou falha que persistiu: não dá para afirmar que há sessão.
      clear();
    }
  }, [setSession, clear]);

  useEffect(() => {
    let active = true;
    fetchSession().then(
      (session) => {
        if (active) setSession(session);
      },
      () => {
        if (active) clear();
      },
    );
    return () => {
      active = false;
    };
  }, [setSession, clear]);

  const value = useMemo(
    () => ({ state, setSession, refresh, clear }),
    [state, setSession, refresh, clear],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth precisa estar dentro de <AuthProvider>.");
  return context;
}
