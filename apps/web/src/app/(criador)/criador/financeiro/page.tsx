import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { FinanceView } from "./finance-view";

export const metadata: Metadata = { title: MESSAGES.payouts.title };

export default function CreatorFinancePage() {
  return <FinanceView />;
}
