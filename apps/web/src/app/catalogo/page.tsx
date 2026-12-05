import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { serverConfig } from "@/lib/server-config";
import { MESSAGES } from "@/messages/pt-BR";
import { Catalog } from "./catalog";

export const metadata: Metadata = { title: MESSAGES.catalog.title };

/**
 * Catálogo do design system (PRODUCT_SPEC §21, Fase 1B). Ferramenta interna: existe em
 * local, test e staging; em produção responde 404.
 */
export default function CatalogPage() {
  if (serverConfig().APP_ENV === "production") notFound();
  return <Catalog />;
}
