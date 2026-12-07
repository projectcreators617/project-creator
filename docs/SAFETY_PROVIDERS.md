# Verificação de identidade, idade e varredura de CSAM (D66, D73, D67)

Levantamento de 07/12/2026 para as decisões D66, D73 e D67 e para os bloqueadores A1 e A2 do [relatório de segurança](SECURITY_REPORT_PHASE5.md). Fonte: **só páginas oficiais** (texto da lei e do decreto no Planalto, páginas dos provedores), lidas nessa data. Nenhuma conta foi criada e nenhum contato comercial foi feito. **Não é parecer jurídico:** as leituras da lei abaixo servem para o jurídico conferir.

Legenda: ✅ confirmado · ⚠️ parcial ou com restrição · ❌ não oferece · ❓ não encontrado (página recusou o acesso automático ou não traz a informação).

## O que a lei pede (ECA Digital)

Fontes: [Lei 15.211/2025](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/L15211.htm) e o [Decreto 12.880/2026](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/Decreto/D12880.htm), que a regulamenta. A lei vale desde 17/03/2026; o decreto, desde 18/03/2026.

| Ponto                           | Onde                                      | O que diz, em palavras simples                                                                                                                                                                                                                                                                                                              |
| ------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conteúdo impróprio para menores | Lei art. 9                                | Quem oferece conteúdo impróprio para menores de 18 precisa impedir o acesso deles. Pornografia é impróprio por definição (§2).                                                                                                                                                                                                              |
| Autodeclaração                  | Lei art. 9 §1; decreto art. 17 II e 19 II | **Proibida.** A verificação precisa ser confiável e acontecer a cada acesso.                                                                                                                                                                                                                                                                |
| Cadastro de menores             | Lei art. 9 §3                             | Quem oferece pornografia precisa impedir que menores criem conta.                                                                                                                                                                                                                                                                           |
| Prévias                         | Decreto art. 16 §1                        | O bloqueio vale também para prévias, imagens, títulos e legendas.                                                                                                                                                                                                                                                                           |
| Dados da verificação            | Lei art. 13; decreto art. 24 §3           | Só podem ser usados para verificar a idade. Do documento, guarda-se só a idade; imagem ou cópia do documento é apagada logo após a captura.                                                                                                                                                                                                 |
| Contestação                     | Decreto art. 27                           | A pessoa pode contestar a idade estimada.                                                                                                                                                                                                                                                                                                   |
| Métodos aceitos                 | Decreto art. 30 e 49                      | A ANPD vai certificar soluções e definir as etapas. A norma técnica da ANPD ❓ (não encontrada).                                                                                                                                                                                                                                            |
| Abuso sexual infantil           | Lei art. 27; decreto art. 36–39           | Retirar na hora, preservar conteúdo, dados da conta e metadados, e avisar o Centro Nacional de Triagem de Notificações da Polícia Federal. Depois da confirmação de recebimento, apagar o conteúdo e manter os outros dados. Quem já avisa um canal estrangeiro acessível às autoridades brasileiras não precisa repetir o aviso no Brasil. |
| Penalidades                     | Lei art. 35                               | Advertência com até 30 dias para corrigir; multa de até 10% do faturamento no Brasil, limitada a R$ 50 milhões por infração; suspensão; proibição.                                                                                                                                                                                          |

**Pontos para o jurídico conferir com o nosso desenho:**

1. Hoje o cadastro pede só a declaração de 18+ (D73 provisória). Pela leitura acima, isso não basta se houver conteúdo adulto: é exatamente o bloqueador A1.
2. "A cada acesso": o que conta como acesso (cada login, cada sessão, cada post)?
3. Prévias de posts bloqueados (título e trecho, PRODUCT_SPEC) e páginas públicas de perfil: o decreto inclui títulos e legendas no bloqueio. Se o perfil tiver conteúdo adulto, a prévia talvez precise ficar atrás da verificação.
4. O endereço do Centro Nacional de Triagem e os prazos do aviso dependem de ato do Ministério da Justiça ❓ (não encontrado).

