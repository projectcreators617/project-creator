import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { AuditAdmin } from "./audit-admin";

export const metadata: Metadata = { title: MESSAGES.admin.audit.title };

export default function Page() {
  return <AuditAdmin />;
}
