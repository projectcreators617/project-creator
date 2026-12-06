# PROJECT CREATOR — REGISTRO DE DECISÕES DO FUNDADOR

> Este arquivo é a fonte de verdade das decisões de negócio.
> Status possíveis:
> - **CONFIRMADA**: decidida pelo fundador. O Claude Code segue sem perguntar.
> - **PROVISÓRIA**: valor padrão proposto. O Claude Code pode implementar, DEVE manter configurável e NÃO pode tratar como definitiva em nada irreversível (contratos, dinheiro real, produção).
> - **ABERTA**: precisa de resposta antes da fase indicada em "Bloqueia".
>
> Para confirmar uma decisão: troque o status para CONFIRMADA e ajuste o valor, se quiser.
> Toda mudança aqui DEVE ser refletida em configuração (nunca em valor fixo no código) e registrada no CHANGELOG.

---

## 1. Marca e produto

| # | Decisão | Valor | Status | Bloqueia |
|---|---|---|---|---|
| D01 | Nome da marca | "PROJECT CREATOR" (nome provisório, centralizado em uma única constante/config) | PROVISÓRIA | Fase 6 |
| D02 | Domínio | A definir | ABERTA | Fase 6 |
| D03 | Direção visual | Direção A, "Estúdio claro": fundo claro, verde-petróleo #0F766E como cor da marca, âmbar #B45309 para "exclusivo", Manrope nos títulos e Inter nos textos, cantos arredondados (escolhida em 05/12/2026) | CONFIRMADA | — |
| D04 | Público | Exclusivo para maiores de 18 anos (criadores e assinantes) | CONFIRMADA | — |
| D05 | Categorias no lançamento | Arte e ilustração, Música, Educação e cursos, Fitness e bem-estar, Culinária, Games, Tecnologia, Fotografia, Humor, Podcasts, Escrita, Moda e beleza (confirmadas em 05/12/2026) | CONFIRMADA | — |
| D06 | Conteúdo adulto/explícito | PROIBIDO no MVP. Arquitetura preparada, recurso desligado por feature flag | CONFIRMADA | — |
| D07 | Entrada de criadores no lançamento | Por convite ou candidatura aprovada pelo admin (lista de espera) (confirmada em 05/12/2026) | CONFIRMADA | — |

## 2. Escopo do MVP

| # | Funcionalidade | No MVP? | Observação |
|---|---|---|---|
| D10 | Assinatura mensal por plano | SIM | Núcleo do produto |
| D11 | Vários planos por criador | SIM | Até 5 planos ativos (configurável) |
| D12 | Pix | SIM | Cobrança avulsa por período no MVP; Pix Automático quando o provedor suportar |
| D13 | Cartão de crédito recorrente | SIM | Tokenização pelo SDK do provedor |
| D14 | Boleto | NÃO | Lento e ruim para recorrência; reavaliar depois |
| D15 | Planos trimestral/anual | NÃO (modelo preparado) | Pós-MVP |
| D16 | Gorjetas | NÃO (modelo preparado) | Pós-MVP, Fase 7 |
| D17 | Post pago avulso (PPV) | NÃO (modelo preparado) | Pós-MVP, Fase 7 |
| D18 | Mensagens diretas | NÃO | Pós-MVP, Fase 7 (exige moderação própria) |
| D19 | Cupons e teste grátis | NÃO (modelo preparado) | Pós-MVP, Fase 7 |
| D20 | Notificações push | NÃO | MVP usa e-mail + notificações dentro do app |
| D21 | App mobile nativo | NÃO | Web responsiva; PWA pode vir depois |

"Modelo preparado" significa: o banco e o ledger já aceitam o tipo de transação (ex.: `PaymentType = SUBSCRIPTION | TIP | PPV`), mas não há tela nem endpoint.

## 3. Financeiro

| # | Decisão | Valor | Status | Bloqueia |
|---|---|---|---|---|
| D30 | Comissão da plataforma | 15% sobre o valor bruto, configurável globalmente e por criador | PROVISÓRIA | Fase 3 |
| D31 | Quem paga a taxa do provedor | Descontada do valor do criador (líquido = bruto − taxa − comissão) | PROVISÓRIA | Fase 3 |
| D32 | Arredondamento | Comissão calculada em centavos e arredondada para baixo (o centavo residual fica com o criador) | PROVISÓRIA | Fase 3 |
| D33 | Prazo de liberação do saldo | 14 dias após a confirmação do pagamento (proteção contra reembolso/chargeback) | PROVISÓRIA | Fase 3 |
| D34 | Valor mínimo de repasse | R$ 50,00 | PROVISÓRIA | Fase 3 |
| D35 | Forma de repasse | Pix para chave em nome do titular verificado (CPF/CNPJ do criador) | PROVISÓRIA | Fase 3 |
| D36 | Carência de pagamento atrasado | 3 dias em `PAST_DUE` antes de expirar | PROVISÓRIA | Fase 3 |
| D37 | Preço mínimo e máximo de plano | R$ 5,00 a R$ 1.000,00 | PROVISÓRIA | Fase 3 |
| D38 | Saldo negativo do criador | Permitido após chargeback; compensado nos próximos ganhos | PROVISÓRIA | Fase 3 |
| D39 | Provedor de pagamento | Escolher após comparativo da Fase 3 ([PAYMENT_PROVIDERS.md](PAYMENT_PROVIDERS.md)). Em 06/12/2026 o fundador adiou a escolha (consulta ao cliente) e autorizou adiantar a Fase 3 no que não depende do provedor: simulador, planos, ledger e estados da assinatura | ABERTA | Adaptador real da Fase 3 |
| D40 | Questões fiscais (nota fiscal, retenções, criador PF vs PJ) | Definir com contador. Nada de cálculo tributário até lá | ABERTA | Fase 6 |

