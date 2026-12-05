/**
 * Destino depois do login (`/entrar?next=/caminho`). Só aceita caminhos deste site:
 * "//outro.site", "https://..." ou "/\outro" levariam a outro domínio (redirecionamento
 * aberto, usado em golpes de phishing).
 */
export function safeNextPath(value: string | null | undefined, fallback = "/conta"): string {
  if (!value || value.length > 300) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // Caracteres de controle e barra invertida: navegadores tratam "\" como "/".
  for (const char of value) {
    if (char === "\\" || char.charCodeAt(0) < 0x20) return fallback;
  }
  return value;
}

/** Endereço do login que volta para `path` depois de entrar. */
export function loginUrl(path: string): string {
  return `/entrar?next=${encodeURIComponent(path)}`;
}
