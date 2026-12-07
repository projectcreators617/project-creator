# Comparativo de hospedagem, banco e e-mail (D60, D61, D62, D65)

Levantamento de 07/12/2026 para as decisões D60, D61, D62 e D65 (PRODUCT_SPEC §21). Fonte: **só páginas oficiais de preço e documentação** de cada provedor, lidas nessa data. Nenhuma conta foi criada e nenhum contato comercial foi feito. Preços em dólar, como aparecem nas páginas, sem impostos nem câmbio.

Legenda: ✅ confirmado · ⚠️ parcial ou com restrição · ❌ não oferece · ❓ não encontrado na documentação oficial lida.

O que o sistema precisa (ver [DEPLOY.md](DEPLOY.md)): um processo web (API, Fastify), um processo sem porta sempre ligado (worker com pg-boss), o site Next.js e um PostgreSQL 17 com `pg_trgm`, `unaccent` e gatilhos PL/pgSQL próprios. API, worker e banco devem ficar na mesma região: cada requisição faz várias consultas.

## Hospedagem da API e do worker (D61)

| Critério                             | Railway                                                                               | Render                                                            | Fly.io                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Região em São Paulo                  | ❌ (EUA, Holanda, Singapura)                                                          | ❌ (Oregon, Ohio, Virgínia, Frankfurt, Singapura)                 | ✅ `gru`                                                                                                  |
| Processo sem porta (worker)          | ✅ (sempre ligado a partir do Hobby)                                                  | ✅ "Background workers" em todos os planos                        | ✅                                                                                                        |
| Custo mínimo para API + worker       | Hobby US$ 5/mês com US$ 5 de uso incluído; memória US$ 10/GB/mês, CPU US$ 20/vCPU/mês | US$ 0 de plano + 2 × US$ 7 (512 MB) = US$ 14/mês                  | Sem mensalidade; 2 × US$ 3,69 (512 MB) ≈ US$ 7,38/mês + tráfego (preço de `gru` ❓; valor lido é dos EUA) |
| Plano indicado para produção         | Pro US$ 20/mês por workspace ("para produção")                                        | Hobby é "para projetos pessoais"; Pro US$ 25/mês + uso            | Pago por uso; plano grátis só para organização pessoal                                                    |
| Checagem de saúde e deploy sem queda | ❓                                                                                    | ✅ os dois, mais comando antes do deploy (útil para `db:migrate`) | ❓                                                                                                        |
| Segredos e variáveis                 | ❓                                                                                    | ✅ variáveis e arquivos secretos                                  | ❓                                                                                                        |
| PostgreSQL gerenciado próprio        | ✅                                                                                    | ✅ a partir de US$ 6/mês                                          | ✅ a partir de US$ 4/mês                                                                                  |
| Regra sobre conteúdo adulto          | ❓ (termos de uso não lidos)                                                          | ❓                                                                | ❓                                                                                                        |

## Hospedagem do site (D60, hoje provisória: Vercel)

| Critério                    | Vercel                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| Região em São Paulo         | ✅ `gru1` (sa-east-1); funções usam `iad1` (EUA) por padrão: precisa configurar                 |
| Custo                       | Hobby US$ 0 (não compra uso extra e pode ser pausado ao passar do limite); Pro US$ 20/mês + uso |
| Uso comercial no Hobby      | ⚠️ não achei proibição explícita; a página de preços diz que o Pro é feito para empresas        |
| Regra sobre conteúdo adulto | ❓ (termos de uso não lidos)                                                                    |

## PostgreSQL gerenciado (D62)

| Critério                         | Neon                                                                                                | Supabase                                                                            | AWS RDS                                          | Railway Postgres                                                 |
| -------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------- |
| Região em São Paulo              | ✅ `aws-sa-east-1`                                                                                  | ✅ `sa-east-1` (não muda depois de criado)                                          | ❓ (tabela da página não carregou)               | ❌                                                               |
| PostgreSQL 17                    | ✅                                                                                                  | ⚠️ há guia de atualização para o 17; lista de versões ❓                            | ❓                                               | ❓                                                               |
| `pg_trgm` e `unaccent`           | ✅ os dois no 17                                                                                    | ❓ (diz "mais de 50 extensões", sem lista lida)                                     | ❓                                               | ⚠️ diz que traz os módulos do PostgreSQL; nomes ❓               |
| Gatilhos e funções PL/pgSQL      | ✅ (PL/pgSQL instalado; sem login de superusuário)                                                  | ✅ (papel `postgres` administra; não é superusuário)                                | ❓                                               | ❓                                                               |
| Backup no plano pago mais barato | ✅ histórico de até 7 dias com restauração a qualquer ponto                                         | ⚠️ diário, guardado 7 dias; restauração a qualquer ponto é adicional de US$ 100/mês | ✅ a qualquer ponto dentro da retenção escolhida | ⚠️ diário 6 dias, semanal, mensal; ponto no tempo por ~4 semanas |
| Preço de entrada                 | Launch: sem mínimo; US$ 0,106/hora de computação e US$ 0,35/GB/mês (exemplo da página: ~US$ 15/mês) | Pro US$ 25/mês com 8 GB e uma instância Micro (1 GB)                                | ❓ (12 meses grátis para conta nova)             | Dentro do uso do Railway                                         |
| Pool de conexões                 | ✅ em todos os planos                                                                               | ✅ (Micro: 200)                                                                     | ❓                                               | ✅ PgBouncer adicional                                           |

