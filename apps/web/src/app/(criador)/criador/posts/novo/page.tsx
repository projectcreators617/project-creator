import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { EditorPage } from "../editor-page";

export const metadata: Metadata = { title: MESSAGES.posts.editor.newTitle };

export default function NewPostPage() {
  return <EditorPage postId={null} />;
}
