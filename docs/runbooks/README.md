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

## Regras durante um incidente

- Nada de comando destrutivo (`migrate reset`, `DROP`, apagar arquivos, `push --force`) sem o fundador.
- Nunca ativar `PAYMENTS_MODE=live` para "testar" uma correção.
- Tudo o que for feito vai para a linha do tempo do incidente, com horário.
- Evidência primeiro: copie logs e registros antes de mudar qualquer coisa.
