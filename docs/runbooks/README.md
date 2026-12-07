# Runbooks

Passo a passo para os problemas previstos no PRODUCT_SPEC §18. Cada runbook segue a mesma ordem: **sintomas → confirmar → conter → corrigir → depois**.

| Runbook                                               | Quando usar                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| [Resposta a incidentes](resposta-a-incidentes.md)     | Qualquer incidente: papéis, gravidade, comunicação, LGPD.     |
| [Webhook parado](webhook-parado.md)                   | Pagamentos não confirmam, avisos do provedor não chegam.      |
| [Provedor fora do ar](provedor-fora-do-ar.md)         | Pagamento, e-mail, armazenamento ou KYC sem responder.        |
| [Restaurar backup](restaurar-backup.md)               | Perda ou corrupção de dados no banco.                         |
| [Conteúdo ilegal detectado](conteudo-ilegal.md)       | Abuso infantil, conteúdo sem consentimento, crime em post.    |
| [Vazamento de credencial](vazamento-de-credencial.md) | Segredo, chave ou senha exposto (repositório, log, conversa). |

## Antes de existir produção

A hospedagem, o Sentry e o canal de alertas ainda não foram contratados (exigem autorização do fundador). Os passos usam o que o código já oferece: `/health` e `/ready`, logs estruturados com `requestId`, auditoria, Administração → Jobs com falha, conciliação e as configurações em `PlatformSetting`. Onde um passo depende da infraestrutura, ele diz **(depende da hospedagem)**.

## Alertas

O job `ops-alerts` (a cada 10 minutos) manda e-mail para `ALERT_EMAILS` quando algo passa do limite em `alerts.parameters`. Cada alerta sai uma vez por janela e fica registrado em `OpsAlert`.

| Alerta                  | Dispara quando (padrão provisório)                       | Runbook                                         |
| ----------------------- | -------------------------------------------------------- | ----------------------------------------------- |
| `webhook_rejected`      | 5 avisos de pagamento recusados por assinatura em 60 min | [Webhook parado](webhook-parado.md)             |
| `webhook_stuck`         | Aviso recebido e não processado há mais de 15 min        | [Webhook parado](webhook-parado.md)             |
| `failed_jobs`           | 5 jobs esgotaram as tentativas em 60 min                 | [Provedor fora do ar](provedor-fora-do-ar.md)   |
| `reconciliation_issues` | Divergência ou alerta de antifraude novo na conciliação  | Administração → Financeiro                      |
| `payout_failed`         | Repasse com falha                                        | Administração → Financeiro → Repasses           |
| `chargebacks`           | 3 contestações no cartão em 24 horas                     | Administração → Financeiro                      |
| `critical_reports`      | 3 denúncias de prioridade crítica em 60 min              | [Conteúdo ilegal detectado](conteudo-ilegal.md) |

**Fora do job (depende da hospedagem):** API fora do ar e taxa de erros 5xx precisam de um monitor externo que chame `/health` e `/ready` e leia os logs. Sem ele, uma API parada não avisa ninguém.

## Regras durante um incidente

- Nada de comando destrutivo (`migrate reset`, `DROP`, apagar arquivos, `push --force`) sem o fundador.
- Nunca ativar `PAYMENTS_MODE=live` para "testar" uma correção.
- Tudo o que for feito vai para a linha do tempo do incidente, com horário.
- Evidência primeiro: copie logs e registros antes de mudar qualquer coisa.
