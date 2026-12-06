# 0018 — Verificação de identidade do criador (sandbox)

- Status: aceita
- Data: 2026-12-06

## Contexto

Conteúdo exclusivo exige identidade verificada (§15.1) e criador com KYC pendente não aparece na descoberta (§8). O provedor real ainda não foi contratado (D66): até lá, nada pode depender de conta externa, e produção não pode subir com verificação simulada.

## Decisão

**Provedor atrás de uma interface (`KycProvider`).**

- `KYC_PROVIDER` só aceita `sandbox` por enquanto, e a configuração recusa `sandbox` com `APP_ENV=production`. O provedor real entra como nova implementação, depois de confirmada a documentação oficial dele.
- O provedor devolve uma referência e, opcionalmente, um endereço para o criador enviar documentos. O sandbox não tem página externa.

**O resultado é aplicado em um único ponto (`applyKycDecision`).**

- Recebe provedor, referência e resultado; é o mesmo caminho que o webhook do provedor real vai usar.
- Idempotente: só a primeira decisão de uma verificação em andamento vale (atualização condicionada a `PENDING`).
- Aprovada: grava `kycApprovedAt` e leva o perfil de `ONBOARDING` para `ACTIVE`. Suspenso ou encerrado não muda.
- Recusada: guarda o motivo, que o criador vê no painel. Ele pode iniciar outra verificação.
- Os dois casos ficam na auditoria (ator `SYSTEM`) e enviam e-mail ao criador, na mesma transação.

**Uma verificação em andamento por criador**, garantida por índice único parcial no banco (`WHERE status = 'PENDING'`). Clique repetido devolve a verificação existente.

**Simulador só no sandbox.** `POST /me/creator/kyc/sandbox-decision` deixa o próprio criador escolher o resultado; fora do sandbox a rota responde 404. A tela mostra o simulador num cartão identificado como ambiente de teste, dizendo que nenhum documento é enviado.

## Consequências

- Nenhum documento é coletado nem guardado nesta fase. Quando o provedor real entrar, os documentos ficam com ele; a plataforma guarda só referência, situação e motivo.
- Se a verificação for desfeita no futuro (`kycApprovedAt` volta a vazio), posts exclusivos agendados voltam a rascunho (ADR 0017).
- Perfil `ACTIVE` passa a ser o critério da busca (T7).
