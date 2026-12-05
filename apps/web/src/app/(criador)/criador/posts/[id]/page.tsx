import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { EditorPage } from "../editor-page";

export const metadata: Metadata = { title: MESSAGES.posts.editor.editTitle };

export default async function EditPostPage({ params }: { params: Promise<{ id: string }> }) {
  return <EditorPage postId={(await params).id} />;
}
