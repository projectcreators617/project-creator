import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { CreatorOverview } from "./overview";

export const metadata: Metadata = { title: MESSAGES.creatorPanel.overview.title };

export default function CreatorOverviewPage() {
  return <CreatorOverview />;
}
