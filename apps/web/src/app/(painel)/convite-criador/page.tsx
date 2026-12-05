import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { AcceptInviteView } from "./accept-invite";

export const metadata: Metadata = { title: MESSAGES.creatorInvite.title };

export default function CreatorInvitePage() {
  return <AcceptInviteView />;
}
