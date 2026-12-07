import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { RemovedPosts } from "./removed-posts";

export const metadata: Metadata = { title: MESSAGES.creatorPanel.moderation.title };

export default function CreatorModerationPage() {
  return <RemovedPosts />;
}
