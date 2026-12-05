import type { Metadata } from "next";
import { LegalDraft } from "@/components/legal-draft";
import { MESSAGES } from "@/messages/pt-BR";

export const metadata: Metadata = { title: MESSAGES.nav.terms };

export default function TermsPage() {
  return (
    <LegalDraft title={MESSAGES.nav.terms}>
      <p>
        Este é um texto provisório. Os Termos de Uso definitivos serão escritos e revisados pelo
        jurídico antes do lançamento, e você será avisado para aceitá-los.
      </p>
      <h2 className="font-display text-title-sm font-bold text-text">O que já vale nesta versão</h2>
      <ul className="list-disc pl-6">
        <li>A plataforma é exclusiva para maiores de 18 anos.</li>
        <li>Cada conta é pessoal; você é responsável por manter sua senha em segredo.</li>
        <li>
          A plataforma está em construção e funciona em ambiente de teste: nenhum pagamento é real.
        </li>
        <li>
          Qualquer conteúdo que envolva menores de idade é proibido: é bloqueado na hora, a conta é
          suspensa e as evidências são preservadas para as autoridades competentes.
        </li>
      </ul>
    </LegalDraft>
  );
}
