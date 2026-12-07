import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { PrivacyView } from "./privacy-view";

export const metadata: Metadata = { title: MESSAGES.privacy.title };

export default function Page() {
  return <PrivacyView />;
}
