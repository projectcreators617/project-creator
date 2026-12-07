# Implantação: staging e produção

Fase 6 (PRODUCT_SPEC §21). Guia que não depende de provedor: diz o que cada parte precisa, sem escolher hospedagem. As escolhas estão em aberto em [DECISIONS.md](DECISIONS.md) (D02, D61, D62, D63, D65, D66, D67, D68). Nada aqui cria conta, contrata serviço ou liga `live`.

## O que impede subir hoje

A API e o site recusam iniciar em `staging` ou `production` sem estes itens (conferido na configuração, não só documentado):

| Bloqueio                                            | Onde a configuração recusa                  | Depende de                                                           |
| --------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------- |
| Armazenamento de arquivos (só existe a pasta local) | `STORAGE_DRIVER=local` fora de local/test   | Conta no Cloudflare R2 (D63) e autorização para baixar o SDK S3      |
| E-mail transacional real                            | `EMAIL_PROVIDER=sandbox` fora de local/test | Provedor com SMTP (D65): usuário, senha, servidor                    |
| Verificação de identidade real (só produção)        | `KYC_PROVIDER=sandbox` em production        | Provedor (D66); staging aceita o sandbox                             |
| HTTPS no site                                       | `APP_WEB_URL` sem `https://`                | Domínio (D02) e hospedagem do site                                   |
| IP real de quem acessa                              | `CLIENT_IP_HEADER` vazio                    | Cabeçalho que a hospedagem do site garante (ex.: `cf-connecting-ip`) |
| Pagamento real                                      | `PAYMENTS_MODE=live` sempre recusado        | Provedor (D39), adaptador real e aprovação explícita do fundador     |

Staging pode subir assim que existirem hospedagem, banco, R2, SMTP e domínio. Produção exige também o KYC real, além dos bloqueadores A1 e A2 do [relatório de segurança](SECURITY_REPORT_PHASE5.md).

## Partes do sistema

| Parte    | Comando de build              | Comando de execução                  | Porta / observação                                                                                 |
| -------- | ----------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Site     | `pnpm --filter @pc/web build` | `pnpm --filter @pc/web start`        | 3000. Único ponto público: repassa `/api/v1/*` para a API (ADR 0012).                              |
| API      | `pnpm --filter @pc/api build` | `pnpm --filter @pc/api start`        | 4000. Só o site precisa alcançá-la: rede interna ou, se for pública, `SITE_API_SECRET` (ADR 0036). |
| Worker   | (mesmo build da API)          | `pnpm --filter @pc/api start:worker` | Sem porta. Uma instância basta no começo (pg-boss coordena as filas).                              |
| Banco    | —                             | PostgreSQL 17 gerenciado (D62)       | Backups automáticos do provedor, mais `pnpm db:backup` (abaixo).                                   |
| Arquivos | —                             | Cloudflare R2 (D63)                  | Dois buckets: privado (mídia) e público (prévias e avatares).                                      |
| E-mail   | —                             | SMTP do provedor (D65)               | Domínio com SPF, DKIM e DMARC (abaixo).                                                            |

Ordem a cada versão: build → `pnpm db:migrate` (aplica migrations; nunca `migrate dev` nem `reset`) → `pnpm db:seed` (só cria configurações que faltam; preserva as existentes) → API → worker → site. Migration que falhar para o deploy; o runbook de restauração cobre o pior caso.

## Configuração

Gere segredos com `pnpm setup:env` numa máquina segura e guarde no cofre de segredos da hospedagem. Nunca no repositório, nunca iguais entre staging e produção.

### API e worker

| Variável                                                                 | Staging                                       | Produção                             |
| ------------------------------------------------------------------------ | --------------------------------------------- | ------------------------------------ |
| `APP_ENV` / `NODE_ENV`                                                   | `staging` / `production`                      | `production` / `production`          |
| `PAYMENTS_MODE`                                                          | `sandbox`                                     | `sandbox` até a aprovação de `live`  |
| `DATABASE_URL`                                                           | banco de staging (com SSL)                    | banco de produção (com SSL)          |
| `API_HOST` / `API_PORT`                                                  | `0.0.0.0` / porta da hospedagem               | idem                                 |
| `CORS_ORIGINS`                                                           | endereço do site de staging                   | endereço do site                     |
| `TRUST_PROXY`                                                            | endereço interno do site (só em rede interna) | idem                                 |
| `SITE_API_SECRET`                                                        | novo, igual ao do site, se a API for pública  | idem                                 |
| `APP_WEB_URL`                                                            | `https://staging.<domínio>`                   | `https://<domínio>`                  |
| `CSRF_SECRET`, `DATA_ENCRYPTION_KEYS`, `PAYMENTS_SANDBOX_WEBHOOK_SECRET` | novos, só de staging                          | novos, só de produção                |
| `DATA_ENCRYPTION_ACTIVE_KEY_VERSION`                                     | `1`                                           | `1` (rotação: runbook de credencial) |
| `COOKIE_SECURE`                                                          | `true`                                        | `true`                               |
| `EMAIL_PROVIDER`, `EMAIL_FROM`, `SMTP_*`                                 | `smtp`, remetente do domínio, credenciais     | idem                                 |
| `ALERT_EMAILS`                                                           | equipe técnica                                | equipe técnica e fundador            |
| `STORAGE_DRIVER`                                                         | `r2` (quando existir o adaptador)             | idem                                 |
| `KYC_PROVIDER`                                                           | `sandbox`                                     | provedor real (D66)                  |
| `LOG_LEVEL`                                                              | `info`                                        | `info`                               |
| `RATE_LIMIT_*`                                                           | padrão                                        | padrão                               |

