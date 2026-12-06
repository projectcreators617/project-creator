import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { SubscriptionView } from "./subscription-view";

export const metadata: Metadata = { title: MESSAGES.subscription.title };

export default async function SubscriptionPage({ params }: { params: Promise<{ id: string }> }) {
  return <SubscriptionView id={(await params).id} />;
}
