import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { StaffAdmin } from "./staff-admin";

export const metadata: Metadata = { title: MESSAGES.admin.staff.title };

export default function AdminStaffPage() {
  return <StaffAdmin />;
}
