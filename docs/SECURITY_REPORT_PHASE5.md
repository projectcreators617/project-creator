# Relatório de segurança — Fase 5

- **Data:** 07/12/2026
- **Escopo:** PRODUCT_SPEC §13 (segurança), §14 (privacidade e LGPD) e §15 (menores, moderação e denúncias), revisados item a item, mais carga, desempenho, alertas, backups e incidentes (§18, §21).
- **Critério de saída da Fase 5:** nenhum achado crítico ou alto aberto.

## Resumo

| Gravidade | Abertos | Observação                                                                                            |
| --------- | ------- | ----------------------------------------------------------------------------------------------------- |
| Crítico   | 0       |                                                                                                       |
| Alto      | 2       | Os dois dependem de decisão e contratação do fundador (D73, D67). O código tem as interfaces prontas. |
| Médio     | 4       | Infraestrutura de produção, encarregado de dados, direitos autorais, consentimento de participantes.  |
| Baixo     | 4       |                                                                                                       |

**O critério de saída não está cumprido ao pé da letra:** os dois altos são requisitos legais que só fecham com o provedor escolhido. Nenhum defeito de código alto ou crítico ficou aberto. Os dois altos precisam fechar antes de qualquer abertura ao público (Fase 6). **Decisão do fundador (07/12/2026):** a Fase 5 foi aprovada com A1 e A2 registrados como bloqueadores da abertura ao público na Fase 6.

## Corrigido na Fase 5

| Achado                                                                         | Gravidade original | Correção                                                                                |
| ------------------------------------------------------------------------------ | ------------------ | --------------------------------------------------------------------------------------- |
| Dependência `effect` vulnerável (GHSA-7589-6fvf-x4pw), via Prisma              | Alto               | Versão corrigida forçada; `pnpm audit --prod --audit-level high` no CI                  |
| Rate limit só por IP (§13 pede também por usuário)                             | Médio              | Limite por usuário logado em todas as rotas (`RATE_LIMIT_USER_PER_MINUTE`)              |
| Query string e token de armazenamento nos logs (busca do painel levava e-mail) | Médio              | URL registrada sem query e com token mascarado                                          |
| Sem varredura de segredos no CI                                                | Médio              | gitleaks no CI                                                                          |
| Worker caía ao iniciar (fila de limpeza não criada)                            | Alto (operação)    | Fila criada; teste garante que toda fila declarada existe                               |
| Sem como aposentar uma chave de dados vazada                                   | Médio              | `reencrypt` recifra 2FA e dados de recebimento; banco só aceita subir a versão da chave |
| Direitos do titular incompletos (cópia, correção, exclusão)                    | Médio              | Cópia dos dados, correção de nome/data e exclusão com anonimização, pelo painel         |
| Sem contestação de retirada                                                    | Médio              | Contestação revisada por outro moderador (ADR 0033)                                     |
| Sem plano de incidentes, runbooks, backups testados e alertas                  | Médio              | `docs/runbooks/`, `pnpm db:backup` + verify, job `ops-alerts`                           |

## Achados abertos