### Site

| Variável           | Valor                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------- |
| `APP_ENV`          | `staging` ou `production`                                                                 |
| `NODE_ENV`         | `production`                                                                              |
| `PAYMENTS_MODE`    | igual ao da API (mostra o aviso de ambiente de teste no sandbox)                          |
| `API_INTERNAL_URL` | endereço interno da API                                                                   |
| `APP_WEB_URL`      | o mesmo da API, com `https://`                                                            |
| `CLIENT_IP_HEADER` | cabeçalho com o IP real que a hospedagem ou a CDN preenche e não deixa o visitante forjar |
| `SITE_API_SECRET`  | o mesmo valor da API, quando ela tiver endereço público                                   |

### Site e API em provedores diferentes

Se a API tiver endereço público (por exemplo, site na Vercel e API na Fly.io), ligue o segredo compartilhado (ADR 0036):

1. Gere um valor: `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
2. Ponha o mesmo valor em `SITE_API_SECRET` no site e na API; deixe `TRUST_PROXY=false` na API.
3. Confira: `curl https://<endereço da API>/v1/me` responde 403 (e não 401), e o site funciona normalmente.

`/health`, `/ready` e `/v1/webhooks/` continuam abertos: o monitor e os provedores chamam a API direto.

## Verificações depois de subir

- `GET /health` (processo de pé) e `GET /ready` (banco e fila respondem; 503 se não). O monitor externo (M1) chama os dois a cada minuto.
- Cabeçalhos de segurança no site (CSP, HSTS): `curl -I https://<domínio>`.
- Cadastro, e-mail de confirmação chegando (fora do spam), login, 2FA de um administrador.
- `pnpm db:backup` e `pnpm db:backup:verify` contra o banco do ambiente, e registro no [runbook de restauração](runbooks/restaurar-backup.md).
- Fila: Administração → Jobs com falha vazio depois de uma hora.

## E-mail do domínio: SPF, DKIM e DMARC

Sem os três registros, os e-mails de confirmação e de senha caem no spam ou são recusados. O provedor de e-mail (D65) mostra os valores exatos ao cadastrar o domínio; use os dele, não os exemplos.

1. **Remetente:** use um subdomínio só para e-mail transacional (ex.: `mail.<domínio>`), para não misturar reputação com e-mails de pessoas da equipe. `EMAIL_FROM` passa a ser algo como `"<marca> <nao-responda@mail.<domínio>>"`.
2. **SPF** (registro TXT no remetente): autoriza os servidores do provedor. Formato: `v=spf1 include:<valor do provedor> -all`. Só um registro SPF por nome.
3. **DKIM** (TXT ou CNAME que o provedor indica): assinatura dos e-mails. Copie exatamente o seletor e a chave mostrados pelo provedor.
4. **DMARC** (TXT em `_dmarc.<domínio>`): comece só observando, com relatórios para um endereço da equipe: `v=DMARC1; p=none; rua=mailto:<endereço de relatórios>`. Depois de duas a quatro semanas sem falhas nos relatórios, suba para `p=quarantine` e, depois, `p=reject`.
5. **Conferência:** o painel do provedor mostra os três como verificados; mande um e-mail de teste para contas de serviços grandes e confira, no cabeçalho, `spf=pass`, `dkim=pass` e `dmarc=pass`.

## Lançamento para o grupo convidado

1. Staging no ar, com o checklist de [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md) cumprido.
2. Em produção, antes de divulgar: Administração → Acesso → **Fechar para convidados** (ADR 0035) e incluir os e-mails do grupo.
3. Criadores entram por convite ou candidatura aprovada (D07), como já funciona.
4. Abertura ao público: desligar o cadastro só para convidados, depois de A1 e A2 resolvidos e com aprovação do fundador.
