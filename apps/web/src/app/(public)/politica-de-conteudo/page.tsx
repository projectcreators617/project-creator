import type { Metadata } from "next";
import { LegalDraft } from "@/components/legal-draft";
import { MESSAGES } from "@/messages/pt-BR";

export const metadata: Metadata = { title: MESSAGES.nav.contentPolicy };

/** Política de Conteúdo (§15.3): aceita pelo criador antes da primeira publicação. */
export default function ContentPolicyPage() {
  return (
    <LegalDraft title={MESSAGES.nav.contentPolicy}>
      <p>
        Este é um texto provisório. A Política de Conteúdo definitiva será escrita e revisada pelo
        jurídico antes do lançamento, e os criadores serão avisados para aceitá-la de novo.
      </p>
      <h2 className="font-display text-title-sm font-bold text-text">O que já vale nesta versão</h2>
      <ul className="list-disc pl-6">
        <li>
          É proibido qualquer conteúdo que envolva menores de idade. Ele é bloqueado na hora, a
          conta é suspensa e as evidências são preservadas para as autoridades competentes.
        </li>
        <li>
          Toda pessoa identificável no conteúdo precisa ser maior de 18 anos e ter autorizado o uso
          da própria imagem.
        </li>
        <li>Conteúdo adulto explícito não é permitido nesta fase da plataforma.</li>
        <li>
          Não publique violência, ameaças, discurso de ódio, golpes, nem conteúdo que viole direitos
          autorais de outras pessoas.
        </li>
        <li>
          Não publique dados pessoais seus ou de terceiros, como CPF, telefone, endereço ou chave
          Pix.
        </li>
        <li>
          Marque como sensível o conteúdo que pode incomodar parte do público. Ele aparece com um
          aviso antes de ser exibido.
        </li>
        <li>
          Conteúdo que descumprir esta política pode ser removido pela moderação, com aviso e
          motivo.
        </li>
      </ul>
    </LegalDraft>
  );
}
