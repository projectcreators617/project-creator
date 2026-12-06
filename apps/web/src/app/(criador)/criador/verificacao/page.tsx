import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { KycPanel } from "./kyc-panel";

export const metadata: Metadata = { title: MESSAGES.creatorPanel.kyc.title };

export default function CreatorKycPage() {
  return <KycPanel />;
}
