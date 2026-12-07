# Restaurar backup

Meta do PRODUCT_SPEC §18: perder no máximo 24 horas de dados e restaurar em até 4 horas.

## Política (proposta, depende da hospedagem)

| Item                 | Proposta                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------- |
| Frequência           | Backup diário completo (`pg_dump`, formato custom) mais o backup contínuo do PostgreSQL gerenciado, se houver. |
| Retenção             | 30 diários e 12 mensais. **A confirmar com o fundador** (custo de armazenamento e LGPD).                       |
| Onde guardar         | Fora do servidor do banco, cifrado, com acesso só do fundador e de quem opera.                                 |
| Teste de restauração | Mensal e depois de toda migration grande, com `db:backup:verify`. Resultado anotado no registro abaixo.        |

O backup contém dados pessoais. Documentos de KYC, CPF/CNPJ, dados de recebimento e 2FA estão cifrados na aplicação, e a chave fica fora do banco. Nome, e-mail e data de nascimento não estão cifrados. **Backup é dado pessoal: mesmo cuidado que o banco.** Quem pede exclusão de conta (ADR da exclusão, D72) continua nos backups até eles vencerem; a [PRIVACY.md](../PRIVACY.md) registra isso.

## Ferramentas

```powershell
pnpm db:backup                                   # backup do banco do .env (DATABASE_URL)
pnpm db:backup:verify .backups/<arquivo>.dump    # restaura num banco NOVO e confere
```

O `verify` nunca toca no banco de origem. Ele cria `<banco>_restore_check` e confere:

- integridade do arquivo (sha256);
- migrations completas;
- gatilhos de proteção presentes;
- ledger equilibrado (cada transação soma zero);
- contagem das tabelas principais.

Com `--drop-after`, apaga o banco de conferência no fim.

## Restaurar em produção

1. **Pare a escrita:** pare API e worker, ou ponha o site em manutenção **(depende da hospedagem)**. Anote a hora.
2. **Guarde o estado atual:** faça um `pnpm db:backup` do banco com problema antes de qualquer coisa. Ele é evidência e pode ter dados mais novos que o backup.
3. **Escolha o backup:** o mais recente anterior ao problema. Confira o sha256.
4. **Restaure num banco novo**, nunca por cima do atual: `pnpm db:backup:verify <arquivo>`. Todas as conferências precisam dar ok.
5. **Troque o apontamento:** `DATABASE_URL` da API e do worker passa para o banco restaurado; suba API e worker. `/ready` deve responder 200.
6. **Recupere o intervalo perdido:**
   - **Pagamentos:** rode Administração → Financeiro → Conferir agora. A conciliação consulta o provedor e aplica cobranças confirmadas depois do backup, sem duplicar.
   - **Arquivos:** mídia enviada depois do backup fica órfã no armazenamento; posts dessa janela precisam ser refeitos pelos criadores.
   - **Contas excluídas na janela** voltaram com o backup e precisam ser anonimizadas de novo, antes de reabrir o acesso:
     - Se o banco antigo ainda existe (ou uma cópia dele): `pnpm --filter @pc/api reapply-deletions --from-db <url do banco antigo>`. Lê `privacy.account.deleted` na auditoria dele.
     - Se não existe: junte as linhas `"event":"privacy.account.deleted"` dos logs da API desde a hora do backup num arquivo e rode `pnpm --filter @pc/api reapply-deletions --ids <arquivo>`.
     - A primeira execução só simula e lista as contas. Confira e rode de novo com `--apply`. Quem já está anonimizado é pulado; nenhum e-mail é reenviado; a auditoria registra `privacy.account.deletion_reapplied`.
     - Criadores listados com saldo no banco restaurado: conferir o financeiro com o ledger antes de qualquer repasse.
   - **Contas criadas na janela:** não existem mais. Avise por e-mail quem dá para identificar (logs ou e-mails enviados).
7. **Comunique** conforme o [plano de incidentes](resposta-a-incidentes.md). Se dados pessoais foram perdidos ou expostos, siga a seção LGPD.
8. **Não apague o banco antigo** sem autorização do fundador.

## Registro de testes de restauração

| Data       | Backup                                   | Tempo | Resultado                                                         |
| ---------- | ---------------------------------------- | ----- | ----------------------------------------------------------------- |
| 07/12/2026 | Local, banco de desenvolvimento          | 2,2 s | ok: 25/25 migrations, 54 gatilhos, ledger equilibrado             |
| 07/12/2026 | Local, banco de testes (12 mil usuários) | 4,5 s | ok: 25/25 migrations, 54 gatilhos, 8.142 lançamentos equilibrados |
