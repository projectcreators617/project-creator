import type { Metadata } from "next";
import { AuthPage } from "@/components/ui";
import { NO_INDEX } from "@/lib/seo";
import { MESSAGES } from "@/messages/pt-BR";
import { ResetPasswordForm } from "./reset-form";

// Endereço com token: fora dos buscadores.
export const metadata: Metadata = { title: MESSAGES.resetPassword.title, robots: NO_INDEX };

export default function ResetPasswordPage() {
  return (
    <AuthPage title={MESSAGES.resetPassword.title}>
      <ResetPasswordForm />
    </AuthPage>
  );
}
