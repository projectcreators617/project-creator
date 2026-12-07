# Plano de resposta a incidentes

Atende ao PRODUCT_SPEC §13 ("plano de resposta a incidentes, incluindo comunicação de incidente de dados pessoais conforme a LGPD").

## Papéis

| Papel                      | Quem (MVP)              | Faz                                                                   |
| -------------------------- | ----------------------- | --------------------------------------------------------------------- |
| Responsável pelo incidente | Fundador                | Decide, autoriza ações destrutivas e comunicações externas.           |
| Execução técnica           | Quem estiver de plantão | Confirma, contém, corrige e mantém a linha do tempo.                  |
| Encarregado (DPO)          | A definir pelo fundador | Avalia risco aos titulares e conduz a comunicação à ANPD e titulares. |
| Jurídico                   | A contratar             | Confere prazos legais e textos antes de enviar.                       |

## Gravidade

| Nível  | Exemplos                                                                                         | Resposta                  |
| ------ | ------------------------------------------------------------------------------------------------ | ------------------------- |
| **S1** | Vazamento de dados pessoais ou de segredo; dinheiro errado no ledger; conteúdo de abuso infantil | Imediata, a qualquer hora |
| **S2** | Site ou API fora do ar; pagamentos não confirmam; repasses falhando                              | Em até 1 hora             |
| **S3** | Recurso degradado com contorno (e-mail atrasado, mídia lenta)                                    | No mesmo dia útil         |
| **S4** | Defeito sem impacto em dados ou dinheiro                                                         | Fila normal de correções  |

Na dúvida, suba um nível.

## Fluxo

1. **Abrir:** registre o incidente (data, hora, quem percebeu, sintoma) num documento só para ele.
2. **Classificar:** escolha S1–S4. Se houver dado pessoal envolvido, chame o encarregado já.
3. **Conter:** use o runbook do caso. Prefira desligar um recurso (configuração) a mexer em dados.
4. **Preservar evidência:** exporte logs, registros de auditoria e eventos de webhook do período antes de corrigir.
5. **Corrigir:** com teste que reproduza o problema quando for defeito de código.
6. **Comunicar:** conforme a seção abaixo.
7. **Encerrar:** relatório em até 5 dias úteis: linha do tempo, causa, impacto (quantas pessoas, quanto dinheiro), o que muda para não repetir. Ações viram tarefas.

## Incidente com dados pessoais (LGPD)

A LGPD (art. 48) exige comunicar à ANPD e aos titulares o incidente que possa acarretar risco ou dano relevante. O regulamento da ANPD (Resolução CD/ANPD nº 15/2024) fixa prazo de **3 dias úteis** a partir do conhecimento de que o incidente afetou dados pessoais. **Confirme prazos e formulário vigentes com o jurídico antes de enviar.**

Avaliação (encarregado, registrada no documento do incidente):

- Quais dados (lembrar os sensíveis daqui: documentos de KYC, CPF/CNPJ, dados de recebimento, data de nascimento, conteúdo adulto assinado).
- Quantos titulares, se há menores, se os dados estavam cifrados (§13: KYC, CPF/CNPJ, recebimento e 2FA são cifrados na aplicação; a chave fica fora do banco).
- Se o risco é relevante: sem a chave, dado cifrado vazado reduz o risco, mas não o elimina.

Comunicação aos titulares: linguagem simples, o que aconteceu, quais dados, o que fizemos, o que a pessoa deve fazer (ex.: trocar a senha) e o contato do encarregado. Os avisos usam o e-mail da plataforma; a lista de afetados vem de consulta no banco, registrada no incidente.

**Mesmo sem comunicação obrigatória, o incidente fica registrado** (a ANPD pode pedir o registro).

## Comunicação externa

- Só o fundador autoriza texto público (redes, página de status, imprensa).
- Criadores afetados em repasses recebem aviso direto, com valores e prazo.
- Nunca citar nomes de usuários, valores individuais ou detalhes que facilitem novo ataque.
