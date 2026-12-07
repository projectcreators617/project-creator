# Checklist do lançamento controlado (Fase 6)

O que falta para abrir ao grupo convidado e, depois, ao público. Cada linha diz quem resolve. "Fundador" quer dizer decisão, contratação ou conta externa que só o fundador pode criar; "Dev" é tarefa de código que pode seguir depois da decisão.

## Decisões em aberto (DECISIONS.md)

| Id  | Decisão                                          | Bloqueia                                    | Dono                    |
| --- | ------------------------------------------------ | ------------------------------------------- | ----------------------- |
| D02 | Domínio                                          | Staging, e-mail, HTTPS                      | Fundador, com o cliente |
| D61 | Hospedagem da API, worker e site                 | Staging                                     | Fundador, com o cliente |
| D62 | PostgreSQL gerenciado                            | Staging                                     | Fundador, com o cliente |
| D63 | Conta no Cloudflare R2 (decidido; falta a conta) | Staging (configuração recusa a pasta local) | Fundador, depois Dev    |
| D65 | Provedor de e-mail transacional                  | Staging                                     | Fundador, com o cliente |
| D68 | Orçamento mensal de infraestrutura               | D61, D62, D65                               | Fundador, com o cliente |
| D39 | Provedor de pagamento                            | Cobrança real                               | Fundador                |
| D40 | Questões fiscais com contador                    | Cobrança real                               | Fundador                |
| D66 | Provedor de verificação de identidade            | Produção                                    | Fundador, depois Dev    |
| D73 | Método de verificação de idade (jurídico)        | Abertura ao público (A1)                    | Fundador                |
| D67 | Varredura de CSAM por hash                       | Abertura ao público (A2)                    | Fundador, depois Dev    |
| D70 | Textos legais finais                             | Abertura ao público                         | Fundador (jurídico)     |
| D71 | Encarregado de dados e contato                   | Abertura ao público (M2)                    | Fundador                |
| D72 | Retenção de dados (hoje provisória)              | Abertura ao público                         | Fundador (jurídico)     |
| D01 | Nome definitivo da marca                         | Domínio e textos                            | Fundador                |

## Antes do grupo convidado (staging e depois produção)

- [ ] Decisões D02, D61, D62, D63, D65 e D68 tomadas.
- [ ] Adaptador do R2 implementado e testado (Dev, depois da conta e da autorização para baixar o SDK).
- [ ] Staging no ar seguindo [DEPLOY.md](DEPLOY.md), com segredos próprios.
- [ ] SPF, DKIM e DMARC verificados; e-mail de confirmação chega fora do spam.
- [ ] Monitor externo chamando `/health` e `/ready`, com alerta para a equipe (M1).
- [ ] `ALERT_EMAILS` configurado; alerta de teste recebido.
- [ ] Backup automático do provedor ligado e `pnpm db:backup:verify` rodado no ambiente; retenção definida (B3).
- [ ] Super administrador com 2FA criado; equipe com os papéis certos (Administração → Equipe).
- [ ] Testes operacionais em staging: cadastro, confirmação, login com 2FA, criador convidado, KYC sandbox, plano, post público e exclusivo, checkout sandbox (Pix e cartão), cancelamento, denúncia, moderação, contestação, exclusão de conta e restauração de backup.
- [ ] Cadastro fechado para convidados (Administração → Acesso) e lista do grupo incluída.
- [ ] Aviso de ambiente de teste visível enquanto `PAYMENTS_MODE=sandbox`.

## Antes de cobrar de verdade

- [ ] D39 e D40 decididos; adaptador real do provedor implementado conforme a documentação oficial.
- [ ] Webhook real validado em staging com o ambiente de testes do provedor.
- [ ] Aprovação explícita do fundador para `PAYMENTS_MODE=live` (hoje a configuração recusa sempre).

## Antes de abrir ao público

- [ ] A1: verificação de idade confiável (D73) ligada no cadastro e no acesso a conteúdo.
- [ ] A2: varredura de CSAM por hash (D67) com o adaptador real.
- [ ] Verificação de identidade real (D66), também para conferir as pessoas autorizadas nos posts (ADR 0034).
- [ ] Textos legais finais (D70), encarregado de dados na Política de Privacidade (D71), retenção confirmada (D72).
- [ ] Fluxo de direitos autorais com contranotificação (M3), depois do parecer jurídico.
- [ ] Cadastro aberto (Administração → Acesso → Abrir para todos), com aprovação do fundador.

Em 07/12/2026 o fundador deixou D02, D61, D62, D65 e D68 para depois de conversar com o cliente.

Comparativos para apoiar as decisões: [INFRA_PROVIDERS.md](INFRA_PROVIDERS.md) (D60, D61, D62, D65), [SAFETY_PROVIDERS.md](SAFETY_PROVIDERS.md) (D66, D67, D73) e [PAYMENT_PROVIDERS.md](PAYMENT_PROVIDERS.md) (D39).
