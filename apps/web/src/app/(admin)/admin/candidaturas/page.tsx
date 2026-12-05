import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { ApplicationsQueue } from "./applications-queue";

export const metadata: Metadata = {
  title: MESSAGES.admin.applications.title,
  robots: { index: false, follow: false },
};

export default function ApplicationsPage() {
  return <ApplicationsQueue />;
}
