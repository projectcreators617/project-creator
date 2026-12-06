import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { ReportsQueue } from "./reports-queue";

export const metadata: Metadata = { title: MESSAGES.admin.reports.title };

export default function AdminReportsPage() {
  return <ReportsQueue />;
}
