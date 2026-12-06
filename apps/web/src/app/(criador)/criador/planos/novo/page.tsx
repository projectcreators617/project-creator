import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { PlanEditorPage } from "../plan-editor";

export const metadata: Metadata = { title: MESSAGES.plans.editor.newTitle };

export default function NewPlanPage() {
  return <PlanEditorPage planId={null} />;
}
