# 0020 — Favoritos, notificações e denúncias

- Status: aceita
- Data: 2026-12-06

## Contexto

A Fase 2 inclui favoritos, notificações dentro do app e por e-mail "com os eventos já disponíveis" e denúncia básica (PRODUCT_SPEC §4.3, §11, §15.3 e §21). Moderação com ações e painel completo é da Fase 4.

## Decisão

**Favoritos.** Tabela `Favorite` (usuário + criador). Só perfis que abrem pelo link podem ser favoritados; perfil suspenso some da lista. Favoritar não é assinar e não libera conteúdo. Ninguém vê os favoritos de outra pessoa, e não há contagem pública.

**Central de notificações.**

- Tabela `Notification` com texto pronto, link interno (CHECK no banco: só caminho do site, nunca endereço externo) e data de leitura.
- O aviso é criado na mesma transação do evento. O e-mail continua pela fila de e-mails.
- Eventos desta fase: resultado da candidatura de criador, resultado da verificação de identidade e denúncia recebida.
- O sino nos painéis e na barra pública mostra os não lidos e atualiza a cada minuto e ao voltar para a aba.
- Paginação pelo id (UUID v7, ordenado pelo tempo).
- **Preferências por evento ficam para a Fase 3.** Todos os eventos de agora são obrigatórios pela §11 ou só existem no app, e não há o que desligar. A tabela `NotificationPreference` entra com o primeiro evento opcional (assinatura cancelada, novo post).

**Denúncias.**

- Qualquer pessoa denuncia perfil ou post publicado, inclusive visitante; post exclusivo bloqueado também, pela prévia.
- Categoria, descrição (10 a 2.000 caracteres) e prioridade calculada pela categoria (§15.2: menores = 1, violência/ódio = 2, fraude = 3, direitos autorais = 4, demais = 5).
- Protocolo `DEN-AAAA-NNNNNNNN`, sorteado (não sequencial, não revela o volume), único no banco.
- A mesma pessoa logada que denuncia de novo o mesmo alvo em aberto recebe o mesmo protocolo.
- Quem denunciou fica na auditoria: usuário ou IP do visitante. A fila mostra só se foi usuário ou visitante.
- Limite de 10 denúncias por hora por IP.
- Logado: aviso na central e lista "Minhas denúncias".
- Equipe: fila só leitura em `/admin/denuncias`, ordenada por prioridade e data. As ações (ocultar, remover, advertir, suspender), a resposta ao denunciante e a notificação de direitos autorais com contranotificação chegam na Fase 4.

## Consequências

- Denúncia nunca é apagada (relações `Restrict`), para preservar evidência.
- A descrição pode conter dados pessoais de terceiros escritos por quem denuncia. Acesso só pela equipe; retenção entra no inventário de dados de PRIVACY.md na revisão da Fase 5.
