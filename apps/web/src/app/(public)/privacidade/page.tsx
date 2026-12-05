import type { Metadata } from "next";
import { LegalDraft } from "@/components/legal-draft";
import { MESSAGES } from "@/messages/pt-BR";

export const metadata: Metadata = { title: MESSAGES.nav.privacy };

export default function PrivacyPage() {
  return (
    <LegalDraft title={MESSAGES.nav.privacy}>
      <p>
        Este é um texto provisório. A Política de Privacidade definitiva, conforme a LGPD, será
        escrita e revisada pelo jurídico antes do lançamento.
      </p>
      <h2 className="font-display text-title-sm font-bold text-text">O que guardamos hoje</h2>
      <ul className="list-disc pl-6">
        <li>Nome e e-mail, para identificar a conta e enviar avisos.</li>
        <li>Data de nascimento, para confirmar que você tem 18 anos ou mais.</li>
        <li>Sua senha apenas em formato irreversível (nunca a senha em si).</li>
        <li>
          Endereço IP e navegador de cada acesso, para mostrar seus dispositivos conectados,
          bloquear tentativas de invasão e avisar sobre acessos novos.
        </li>
        <li>Registro de ações de segurança da conta (por exemplo, troca de senha).</li>
        <li>A data e a versão destes documentos quando você os aceitou.</li>
      </ul>
      <p>Não guardamos dados de cartão e não vendemos dados pessoais.</p>
    </LegalDraft>
  );
}
