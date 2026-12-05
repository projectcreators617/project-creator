import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { BecomeCreatorView } from "./become-creator";

export const metadata: Metadata = { title: MESSAGES.becomeCreator.title };

export default function BecomeCreatorPage() {
  return <BecomeCreatorView />;
}
