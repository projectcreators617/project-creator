# 0017 — Posts e controle de acesso ao conteúdo

- Status: aceita
- Data: 2026-12-05

## Contexto

A Fase 2 tem como critério de saída: o criador publica um post público e um exclusivo, e o exclusivo fica inacessível sem permissão, inclusive por URL direta (PRODUCT_SPEC §21). As assinaturas só chegam na Fase 3.

## Decisão

**O servidor decide o que cada pessoa vê, em um único ponto (`posts.access.ts`).**

- `canViewPost` libera o conteúdo completo quando o post é público, quando quem lê é o próprio criador ou quando há assinatura ativa.
- A assinatura ativa é consultada por uma interface (`SubscriptionAccess`). Até a Fase 3 ela responde "não" para todos: o exclusivo só é visto pelo criador. Na Fase 3 basta trocar essa implementação.
- Post bloqueado sai da API sem texto e sem mídia (nem ids, nem chaves de arquivo). Só vai a prévia que o criador escolheu: título, trecho e uma imagem separada, enviada como `POST_PREVIEW` para o bucket público.
- A URL de cada arquivo (`GET /posts/:id/media/:mediaId/url`) passa pela mesma conferência e devolve 403 (`content_locked`) sem permissão. O arquivo precisa pertencer ao post da URL.
- Respostas de leitura levam `Cache-Control: private, no-store`, porque mudam com a sessão e trazem URLs assinadas.
- A página `/@handle` renderiza a primeira página de posts no servidor como visitante (para buscadores). Com sessão aberta, o navegador busca de novo com o cookie.

**Texto com marcação simples, convertido no servidor.**

- O criador escreve parágrafos, `**negrito**`, `_itálico_`, listas com `- ` e endereços `https://`. O navegador nunca envia HTML.
- O servidor escapa tudo, gera o HTML e passa o resultado pelo sanitize-html com lista de permissão, como segunda barreira. Links saem sempre com `rel="nofollow ugc noopener noreferrer"`.
- Os dois textos ficam guardados: o original (para edição) e o HTML (para exibição).
- Dados pessoais (CPF, telefone, e-mail, chave Pix aleatória) geram aviso ao criador, sem bloquear (§7.1). A detecção fica nos contratos, para a tela avisar enquanto a pessoa digita.

**Regras de publicação conferidas na API e repetidas na hora do agendamento.**

- Antes de publicar: Política de Conteúdo aceita na versão vigente (`ConsentRecord` do tipo `CONTENT_POLICY`), post com texto ou mídia, mídia toda processada e, para exclusivo, identidade verificada (`kycApprovedAt`).
- Agendamento: um job a cada minuto (`post-publish-due`) publica os posts cuja hora chegou. Se uma regra deixou de valer (criador suspenso, verificação desfeita), o post volta a rascunho, com registro na auditoria.
- A data digitada pelo criador é lida no horário de Brasília (UTC−3 fixo, sem horário de verão desde 2019).
- Exclusão é lógica para o post; os arquivos dele são apagados. Post removido pela moderação não pode ser editado nem excluído (evidência preservada).

**Escopo deixado para depois, com o modelo preparado.**

- Visibilidade por planos específicos entra com os planos (Fase 3), com um novo valor no enum e uma tabela de ligação.
- Classificação `ADULT` não existe no enum enquanto D06 estiver desligada.
- `ParticipantConsent` está modelado (§15.1); o fluxo completo entra antes de abrir conteúdo sensível com terceiros.

## Consequências

- O teste do critério de saída roda nas duas camadas: integração na API (lista, post único, URL do arquivo, troca de ids, rota pública do armazenamento e URL assinada adulterada) e E2E no navegador.
- URLs assinadas expiram em 5 minutos. Se uma imagem falhar na página, o site busca o post de novo uma vez.
- O cursor da lista de posts usa a data de publicação. Dois posts publicados no mesmo milissegundo poderiam pular um item entre páginas; o risco é aceito até haver volume.
