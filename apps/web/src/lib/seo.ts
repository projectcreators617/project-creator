/**
 * Regras de indexação (PRODUCT_SPEC §8). Só produção entra em buscadores: local, teste e
 * staging ficam sempre fora, mesmo nas páginas que seriam indexáveis.
 */
import type { Metadata } from "next";
import { serverConfig } from "@/lib/server-config";

export const NO_INDEX: NonNullable<Metadata["robots"]> = { index: false, follow: false };

export function indexingAllowed(): boolean {
  return serverConfig().APP_ENV === "production";
}

/** Robots de uma página pública: indexável só em produção e se a página permitir. */
export function publicRobots(
  options: { index?: boolean; follow?: boolean } = {},
): NonNullable<Metadata["robots"]> {
  if (!indexingAllowed()) return NO_INDEX;
  return { index: options.index ?? true, follow: options.follow ?? true };
}

export function absoluteUrl(path: string): string {
  return new URL(path, serverConfig().APP_WEB_URL).toString();
}

/** Áreas logadas e páginas com token: fora dos buscadores em qualquer ambiente. */
export const PRIVATE_PATHS = [
  "/conta",
  "/criador",
  "/admin",
  "/convite-criador",
  "/redefinir-senha",
  "/verificar-email",
  "/confirmar-novo-email",
] as const;