## 4. Reembolso e cancelamento

| # | Decisão | Valor | Status | Bloqueia |
|---|---|---|---|---|
| D50 | Cancelamento | A qualquer momento, pelo painel, em no máximo 2 cliques após a tela de assinaturas. Acesso mantido até o fim do período pago | PROVISÓRIA | Fase 3 |
| D51 | Reembolso da primeira cobrança | Integral se pedido em até 7 dias da primeira cobrança de um plano (referência: art. 49 do CDC). Acesso revogado ao reembolsar | PROVISÓRIA — validar com jurídico | Fase 6 |
| D52 | Reembolso de renovações | Não automático; o admin pode conceder manualmente | PROVISÓRIA — validar com jurídico | Fase 6 |
| D53 | Criador suspenso ou que encerra a conta | Novas assinaturas bloqueadas, renovações canceladas, assinantes mantêm acesso até o fim do período pago. Em suspensão por violação grave, o admin decide sobre reembolso proporcional | PROVISÓRIA | Fase 4 |

## 5. Fornecedores e infraestrutura

| # | Decisão | Valor | Status | Bloqueia |
|---|---|---|---|---|
| D60 | Hospedagem do frontend | Vercel (proposta) | PROVISÓRIA | Fase 6 |
| D61 | Hospedagem da API e workers | Serviço de containers gerenciado (ex.: Railway, Render, Fly.io) — comparar custo na Fase 5 | ABERTA | Fase 6 |
| D62 | PostgreSQL de produção | Gerenciado, com backup automático e região no Brasil ou próxima (ex.: Neon, Supabase, AWS RDS) | ABERTA | Fase 6 |
| D63 | Armazenamento | Cloudflare R2 (bucket privado + bucket público para prévias e avatares). Em desenvolvimento e testes: pasta local atrás da mesma interface; o adaptador R2 entra quando o fundador criar a conta (escolhido em 05/12/2026) | CONFIRMADA | — |
| D69 | Formatos de imagem no MVP | JPEG, PNG e WebP. HEIC fica para depois (exige codecs extras); o navegador do iPhone já converte a maioria das fotos para JPEG ao enviar (escolhido em 05/12/2026) | CONFIRMADA | — |
| D64 | Vídeo | MVP: arquivo no R2, MP4/MOV, até 1 GB, sem transcodificação. Streaming adaptativo (HLS) depois. A capa do vídeo é uma imagem escolhida pelo criador; miniatura automática (ffmpeg) depois (confirmada em 05/12/2026) | CONFIRMADA | — |
| D65 | E-mail transacional | Provedor a escolher (ex.: Resend, Amazon SES, Postmark). Local: Mailpit | ABERTA | Fase 6 |
| D66 | KYC e verificação de idade | Provedor a escolher (com documento + prova de vida). Até lá: `SandboxKycProvider` | ABERTA | Fase 6 |
| D67 | Detecção de abuso sexual infantil (CSAM) | Ferramenta por correspondência de hash a escolher. Até lá: interface + implementação sandbox | ABERTA | Fase 6 |
| D68 | Orçamento mensal de infraestrutura no MVP | A definir. Padrão: priorizar planos gratuitos/baratos e escalar sob demanda | ABERTA | Fase 6 |

## 6. Jurídico e privacidade

| # | Decisão | Valor | Status | Bloqueia |
|---|---|---|---|---|
| D70 | Termos de Uso, Privacidade, Política de Conteúdo, Reembolso | Placeholders marcados "RASCUNHO — NÃO VÁLIDO JURIDICAMENTE" até o jurídico entregar | ABERTA | Fase 6 |
| D71 | Encarregado de dados (DPO) e e-mail de contato | A definir | ABERTA | Fase 6 |
| D72 | Retenção de dados | Dados pessoais anonimizados na exclusão de conta; registros financeiros mantidos pelo prazo legal definido pelo contador/jurídico | PROVISÓRIA | Fase 6 |
| D73 | Método de verificação de idade de usuários (ECA Digital) | Definir com jurídico. MVP: declaração 18+ no cadastro + interface pronta para verificação confiável | ABERTA | Fase 6 |
