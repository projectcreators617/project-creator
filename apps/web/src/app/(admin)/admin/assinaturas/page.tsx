import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { SubscriptionsAdmin } from "./subscriptions-admin";

export const metadata: Metadata = { title: MESSAGES.admin.subscriptions.title };

export default function Page() {
  return <SubscriptionsAdmin />;
}
