import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { PlanEditorPage } from "../plan-editor";

export const metadata: Metadata = { title: MESSAGES.plans.editor.editTitle };

export default async function EditPlanPage({ params }: { params: Promise<{ id: string }> }) {
  return <PlanEditorPage planId={(await params).id} />;
}
