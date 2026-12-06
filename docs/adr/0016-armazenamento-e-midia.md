# 0016 — Armazenamento e pipeline de mídia

- Status: aceita
- Data: 2026-12-05

## Contexto

A Fase 2 recebe fotos e vídeos dos criadores (PRODUCT_SPEC §7.2 e §7.3). O fundador definiu:

- **D63:** o armazenamento de produção é o Cloudflare R2. Em desenvolvimento e testes, a escolha foi uma pasta local, sem criar conta agora.
- **D64:** vídeo de até 1 GB, sem conversão. A capa do vídeo é uma imagem escolhida pelo criador.
- **D69:** imagens em JPEG, PNG e WebP. HEIC fica para depois.

## Decisão

**Uma interface de armazenamento (`StorageProvider`) com o mesmo contrato do R2.**

- O navegador nunca recebe uma chave escolhida por ele. A API gera a chave e devolve uma URL de envio assinada e curta (15 minutos). A URL vale para um tipo e um tamanho máximo.
- A chave é aleatória (`originals/<uuid>.<ext>`, variantes em `variants/<uuid>/<tamanho>.webp`) e não contém o id de quem enviou: endereços públicos de avatar e capa não revelam dados internos. O dono fica só no banco.
- A leitura de mídia privada usa uma URL assinada de 5 minutos (§7.3). Avatar, capa e prévia ficam no bucket público, com endereço estável e cache longo.
- **Driver local** (`STORAGE_DRIVER=local`, só nos ambientes local e test):
  - os arquivos ficam em `.storage/`, fora do git;
  - as URLs assinadas usam HMAC-SHA256, com chave derivada do `CSRF_SECRET` e separação de domínio;
  - a API recebe os arquivos em `/v1/storage/local/<token>` e serve o bucket público em `/v1/storage/public/<chave>`.
- O site repassa essas rotas em fluxo, com suporte a intervalo de bytes para avançar vídeo, por uma rota própria (`app/api/v1/storage`). O proxy geral continua limitado a 1 MB.
- A configuração recusa o driver local em staging e produção. O adaptador do R2 entra quando a conta for criada; a CSP do site precisará liberar o domínio do bucket.

**Pipeline em etapas, com estados no banco (`MediaAsset`).**

1. **Pedido de envio:** só criador ativo. A API confere o tipo permitido para a finalidade, o limite de tamanho e a cota, todos vindos de `media.limits`, e grava o arquivo como `PENDING_UPLOAD`.
2. **Conclusão:** a API confere o tamanho real e os primeiros bytes (magic bytes) contra o tipo declarado. Se não conferir, recusa e apaga o arquivo. Se conferir, o arquivo passa a `PROCESSING` e o job entra na fila na mesma transação.
3. **Job `media-process`** (worker, idempotente):
   - calcula o SHA-256 e passa o arquivo pela varredura por hash (`CsamScanProvider`; sandbox até a Fase 6, D67);
   - se houver correspondência: quarentena, arquivo preservado, registro na auditoria e nada apagado (§15.1);
   - imagens: o sharp corrige a orientação e gera as variantes `thumb` (320 px), `medium` (1280 px) e `full` (2560 px) em WebP, **sem nenhum metadado**; o original enviado, que pode ter EXIF ou GPS, é apagado em seguida;
   - vídeos: entregues como foram enviados (D64). A capa é uma imagem que o criador envia como mídia de post e liga ao vídeo (`PostMedia.posterId`); ela segue a mesma regra de acesso do vídeo e só sai junto com ele.
4. **Limpeza diária** (`media-cleanup`, 3h30 de Brasília): envios abandonados em `PENDING_UPLOAD` há mais de 24 horas são apagados.

**O banco também protege as regras.**

- Mídia de post só pode ficar no bucket privado; avatar, capa e prévia só no público e só como imagem.
- `READY` exige tamanho, hash e data de processamento.
- A chave não pode conter `..`.

## Consequências

- Trocar para o R2 é escrever um `R2StorageProvider` (URLs pré-assinadas da API S3 do R2) e configurar o CORS do bucket. Nenhuma regra de negócio muda.
- **Risco aceito no MVP:** sem ffmpeg, metadados dentro de arquivos de vídeo (que podem incluir localização) não são removidos. O editor de post avisa isso sempre que há um vídeo, até a conversão de vídeo existir.
- Um arquivo em quarentena só sai do ar. A fila de moderação da Fase 4 decide o resto.
