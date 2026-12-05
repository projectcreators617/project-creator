import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { AccountView } from "./account-view";

export const metadata: Metadata = { title: MESSAGES.account.title };

export default function AccountPage() {
  return <AccountView />;
}
