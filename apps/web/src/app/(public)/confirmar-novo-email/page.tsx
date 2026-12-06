import type { Metadata } from "next";
import { TokenAction } from "@/components/token-action";
import { AuthPage, TextLink } from "@/components/ui";
import { NO_INDEX } from "@/lib/seo";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.confirmEmail;

// Endereço com token: fora dos buscadores.
export const metadata: Metadata = { title: t.title, robots: NO_INDEX };

export default function ConfirmNewEmailPage() {
  return (
    <AuthPage title={t.title}>
      <TokenAction
        path="/auth/email/confirm"
        lead={t.lead}
        submitLabel={t.submit}
        missingToken={t.missingToken}
        onSuccess={<TextLink href="/conta">{MESSAGES.nav.account}</TextLink>}
        onFailure={<TextLink href="/conta">{MESSAGES.nav.account}</TextLink>}
      />
    </AuthPage>
  );
}