## E-mail transacional (D65)

O sistema já envia por SMTP comum (nodemailer); qualquer um abaixo serve sem código novo, só configuração.

| Critério                        | Resend                                        | Amazon SES                                                                                              | Postmark                                    | Brevo                              |
| ------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------- |
| SMTP com TLS                    | ✅ `smtp.resend.com`, 465 ou 587              | ✅ `email-smtp.sa-east-1.amazonaws.com`, TLS obrigatório                                                | ✅ `smtp.postmarkapp.com`, 587 com STARTTLS | ⚠️ porta 465; servidor ❓          |
| Envio a partir de São Paulo     | ✅ `sa-east-1` (dados da conta ficam nos EUA) | ✅ `sa-east-1`                                                                                          | ❓                                          | ❓                                 |
| Grátis                          | 3.000/mês, no máximo 100 por dia              | ❌ (crédito de US$ 200 para conta AWS nova)                                                             | 100/mês                                     | ❓ (página de preços não carregou) |
| Primeiro plano pago             | Pro US$ 20/mês, 50.000                        | US$ 0,10 por 1.000, sem mínimo                                                                          | US$ 15/mês, 10.000                          | ❓                                 |
| SPF, DKIM e DMARC               | ✅ em todos os planos                         | ✅ DKIM documentado; guia de SPF/DMARC não lido                                                         | ✅                                          | ❓                                 |
| Aviso de devolução e reclamação | ✅ webhook                                    | ⚠️ via SNS (não lido)                                                                                   | ✅ webhook                                  | ✅ webhook                         |
| Liberação antes de produção     | ❓                                            | ⚠️ começa em sandbox (só destinatários verificados, 200/dia); pedido de produção respondido em até 96 h | ❓                                          | ❓                                 |
| Regra sobre conteúdo adulto     | ❓ (política de uso não lida)                 | ❓                                                                                                      | ❓                                          | ❓                                 |

## Leitura

- **Só a Fly.io tem região em São Paulo** entre as hospedagens de container comparadas. Railway e Render deixariam API e worker nos EUA ou na Europa; com banco em São Paulo, cada consulta atravessaria o continente. Railway e Render só fazem sentido com o banco na mesma região deles.
- **Banco:** Neon e Supabase têm São Paulo. O Neon é o único com `pg_trgm` e `unaccent` confirmados para o PostgreSQL 17 e já inclui restauração a qualquer ponto em 7 dias no plano de entrada. No Supabase isso custa US$ 100/mês a mais.
- **Combinação mais barata com tudo em São Paulo** (pelas páginas lidas): API e worker na Fly.io (`gru`), banco no Neon (`aws-sa-east-1`), e-mail no Amazon SES ou no Resend (`sa-east-1`), site na Vercel com função em `gru1`. Ordem de grandeza: menos de US$ 50/mês no começo, sem contar R2 e domínio. Isso **não é decisão**: depende do orçamento (D68) e da leitura dos termos de uso.
- **Site na Vercel e API em outro provedor:** hoje a API fica em rede interna e só o site a alcança (ADR 0012). Com provedores diferentes, a API precisa de endereço público. Antes do staging, decidir como restringir esse acesso (por exemplo, um segredo compartilhado entre site e API, ou site e API no mesmo provedor). É tarefa de código que segue depois da escolha.
- **Resend grátis** limita a 100 e-mails por dia: dá para o staging, não para o lançamento.

## Riscos e o que falta confirmar

- **Termos de uso sobre conteúdo adulto não foram lidos** em nenhum provedor. Se a plataforma aceitar conteúdo adulto, isso precisa ser conferido por escrito antes de contratar (o mesmo cuidado do comparativo de pagamentos, onde a Stripe proíbe adulto).
- Preço da Fly.io em `gru` não aparece na página lida; os valores são dos EUA.
- Preços e região da AWS RDS não carregaram; ela ficou sem comparação real.
- Amazon SES começa em sandbox: pedir a liberação com antecedência de pelo menos quatro dias.
- Pagar em dólar expõe o custo ao câmbio; nenhum provedor lido cobra em real.