| Id  | Gravidade | Achado                                                                                                                                                                 | O que falta                                                                                  | Dono         |
| --- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------ |
| A1  | Alto      | **Verificação de idade confiável** (Lei 15.211/2025, §15.1). Hoje: autodeclaração no cadastro e interface `AgeVerificationProvider` com sandbox.                       | Método com o jurídico (D73) e provedor contratado; ligar no cadastro e no acesso a conteúdo. | Fundador     |
| A2  | Alto      | **Varredura de CSAM por hash** (§15.1). Hoje: a pipeline de mídia já chama `CsamScanProvider` e coloca em quarentena; o provedor é sandbox (lista local).              | Escolher e contratar o provedor (D67) e implementar o adaptador real.                        | Fundador     |
| M1  | Médio     | **Monitoramento externo:** API fora do ar e taxa de 5xx não geram alerta; Sentry não configurado (§18).                                                                | Contratar hospedagem e monitor (`/health`, `/ready`, logs).                                  | Fundador     |
| M2  | Médio     | **Encarregado de dados** (D71) não aparece na Política de Privacidade; o plano de incidentes depende dele.                                                             | Nomear o encarregado e o canal de contato.                                                   | Fundador     |
| M3  | Médio     | **Notificação de direitos autorais com contranotificação** (§15.3). Hoje há a categoria de denúncia e a contestação, sem formulário próprio para o titular do direito. | Definir o fluxo com o jurídico (prazos e dados exigidos); depois é tarefa de código.         | Fundador/dev |
| M4  | Médio     | **Consentimento de participantes** (§15.1): `ParticipantConsent` modelado, sem fluxo completo. Obrigatório antes de abrir para conteúdo sensível.                      | **Fase 6:** fluxo feito (ADR 0034). Falta conferir documento e idade com o provedor (D66).   | Dev (Fase 6) |
| B1  | Baixo     | Moderação preventiva por criador (§15.2, opcional).                                                                                                                    | Implementar quando houver demanda.                                                           | Dev          |
| B2  | Baixo     | Depois de restaurar um backup, contas excluídas na janela precisam ser anonimizadas de novo, sem ferramenta pronta.                                                    | **Fase 6:** `reapply-deletions` (runbook de restauração).                                    | Dev          |
| B3  | Baixo     | Retenção dos backups (proposta: 30 diários e 12 mensais) e onde guardá-los.                                                                                            | Decidir com a hospedagem.                                                                    | Fundador     |
| B4  | Baixo     | CLS de `/termos` no celular em 0,071 (orçamento 0,1).                                                                                                                  | Acompanhar; ajustar a fonte se crescer.                                                      | Dev          |

## Revisão item a item

### §13 Segurança

| Item                                    | Situação | Evidência                                                                                                                           |
| --------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| SQL injection                           | ✅       | Só Prisma e consultas parametrizadas; nenhum `$queryRawUnsafe`/`$executeRawUnsafe` no código                                        |
| XSS                                     | ✅       | React escapa; o único `dangerouslySetInnerHTML` usa o HTML do post sanitizado no servidor (`post-text.ts`)                          |
| Cabeçalhos                              | ✅       | CSP com nonce, HSTS, nosniff, Referrer-Policy, frame-ancestors, Permissions-Policy; E2E confere                                     |
| CSRF e CORS                             | ✅       | Token CSRF em toda mutação com sessão; CORS por `CORS_ORIGINS`; E2E confere o proxy                                                 |
| Rate limiting por IP e usuário          | ✅       | Global por IP, por usuário logado, e mais rígido em autenticação, upload, checkout, denúncia e criação de perfil                    |
| Uploads                                 | ✅       | Tipo real (magic bytes), nome gerado pelo servidor, URLs assinadas e curtas; domínio separado depende da hospedagem                 |
| Criptografia em repouso                 | ✅       | AES-256-GCM com contexto: 2FA, CPF/CNPJ e chave Pix; chave fora do banco; rotação com `reencrypt`. KYC sandbox não guarda documento |
| Segredos, varredura e auditoria de deps | ✅       | `.env` fora do git; gitleaks e `pnpm audit` no CI                                                                                   |
| Logs sem dados pessoais                 | ✅       | Serializador sem query, sem token, sem corpo; Sentry ainda não existe (M1)                                                          |
| Auditoria somente inserção              | ✅       | Gatilho no banco; teste quebra se uma rota administrativa não auditar; exportação, exclusão e correção auditadas                    |
| `SECURITY.md` com STRIDE                | ✅       | Autenticação, mídia, pagamentos e administração                                                                                     |
| Plano de resposta a incidentes (LGPD)   | ✅       | `docs/runbooks/resposta-a-incidentes.md`; depende do encarregado (M2)                                                               |

### §14 Privacidade e LGPD

