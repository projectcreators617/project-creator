import type { Metadata } from "next";
import { MESSAGES } from "@/messages/pt-BR";
import { PostsList } from "./posts-list";

export const metadata: Metadata = { title: MESSAGES.posts.title };

export default function CreatorPostsPage() {
  return <PostsList />;
}
