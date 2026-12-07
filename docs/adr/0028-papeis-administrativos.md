# ADR 0028: Papéis administrativos e permissões

- **Status:** aceita
- **Data:** 2026-12-11
- **Contexto da tarefa:** Fase 4, T1 (PRODUCT_SPEC §4.4)

## Contexto

Até a Fase 3 o painel tinha só dois níveis: ADMIN (consulta, candidaturas e denúncias) e SUPER_ADMIN (todo o resto). O §4.4 pede permissões granulares por papel: suporte, moderação, financeiro e super administrador.

## Decisão

**Papéis da equipe** ficam em `User.adminRoles` (lista de `SUPPORT`, `MODERATOR`, `FINANCE`) e só valem para `role = ADMIN`; o banco recusa papéis em outra conta. SUPER_ADMIN continua um `Role` próprio e pode tudo.

**Permissões** (`adminPermissionsFor`, em `@pc/contracts`, a mesma regra na API e no site):

| Permissão         | Quem tem               | Exemplos                                           |
| ----------------- | ---------------------- | -------------------------------------------------- |
| `admin.read`      | toda a administração   | consultar filas, financeiro, comissão              |
| `creators.review` | MODERATOR, SUPER_ADMIN | aprovar ou recusar candidatura, convidar criador   |
| `moderation.act`  | MODERATOR, SUPER_ADMIN | ações sobre denúncias (T3)                         |
| `finance.act`     | FINANCE, SUPER_ADMIN   | reembolso, divergência, aprovar ou recusar repasse |
| `settings.manage` | SUPER_ADMIN            | comissão e demais configurações                    |
| `staff.manage`    | SUPER_ADMIN            | dar e tirar papéis da equipe                       |

A API confere com `requirePermission(...)`, sempre junto do 2FA obrigatório de `requireAdmin`. O site só usa as permissões (vindas na sessão) para esconder botões.

**Equipe** (`/admin/equipe`, `GET` e `PUT /v1/admin/staff`): o super administrador informa o e-mail, marca os papéis e escreve o motivo. Com papéis a conta vira ADMIN; sem nenhum, volta a ser conta comum. Ninguém altera os próprios papéis nem os de um super administrador, e conta de criador não entra na equipe. Cada mudança vai para a auditoria com antes, depois e motivo, sem o e-mail.

**Migração:** administradores que já existiam ganharam `MODERATOR`, o que mantém o que já faziam.

## Alternativas consideradas

- **Tabela de permissões editável:** mais flexível, mas abre espaço para combinações erradas e não foi pedido. Os quatro papéis do §4.4 cobrem o MVP.
- **Novos valores em `Role`** (FINANCE etc.): impediria uma pessoa de ter dois papéis (ex.: moderação e financeiro).

## Consequências

- Super administradores só são criados direto no banco ou por seed, de propósito.
- Repasse pode ser aprovado pelo financeiro; a regra de não decidir o próprio repasse continua.
