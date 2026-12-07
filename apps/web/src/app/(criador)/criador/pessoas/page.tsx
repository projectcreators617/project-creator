import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { ParticipantsManager } from "./participants-manager";

export const metadata: Metadata = { title: MESSAGES.creatorPanel.participants.title };

export default function CreatorParticipantsPage() {
  return <ParticipantsManager />;
}
