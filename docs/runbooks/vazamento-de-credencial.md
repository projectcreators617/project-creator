# Vazamento de credencial

Um segredo foi exposto: num commit, num log, numa captura de tela, numa conversa ou num computador perdido. Gravidade **S1**. Trate como vazado mesmo sem prova de uso.

## Primeiros 15 minutos

1. **Troque o segredo primeiro, investigue depois.** Use a tabela abaixo.
2. Se foi para o GitHub: trocar o segredo é o que resolve. Reescrever o histórico do repositório **só com autorização do fundador** e não substitui a troca.
3. Abra o incidente ([resposta a incidentes](resposta-a-incidentes.md)) e anote quando o segredo ficou exposto e onde.

## Como trocar cada segredo

| Segredo                                           | Troca                                                                                                                        | Efeito colateral                                                                                       |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Senha do banco (`DATABASE_URL`)                   | Nova senha no PostgreSQL, atualizar a variável e reiniciar API e worker **(depende da hospedagem)**.                         | Alguns segundos fora do ar.                                                                            |
| `CSRF_SECRET`                                     | Gerar novo valor aleatório, atualizar a variável e reiniciar a API.                                                          | Formulários abertos falham uma vez; recarregar resolve.                                                |
| `DATA_ENCRYPTION_KEYS`                            | Ver **Rotação da chave de dados** abaixo.                                                                                    | Nenhum para o usuário.                                                                                 |
| Segredo do webhook de pagamento                   | Trocar no painel do provedor e na variável, ao mesmo tempo.                                                                  | Avisos no intervalo são rejeitados; a conciliação aplica depois ([webhook parado](webhook-parado.md)). |
| Chaves de provedores (e-mail, armazenamento, KYC) | Gerar nova chave no painel do provedor, atualizar a variável, reiniciar, **revogar** a antiga.                               | Nenhum se feito nessa ordem.                                                                           |
| Senha ou sessão de uma conta administrativa       | **Administração → Usuários:** suspender a conta (encerra as sessões). A pessoa troca a senha e o 2FA antes de ser reativada. | A pessoa fica sem acesso até a reativação.                                                             |
| Token do GitHub (`projectcreators617`)            | Revogar em Settings → Developer settings e gerar outro.                                                                      | Integrações com o token antigo param.                                                                  |

### Rotação da chave de dados

1. Gere uma chave nova de 32 bytes em base64 e acrescente em `DATA_ENCRYPTION_KEYS` com versão maior (ex.: `1:<antiga>,2:<nova>`).
2. Mude `DATA_ENCRYPTION_ACTIVE_KEY_VERSION` para a nova e reinicie API e worker. A partir daqui, tudo que for gravado usa a nova.
3. Rode `pnpm --filter @pc/api reencrypt --dry-run` para ver quantos registros faltam e depois `pnpm --filter @pc/api reencrypt`. Ele recifra o segredo do 2FA e o documento e a chave Pix dos dados de recebimento. O banco só aceita essa troca se a versão da chave subir.
4. Espere a fila de e-mails esvaziar (os jobs pendentes guardam o conteúdo cifrado).
5. Rode o `--dry-run` de novo: precisa dar zero. Só então tire a chave antiga de `DATA_ENCRYPTION_KEYS` e reinicie.

Valores locais (`pnpm setup:env`) nunca são usados em outro ambiente; vazamento só de valor local exige trocar o local e conferir que não foi reaproveitado.

## Investigar

- Auditoria (Administração → Auditoria): ações fora do padrão desde o momento da exposição, por ator, IP e horário.
- Logs da API: acessos com a credencial vazada, se ela for de conta ou chave identificável.
- Banco: consultas fora do normal **(depende da hospedagem: logs do PostgreSQL)**.

## Depois

- Se houve acesso a dados pessoais, siga a seção LGPD do plano de incidentes.
- O CI já roda varredura de segredos (gitleaks); registre por que ela não pegou, se o vazamento foi por commit.
