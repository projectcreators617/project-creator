import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { MyReportsView } from "./reports-view";

export const metadata: Metadata = { title: MESSAGES.engagement.reports.mineTitle };

export default function Page() {
  return <MyReportsView />;
}
