import type { Metadata } from "next";
import { AuthPage } from "@/components/ui";
import { MESSAGES } from "@/messages/pt-BR";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: MESSAGES.register.title };

export default function RegisterPage() {
  return (
    <AuthPage title={MESSAGES.register.title}>
      <RegisterForm />
    </AuthPage>
  );
}
