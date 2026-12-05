import type { Metadata } from "next";
import { AuthPage } from "@/components/ui";
import { MESSAGES } from "@/messages/pt-BR";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: MESSAGES.login.title };

export default function LoginPage() {
  return (
    <AuthPage title={MESSAGES.login.title}>
      <LoginForm />
    </AuthPage>
  );
}
