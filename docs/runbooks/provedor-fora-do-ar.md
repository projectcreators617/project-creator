# Provedor fora do ar

Algum serviço externo não responde: pagamento, e-mail, armazenamento de arquivos ou verificação de identidade (KYC). Hoje todos rodam em modo sandbox ou local; os provedores reais dependem de decisões do fundador (D39 e outras).

## Sintomas e efeito por provedor

| Provedor      | O que o usuário vê                                   | O que o sistema faz sozinho                                                                        |
| ------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Pagamento     | Erro ao assinar; renovação não cobra                 | Checkout falha sem cobrar; renovações e reembolsos ficam na fila e repetem com espera progressiva. |
| E-mail        | Não chega confirmação, recuperação de senha ou aviso | `email-send` repete até 6 vezes com espera progressiva; depois vai para Jobs com falha.            |
| Armazenamento | Upload falha; mídia não abre                         | Upload devolve erro; `media-process` repete e depois vai para Jobs com falha.                      |
| KYC           | Criador não consegue enviar a verificação            | A candidatura fica pendente; nada é aprovado sem resposta do provedor.                             |

## Confirmar

1. Página de status pública do provedor e e-mail de aviso dele.
2. Logs da API e do worker filtrando pelo nome da fila ou do módulo, nos últimos 30 minutos: erros de tempo esgotado ou 5xx do provedor.
3. Administração → Jobs com falha: a fila do provedor cresce?

## Conter

- **Pagamento:** se o provedor recusar tudo, pause novas assinaturas desligando o recurso nas configurações, se houver chave para isso; senão, aviso no site **(depende da hospedagem)**. Não troque de provedor durante o incidente.
- **E-mail:** nada a fazer na hora: a fila guarda. Avise o suporte que confirmações vão atrasar.
- Nunca repita cobranças à mão: a idempotência e a fila já repetem sem duplicar.

## Corrigir

Quando o provedor voltar:

1. A fila retoma sozinha. Acompanhe Jobs com falha até zerar o acúmulo.
2. O que passou do limite de tentativas fica em Jobs com falha: **Reenviar** um a um depois de ler o erro.
3. Pagamento: rode **Conferir agora** na conciliação para alinhar o que mudou no provedor durante a queda.

## Depois

- Registre a duração, quantos jobs foram para falha e se algum usuário ficou sem acesso que já tinha pago (isso não deve acontecer: o acesso só muda por evento confirmado).
