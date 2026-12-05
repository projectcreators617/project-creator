import { BRAND } from "@pc/contracts";
import { MESSAGES } from "@/messages/pt-BR";

export default function HomePage() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-3xl font-semibold">{BRAND.name}</h1>
      <p className="text-lg text-neutral-800">{MESSAGES.home.title}</p>
      <p className="text-neutral-700">{MESSAGES.home.lead}</p>
      <p className="text-sm text-neutral-600">{MESSAGES.home.adultsOnly}</p>
    </div>
  );
}
