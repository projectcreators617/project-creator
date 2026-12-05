/**
 * Conteúdo de exemplo do catálogo do design system. Só existe para mostrar os
 * componentes: não vem do banco, e a página avisa no topo que tudo aqui é exemplo.
 */
export const EXAMPLE = {
  creator: "Criadora Exemplo",
  plans: [
    { id: "apoio", name: "Apoio", cents: 1500, description: "Posts exclusivos toda semana." },
    {
      id: "bastidores",
      name: "Bastidores",
      cents: 3500,
      description: "Tudo do Apoio, mais processo e arquivos.",
    },
  ],
  subscribers: [
    { id: "1", name: "Assinante Exemplo A", plan: "Apoio", since: "2026-03-14", status: "Ativa" },
    {
      id: "2",
      name: "Assinante Exemplo B",
      plan: "Bastidores",
      since: "2026-05-02",
      status: "Ativa",
    },
    {
      id: "3",
      name: "Assinante Exemplo C",
      plan: "Apoio",
      since: "2026-07-21",
      status: "Cancelada",
    },
    {
      id: "4",
      name: "Assinante Exemplo D",
      plan: "Bastidores",
      since: "2026-09-09",
      status: "Ativa",
    },
    {
      id: "5",
      name: "Assinante Exemplo E",
      plan: "Apoio",
      since: "2026-11-30",
      status: "Atrasada",
    },
  ],
  growth: [
    { label: "jul", value: 42 },
    { label: "ago", value: 58 },
    { label: "set", value: 71 },
    { label: "out", value: 69 },
    { label: "nov", value: 93 },
    { label: "dez", value: 120 },
  ],
} as const;
