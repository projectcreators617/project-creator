import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { FailedJobsAdmin } from "./failed-jobs-admin";

export const metadata: Metadata = { title: MESSAGES.admin.jobs.title };

export default function Page() {
  return <FailedJobsAdmin />;
}
