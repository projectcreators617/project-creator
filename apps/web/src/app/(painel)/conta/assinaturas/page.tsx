import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { SubscriptionsView } from "./subscriptions-view";

export const metadata: Metadata = { title: MESSAGES.subscription.list.title };

export default function Page() {
  return <SubscriptionsView />;
}
