import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { CheckoutView } from "./checkout-view";

export const metadata: Metadata = { title: MESSAGES.checkout.title };

export default async function CheckoutPage({ params }: { params: Promise<{ planId: string }> }) {
  return <CheckoutView planId={(await params).planId} />;
}
