import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { FinanceAdmin } from "./finance-admin";

export const metadata: Metadata = { title: MESSAGES.admin.finance.title };

export default function AdminFinancePage() {
  return <FinanceAdmin />;
}