## Verificação de identidade (D66)

O criador já passa por KYC no simulador (`SandboxKycProvider`). O adaptador real entra depois da escolha.

| Critério               | Sumsub                                          | Veriff                                                          | unico | idwall | Onfido (Entrust) |
| ---------------------- | ----------------------------------------------- | --------------------------------------------------------------- | ----- | ------ | ---------------- |
| Documentos brasileiros | ❓                                              | ⚠️ "230+ países"; Brasil não citado                             | ❓    | ❓     | ❓               |
| Prova de vida          | ✅ no plano básico                              | ✅ (certificada iBeta)                                          | ❓    | ❓     | ❓               |
| Conferência de CPF     | ❓                                              | ⚠️ consulta de número fiscal só no Enterprise; Brasil ❓        | ❓    | ❓     | ❓               |
| Produto de idade       | ❓                                              | ✅ validação por documento e estimativa por selfie (Enterprise) | ❓    | ❓     | ❓               |
| Preço publicado        | ✅ US$ 1,35 por verificação, mínimo US$ 149/mês | ✅ US$ 0,80 por verificação, mínimo US$ 49/mês                  | ❓    | ❓     | ❓               |
| Teste grátis           | ✅ 14 dias, 50 verificações                     | ❓                                                              | ❓    | ❓     | ❓               |
| Dados no Brasil / LGPD | ❓                                              | ❓ (cita GDPR, SOC 2, ISO 27001)                                | ❓    | ❓     | ❓               |

unico, idwall e Onfido recusaram a leitura automática das páginas; precisam ser consultados direto (comercial). A página da Veriff mostrou o aviso "não disponível na sua localização": confirmar se atende contas do Brasil.

## Varredura de CSAM por hash (D67)

| Ferramenta                           | Como funciona                                                                  | Custo e acesso                                                   | Observação                                                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Microsoft PhotoDNA Cloud Service     | API: envia a imagem, recebe se bate com hash conhecido                         | ✅ grátis para organização aprovada por verificação de terceiros | Só imagem (vídeo ❓). Pedido em myphotodna.microsoftmoderator.com.                                                                                              |
| Google (CSAI Match e Content Safety) | CSAI Match: hash de vídeo. Content Safety: classificador de imagem/vídeo novos | ✅ grátis para organização qualificada; critérios ❓             | Complementa o PhotoDNA (vídeo e conteúdo inédito).                                                                                                              |
| Cloudflare CSAM Scanning Tool        | Confere o que passa pelo cache da Cloudflare com listas como a do NCMEC        | ❓ custo; liga no painel                                         | ⚠️ Só vê conteúdo servido pelo cache: a mídia exclusiva sai do R2 por link assinado e talvez não passe por ele. Avisa por e-mail; quem denuncia é a plataforma. |
| Thorn Safer                          | ❓                                                                             | ❓                                                               | Página recusou a leitura automática.                                                                                                                            |

**Leitura:** o caminho que as páginas confirmam é o PhotoDNA para imagens, com pedido de aprovação da organização (precisa de empresa constituída). Para vídeo, o CSAI Match do Google. As duas exigem cadastro e aprovação: só o fundador pode pedir. A ferramenta da Cloudflare ajuda, mas não cobre a mídia privada que é o principal risco. O código já tem a interface e o simulador; o adaptador entra depois da aprovação.

## Riscos

- Sem método de idade aceito pela ANPD publicado, qualquer escolha agora pode precisar mudar.
- O decreto manda apagar a imagem do documento logo após a captura. Na escolha do provedor de KYC, conferir por quanto tempo ele guarda as imagens (a Veriff fala em 3 a 6 meses no plano padrão).
- Preços em dólar e por verificação: com mínimo mensal, o custo existe mesmo sem cadastro.
