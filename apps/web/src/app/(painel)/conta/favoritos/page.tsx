import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { FavoritesView } from "./favorites-view";

export const metadata: Metadata = { title: MESSAGES.engagement.favorites.title };

export default function Page() {
  return <FavoritesView />;
}
