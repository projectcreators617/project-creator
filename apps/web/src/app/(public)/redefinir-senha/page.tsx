import type { Metadata } from "next";
import { AuthPage } from "@/components/ui";
import { MESSAGES } from "@/messages/pt-BR";
import { ResetPasswordForm } from "./reset-form";

export const metadata: Metadata = { title: MESSAGES.resetPassword.title };

export default function ResetPasswordPage() {
  return (
    <AuthPage title={MESSAGES.resetPassword.title}>
      <ResetPasswordForm />
    </AuthPage>
  );
}
