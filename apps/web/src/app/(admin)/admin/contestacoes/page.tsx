import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { AppealsQueue } from "./appeals-queue";

export const metadata: Metadata = { title: MESSAGES.admin.appeals.title };

export default function AdminAppealsPage() {
  return <AppealsQueue />;
}
