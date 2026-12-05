import type { Metadata } from "next";
import { TokenAction } from "@/components/token-action";
import { AuthPage, TextLink } from "@/components/ui";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.confirmEmail;

export const metadata: Metadata = { title: t.title };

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
