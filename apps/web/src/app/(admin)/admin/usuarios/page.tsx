import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { UsersAdmin } from "./users-admin";

export const metadata: Metadata = { title: MESSAGES.admin.users.title };

export default function AdminUsersPage() {
  return <UsersAdmin />;
}
