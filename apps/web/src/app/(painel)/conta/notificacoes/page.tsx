import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { NotificationsView } from "./notifications-view";

export const metadata: Metadata = { title: MESSAGES.engagement.notifications.title };

export default function Page() {
  return <NotificationsView />;
}
