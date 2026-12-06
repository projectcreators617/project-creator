import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { PlansList } from "./plans-list";

export const metadata: Metadata = { title: MESSAGES.plans.title };

export default function CreatorPlansPage() {
  return <PlansList />;
}
