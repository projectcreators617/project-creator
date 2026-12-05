import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = {
  title: MESSAGES.admin.invites.title,
  robots: { index: false, follow: false },
};

export default function InvitesPage() {
  return <InviteForm />;
}
