import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { ProfileEditor } from "./profile-editor";

export const metadata: Metadata = { title: MESSAGES.creatorPanel.profile.title };

export default function CreatorProfilePage() {
  return <ProfileEditor />;
}
