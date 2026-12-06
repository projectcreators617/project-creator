/**
 * Criadores FICTÍCIOS do seed:demo (Fase 2): perfis ativos, com verificação de identidade
 * do sandbox e posts públicos e exclusivos, para navegar pela busca, categorias e páginas
 * /@handle, com planos de assinatura (Fase 3). Todos marcados: conta isDemo, "(demo)" no nome público e aviso na bio.
 */
export interface DemoPost {
  title: string;
  body: string;
  visibility: "PUBLIC" | "ALL_SUBSCRIBERS";
  previewText?: string;
  /** Dias atrás em que foi publicado. */
  daysAgo: number;
}

export interface DemoPlan {
  name: string;
  description: string;
  benefits: string[];
  /** Preço mensal em centavos, dentro da faixa de finance.parameters. */
  priceCents: number;
}

export interface DemoCreator {
  email: string;
  displayName: string;
  handle: string;
  publicName: string;
  bio: string;
  categorySlugs: string[];
  posts: DemoPost[];
  plans: DemoPlan[];
}

const NOTE = "Perfil fictício de demonstração.";

function posts(topic: string, exclusiveTitle: string, exclusiveTeaser: string): DemoPost[] {
  return [
    {
      title: `Boas-vindas ao meu espaço`,
      body: `Olá! Aqui eu compartilho **${topic}** toda semana.\n\nSiga para acompanhar as novidades.`,
      visibility: "PUBLIC",
      daysAgo: 12,
    },
    {
      title: "Bastidores da semana",
      body: `Um pouco de como foi a semana:\n\n- planejamento\n- produção\n- revisão final\n\n_Obrigado por acompanhar!_`,
      visibility: "PUBLIC",
      daysAgo: 5,
    },
    {
      title: exclusiveTitle,
      body: `${exclusiveTeaser}\n\nConteúdo completo para assinantes, com o passo a passo detalhado.`,
      visibility: "ALL_SUBSCRIBERS",
      previewText: exclusiveTeaser,
      daysAgo: 1,
    },
  ];
}

function plans(topic: string): DemoPlan[] {
  return [
    {
      name: "Apoio",
      description: `Para quem quer apoiar ${topic} e ver os posts exclusivos.`,
      benefits: ["Todos os posts exclusivos", "Bastidores semanais"],
      priceCents: 990,
    },
    {
      name: "Apoio completo",
      description: `Tudo do Apoio, com material extra sobre ${topic}.`,
      benefits: ["Todos os posts exclusivos", "Bastidores semanais", "Material extra mensal"],
      priceCents: 2490,
    },
  ];
}

function creator(
  slug: string,
  name: string,
  bio: string,
  categorySlugs: string[],
  topic: string,
  exclusiveTitle: string,
  exclusiveTeaser: string,
): DemoCreator {
  return {
    email: `${slug.replace(/_/g, "-")}@demo.local`,
    displayName: `${name} (demonstração)`,
    handle: `demo_${slug}`,
    publicName: `${name} (demo)`,
    bio: `${bio} ${NOTE}`,
    categorySlugs,
    posts: posts(topic, exclusiveTitle, exclusiveTeaser),
    plans: plans(topic),
  };
}

export const DEMO_CREATORS: readonly DemoCreator[] = [
  creator(
    "ceramica",
    "Ateliê Barro Vivo",
    "Cerâmica feita à mão: tornos, esmaltes e queimas.",
    ["arte-e-ilustracao", "educacao-e-cursos"],
    "processos de cerâmica",
    "Receita do meu esmalte azul",
    "A fórmula completa e as temperaturas de queima.",
  ),
  creator(
    "violao",
    "Lia Cordas",
    "Aulas de violão popular brasileiro, do zero ao choro.",
    ["musica", "educacao-e-cursos"],
    "aulas de violão",
    "Exercício de independência dos dedos",
    "Rotina de 15 minutos para destravar a mão direita.",
  ),
  creator(
    "cozinha",
    "Cozinha da Vó Rosa",
    "Receitas afetivas do interior, testadas e explicadas.",
    ["culinaria"],
    "receitas caseiras",
    "Pão de queijo da família",
    "As medidas exatas e o truque do polvilho.",
  ),
  creator(
    "treino",
    "Treino em Casa com Duda",
    "Treinos curtos sem equipamento, para qualquer nível.",
    ["fitness-e-bem-estar"],
    "treinos curtos",
    "Plano de 4 semanas",
    "Calendário completo com progressão semanal.",
  ),
  creator(
    "pixel",
    "Pixel Paulistano",
    "Pixel art e ilustração de cidades brasileiras.",
    ["arte-e-ilustracao", "games"],
    "pixel art",
    "Paleta e camadas da Avenida Paulista",
    "Arquivo de camadas e explicação da paleta.",
  ),
  creator(
    "codigo",
    "Código Sem Medo",
    "Programação explicada sem jargão, para quem está começando.",
    ["tecnologia", "educacao-e-cursos"],
    "programação para iniciantes",
    "Projeto guiado: sua primeira API",
    "O roteiro completo, com o código de cada etapa.",
  ),
  creator(
    "foto",
    "Olhar de Rua",
    "Fotografia de rua e dicas de composição com o celular.",
    ["fotografia"],
    "fotografia de rua",
    "Meu ajuste de cor para fotos noturnas",
    "Os valores de cada ajuste, foto por foto.",
  ),
  creator(
    "humor",
    "Tirinhas do Seu Zé",
    "Tirinhas semanais sobre a vida no escritório.",
    ["humor", "arte-e-ilustracao"],
    "tirinhas de humor",
    "Tirinha extra da semana",
    "A tirinha que não foi para o perfil aberto.",
  ),
  creator(
    "podcast",
    "Papo de Bairro",
    "Podcast sobre histórias de bairros brasileiros.",
    ["podcasts"],
    "episódios do podcast",
    "Episódio estendido: a feira da Liberdade",
    "Trinta minutos a mais de entrevista.",
  ),
  creator(
    "escrita",
    "Contos de Domingo",
    "Um conto curto por semana e conversas sobre escrita.",
    ["escrita"],
    "contos curtos",
    "Conto inédito: A última balsa",
    "O conto completo, antes de qualquer publicação.",
  ),
];