| Item                                   | Situação | Evidência                                                                        |
| -------------------------------------- | -------- | -------------------------------------------------------------------------------- |
| Mapa de dados                          | ✅       | `PRIVACY.md`                                                                     |
| Minimização                            | ✅       | Limpeza diária de sessões, links, contadores e chaves vencidos                   |
| Aceite com versão e data               | ✅       | `ConsentRecord`                                                                  |
| Cookies                                | ✅       | Só essenciais, documentados; sem banner                                          |
| Acesso e exportação                    | ✅       | JSON + texto, gerados por job, link temporário, e-mail de aviso                  |
| Correção                               | ✅       | Nome e data de nascimento pelo painel (Fase 5); e-mail e senha já existiam       |
| Exclusão com anonimização              | ✅       | Mantém financeiro, aceites, auditoria e evidências de moderação (D72 provisória) |
| Assinantes visíveis só pelo nome       | ✅       | Desde a Fase 3                                                                   |
| Encarregado na Política de Privacidade | ❌       | M2                                                                               |

### §15 Menores, moderação e denúncias

| Item                                                     | Situação | Evidência                                                                                                               |
| -------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| Só maiores de 18 anos                                    | ⚠️       | Autodeclaração e data de nascimento (também na correção); método confiável pendente (A1)                                |
| KYC do criador antes de conteúdo exclusivo e repasse     | ✅       | `KycProvider` sandbox; repasse exige 2FA e identidade verificada                                                        |
| Consentimento de participantes                           | ⚠️       | Modelado (M4)                                                                                                           |
| Varredura de CSAM                                        | ⚠️       | Pipeline pronta, provedor sandbox (A2)                                                                                  |
| Resposta a suspeita (quarentena, preservação, suspensão) | ✅       | Quarentena na mídia; retirada preserva evidência; suspensão encerra sessões e trava repasse; runbook de conteúdo ilegal |
| Fila com prioridade                                      | ✅       | Prioridade por categoria (crítica primeiro)                                                                             |
| Ações com motivo, responsável e aviso                    | ✅       | ADR 0030; auditoria                                                                                                     |
| Advertências acumuladas com limite configurável          | ✅       | `moderation.parameters`                                                                                                 |
| Contestação revisada por outro moderador                 | ✅       | ADR 0033; API e banco recusam quem retirou                                                                              |
| Moderação preventiva (opcional)                          | ❌       | B1                                                                                                                      |
| Denúncia por qualquer pessoa, com protocolo              | ✅       | Visitante com limite; protocolo e aviso                                                                                 |
| Direitos autorais com contranotificação                  | ❌       | M3                                                                                                                      |
| Política de Conteúdo aceita antes da 1ª publicação       | ✅       | `/me/content-policy/accept`                                                                                             |

## Operação (§18) e qualidade (§21)

| Item                    | Situação | Evidência                                                                                                                                      |
| ----------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Alertas                 | ⚠️       | Job `ops-alerts` cobre webhooks, jobs, conciliação, repasses, contestações no cartão e denúncias críticas; API fora do ar e 5xx dependem de M1 |
| Backups com restauração | ✅       | `pnpm db:backup` e `db:backup:verify` testados em 07/12/2026 (bancos de desenvolvimento e de testes)                                           |
| Runbooks                | ✅       | Os cinco do §18 mais o plano de incidentes                                                                                                     |
| Carga                   | ✅       | ~1.300 req/s num processo, p95 77 ms com 50 clientes, zero erros (`docs/PERFORMANCE.md`)                                                       |
| Desempenho (§5.4)       | ✅       | LCP ≤ 0,8 s, CLS ≤ 0,071, INP ≤ 24 ms nas páginas públicas, 4G emulado, desktop e celular                                                      |
| Acessibilidade          | ✅       | axe em 53 pontos dos E2E (desktop e celular), sem violações graves; `prefers-reduced-motion` zera animações                                    |

## Testes na data do relatório

- Unidade e integração: contracts 38, db 38, web 160, api 415, todos passando (rodada completa de 07/12/2026).
- E2E: 81 de 81 passando na rodada completa, incluindo desempenho, contestação e correção de dados.
- Duas falhas da rodada anterior eram reais e foram corrigidas: o site mandava para o login quem recebia 429 na leitura da sessão, e os limites das rotas logadas da conta contavam por IP. Uma falha isolada da conciliação coincidiu com o job diário das 04:15 rodando no mesmo banco de testes; o arquivo passa inteiro sozinho.
