import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { AdminOverview } from "./admin-overview";

export const metadata: Metadata = { title: MESSAGES.admin.overview.title };

export default function AdminHome() {
  return <AdminOverview />;
}
