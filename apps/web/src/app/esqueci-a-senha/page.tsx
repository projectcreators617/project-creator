import type { Metadata } from "next";
import { EmailRequestForm } from "@/components/email-form";
import { AuthPage, TextLink } from "@/components/ui";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.forgotPassword;

export const metadata: Metadata = { title: t.title };

export default function ForgotPasswordPage() {
  return (
    <AuthPage title={t.title}>
      <p>{t.lead}</p>
      <EmailRequestForm path="/auth/password/forgot" label={t.email} submitLabel={t.submit} />
      <TextLink href="/entrar">{MESSAGES.common.backToLogin}</TextLink>
    </AuthPage>
  );
}
