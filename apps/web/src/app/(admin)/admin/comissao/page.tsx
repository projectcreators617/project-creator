import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { CommissionAdmin } from "./commission-admin";

export const metadata: Metadata = { title: MESSAGES.admin.commission.title };

export default function AdminCommissionPage() {
  return <CommissionAdmin />;
}
