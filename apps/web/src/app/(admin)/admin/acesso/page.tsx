import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { AccessAdmin } from "./access-admin";

export const metadata: Metadata = { title: MESSAGES.admin.access.title };

export default function AdminAccessPage() {
  return <AccessAdmin />;
}
