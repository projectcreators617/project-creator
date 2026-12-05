/**
 * Texto de post (§7.1, §13): o criador escreve com marcação simples e o servidor gera o
 * HTML. Tudo é escapado primeiro; depois o resultado passa pelo sanitize-html com lista de
 * permissão, como segunda barreira. O navegador só exibe este HTML.
 *
 * Marcação aceita:
 * - linha em branco separa parágrafos; quebra de linha simples vira <br>;
 * - bloco em que todas as linhas começam com "- " vira lista;
 * - **negrito** e _itálico_ (na mesma linha);
 * - endereços https:// viram links (abrem em outra aba, sem repassar a origem).
 */
import sanitizeHtml from "sanitize-html";

const LINK_REL = "nofollow ugc noopener noreferrer";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Formatação dentro de uma linha já escapada. */
function inline(escaped: string): string {
  return (
    escaped
      // Links primeiro: o endereço não pode ganhar <strong>/<em> no meio.
      .replace(
        // O texto já está escapado: o endereço termina antes de aspas (&quot; / &#39;).
        /https:\/\/(?:(?!&quot;|&#39;)[^\s<])*(?:(?!&quot;|&#39;)[^\s<.,;:!?)])/g,
        (url) => `<a href="${url}" rel="${LINK_REL}" target="_blank">${url}</a>`,
      )
      .replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[\s(])_([^_\n]+?)_(?=$|[\s).,;:!?])/g, "$1<em>$2</em>")
  );
}

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ["p", "br", "strong", "em", "ul", "li", "a"],
  allowedAttributes: { a: ["href", "rel", "target"] },
  allowedSchemes: ["https"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  transformTags: {
    // Qualquer link que sobreviver sai sempre com rel e target fixos.
    a: (tagName, attribs) => ({
      tagName,
      attribs: { href: attribs["href"] ?? "", rel: LINK_REL, target: "_blank" },
    }),
  },
};

export function renderPostBody(source: string): string {
  const blocks = source
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const html = blocks
    .map((block) => {
      const lines = block.split("\n").map((line) => line.trim());
      if (lines.every((line) => line.startsWith("- "))) {
        const items = lines.map((line) => `<li>${inline(escapeHtml(line.slice(2).trim()))}</li>`);
        return `<ul>${items.join("")}</ul>`;
      }
      return `<p>${lines.map((line) => inline(escapeHtml(line))).join("<br>")}</p>`;
    })
    .join("");
  return sanitizeHtml(html, SANITIZE_OPTIONS);
}
