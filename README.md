# Noel Mágico

MVP para uma loja de experiências natalinas personalizadas. Checkout Pix e fluxo de vídeo personalizado estão implementados localmente, mas **não estão prontos para produção**. A operação depende da migration nova, worker Node persistente, Cloudinary e autorização explícita ElevenLabs.

## Arquitetura desta entrega

- React 19, TypeScript, Vite e React Router para uma aplicação web responsiva.
- Catálogo e preços em `src/data/products.ts`.
- Vídeos demonstrativos locais da landing page em `public/videos/`; não são arquivos personalizados finais.
- Componentes compartilhados em `src/components/`.
- Páginas e fluxos em `src/pages/`.
- Painel administrativo em `src/pages/AdminPage.tsx` e `src/pages/AdminStudio.tsx`; autenticação server-side em `server/index.mjs`.
- Senha administrativa verificada por hash scrypt; cookie HttpOnly/SameSite Strict; sessão em memória expira em duas horas.
- Há quatro migrations PostgreSQL, APIs server-side, upload Cloudinary assinado e worker FFmpeg. Nenhuma migration foi aplicada ao Supabase remoto.
- O checkout usa Pix da SyncPay no servidor; client secret fica fora do navegador. A confirmação usa callback individual e consulta autenticada da transação; cadastro global de webhook HMAC é opcional.
- Supabase REST rejeita as chaves atuais com HTTP 401. Testes Cloudinary anteriores passaram para categorias genéricas; teste ampliado por categoria aguarda rotação das credenciais expostas.
- Vídeos demonstrativos locais não são arquivos personalizados finais. Vídeo final usa cenas reais configuradas no admin e renderização FFmpeg.
- Personalização fica em memória antes do checkout; cobrança e confirmação salvam pedido no Supabase. Produção automática exige worker ativo.
- Checkout guarda Pix, status e chave idempotente em `sessionStorage`, para recuperar a cobrança após atualizar a página; servidor revalida status antes de exibir Pix ou confirmação.

### Estrutura

```text
src/
  App.tsx
  App.css
  index.css
  types.ts
  components/SiteLayout.tsx
  data/products.ts
  pages/AdminPage.tsx
  pages/AdminStudio.tsx
  pages/StorePages.tsx
server/
  index.mjs
  platform.mjs
  media.mjs
  supabase.mjs
  voice.mjs
worker/
  index.mjs
  render.mjs
  retention.mjs
supabase/migrations/
  20261125000100_platform_schema.sql
  20261125000200_admin_production_studio.sql
  20261201000100_syncpay_store_checkout.sql
  20261205000100_personalized_video_fulfillment.sql
scripts/
  create-admin-hash.mjs
  test-admin-auth.mjs
  test-render.mjs
  test-cloudinary.mjs
  test-voice.mjs
  test-syncpay.mjs
.env.example
```

## Fluxo do cliente

1. Início → catálogo → página do produto.
2. Personalização com nome, detalhes opcionais e confirmação de adulto responsável.
3. Prévia ilustrativa local no navegador; não é um resultado personalizado nem usa IA.
4. Checkout Pix SyncPay registra pedido. Após confirmação real, worker online tenta fila; sem worker ou modelo publicado, admin pode enviar MP4 manual.
5. `/pedido/:codigo` acompanha pagamento e produção na sessão privada da compra; `/pedidos` guarda atalhos neste dispositivo.
6. `/admin` exige credenciais server-side; “Vídeos Personalizados” revisa pedidos, áudios e MP4 antes de liberar download.

Atualizar a página limpa a personalização ainda não enviada. Após gerar cobrança, dados do pedido ficam no Supabase e o status Pix permanece em `sessionStorage`. A aprovação administrativa libera download privado; status só chega a 100% depois da aprovação.

## Dependências

- `react`, `react-dom`: interface.
- `react-router-dom`: navegação entre páginas.
- `lucide-react`: ícones.
- `@supabase/supabase-js`: acesso server-side ao PostgreSQL do Supabase.
- `cloudinary`: uploads e downloads autorizados.
- `qrcode`: gera QR Code Pix localmente no navegador.
- `busboy`, `file-type`: parsing e validação de uploads.
- `vite`, `typescript`: desenvolvimento e compilação.
- `concurrently`: inicia Vite e API localmente.

## Executar localmente

Requer Node.js 20.19+ ou 22.12+ e npm.

```powershell
cd "$HOME\Desktop\noel-magico"
npm install
Copy-Item .env.example .env
npm run admin:hash
# Cole a linha ADMIN_PASSWORD_HASH gerada em .env e defina ADMIN_EMAIL.
npm run dev
```

O script pede senha sem mostrá-la. Não há mínimo de caracteres; use uma senha forte. Não existe usuário ou senha padrão.

Validar tipos e build:

```powershell
npm run build
npm run lint
npm run test:admin-auth
npm run test:render
npm run test:voice
npm run test:cloudinary
npm run test:syncpay
```

`test:render` cria clipes locais temporários e valida MP4 1080 × 1920, áudio, texto, foto, marca-d'água, transição e remoção do áudio original. Remove todos os arquivos ao terminar.

`test:voice` valida templates de texto e garante que a configuração sem autorização não chama ElevenLabs.

`test:syncpay` usa `fetch` simulado; valida a cobrança e a assinatura HMAC do webhook sem chamadas externas, cobrança real ou gravação no Supabase. O endpoint completo ainda exige teste integrado em ambiente isolado.

`test:cloudinary` cobre referência privada, vídeo-base privado, áudio fixo, música, áudio personalizado, demonstração pública, prévia privada e vídeo final privado. Valida metadados, acesso sem assinatura, download autorizado e exclusão. Usa quota Cloudinary; não chama IA nem ElevenLabs. Execute somente após rotacionar as credenciais expostas.

## Configuração e implantação

Segredos ficam apenas no `.env` do servidor, ignorado pelo Git. Nunca use prefixo `VITE_` para credenciais. Defina `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` e `SUPABASE_SECRET_KEY` do mesmo projeto; não cole chaves em chat ou documentação.

Para testar login local, configure `ADMIN_EMAIL` e `ADMIN_PASSWORD_HASH` em `.env`; `npm run dev` inicia web e API. Para servir a build e a API no mesmo host, execute `npm run build` e `npm start`.

Em produção, configure `NODE_ENV=production`, `PORT`, `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH` e `PUBLIC_ORIGIN` com a origem HTTPS exata. Cookie exige HTTPS. Sessões usam assinatura stateless, expiram após 2 horas e funcionam entre instâncias; trocar `ADMIN_PASSWORD_HASH` invalida sessões existentes. Rate limits de login ficam em memória.

Para configurar SyncPay, guarde `SYNCPAY_CLIENT_ID` e `SYNCPAY_CLIENT_SECRET` somente no `.env` do servidor. Defina `PUBLIC_ORIGIN` com a origem HTTPS exata. Cada cobrança envia `webhook_url` individual; o callback antigo não é confiável por si só, então o servidor consulta a transação autenticada na API e confere referência, descrição, moeda e valor. Não é necessário cadastrar webhook no painel nem definir `SYNCPAY_WEBHOOK_SECRET`. Aplique `supabase/migrations/20261201000100_syncpay_store_checkout.sql` após as migrations anteriores. Teste em ambiente isolado; depois habilite `SYNCPAY_ENABLED=true`.

O checkout gera Pix e registra confirmação. Não habilite vendas até aplicar e validar migrations, preparar worker persistente, Cloudinary, revisão manual, política de reembolso, atendimento e revisão jurídica. Experiências que exigem foto permanecem bloqueadas porque o formulário atual não envia arquivos.

Não publique a build em host estático isolado: o login depende da API. As fotografias ilustrativas ficam em `public/images/`; fontes do Google carregam externamente. Confirme licenças e autoria antes de produção.

Isso **não ativa vendas**. Antes de vender, alinhe as chaves Supabase, aplique e valide migrations, teste callbacks individuais e consulta autenticada, mantenha worker persistente, configure Cloudinary, autorize ElevenLabs explicitamente e revise consentimento e retenção. Não libere arquivo final antes da confirmação do pagamento e aprovação administrativa.

## Estado das funcionalidades

| Funcionalidade | Estado |
| --- | --- |
| Landing page, catálogo, filtros, preços e páginas de produto | Implementado na interface |
| Formulário dinâmico, prévia local e navegação | Implementado; prévia é ilustrativa e personalização persiste ao criar pedido |
| Como funciona e FAQ honesto | Implementado na interface |
| Acompanhamento do vídeo por código | Implementado com cookie privado da sessão de compra |
| Login administrativo `/admin` | Implementado no servidor; credenciais via `.env`, sem senha padrão |
| Vídeos Personalizados: pedidos, áudios, envio manual, aprovação e download | Interface e APIs implementadas; uso remoto aguarda migration, credenciais e mídia real |
| Consentimento de adulto e textos informativos de privacidade | Interface implementada; revisão jurídica pendente |
| Migration PostgreSQL inicial, tabelas, constraints, RLS e RPCs | Implementada; validação anterior em PostgreSQL temporário; **não aplicada no Supabase real** |
| Migration aditiva do estúdio e cenas de demonstração | Implementada; não aplicada nem validada em PostgreSQL local nesta etapa |
| Conexão Supabase | Implementada no servidor; **bloqueada** porque URL e chaves atuais não combinam (HTTP 401) |
| Cloudinary | Categorias, URLs privadas/públicas e exclusão implementadas; testes anteriores cobriram imagem, vídeo e áudio genéricos; cobertura ampliada aguarda rotação de credenciais |
| API catálogo, sessões visitante, pedidos, modelos, cenas, mídia e status | Implementada no servidor; uso real bloqueado até corrigir Supabase e publicar modelo válido |
| Worker PostgreSQL, FFmpeg e voz Begonsi | Implementado em processo separado; render local validado; produção real exige worker online e autorização ElevenLabs |
| Revisão e download privado do vídeo pago | Implementados; 100% e download liberam somente após aprovação administrativa |
| Gerenciamento visual de modelos, cenas, mídia, vozes, personagens, pedidos, fila e custos | Interface e APIs administrativas implementadas; leitura/escrita remota pendente |
| Checkout Pix SyncPay com callback por cobrança | Implementado; exige credenciais, migration aplicada e API de status válida |
| Voz Begonsi | `zJ72ys7tsUtDi2rbhNPg` / `eleven_v4`; geração exige credenciais e dois opt-ins explícitos |
| Analytics, auditoria administrativa e CAPTCHA | Pendentes |
| Catálogo público da loja | Segue usando `src/data/products.ts`; produtos no banco são rascunhos e imagens atuais ainda são locais |

## Manutenção e recuperação

- Atualize os produtos e preços em `src/data/products.ts`.
- Rode `npm run build` após alterações e antes de publicar.
- Preserve o código-fonte e o lockfile (`package-lock.json`) em controle de versão.
- Para recuperar uma instalação local, mantenha o lockfile e rode `npm ci`.
- Faça backup PostgreSQL pelo fluxo de backup do projeto Supabase e preserve migrations versionadas.
- Use Cloudinary backups/restore ou export controlado; sincronize metadados com PostgreSQL antes de restaurar arquivos.
- Se a publicação falhar, volte ao último artefato `dist/` válido. Migration remota ainda não foi aplicada; nenhum pedido real existe.

## Infraestrutura implementada

### Supabase e migration

`supabase/migrations/20261125000100_platform_schema.sql` cria perfis, catálogo, personagens, vozes, templates versionados, cenas, biblioteca de mídia, pedidos, personalizações, fila, pagamentos, custos e configurações.

`supabase/migrations/20261125000200_admin_production_studio.sql` adiciona configurações de renderização e tipos de cena, preserva cenas já configuradas, completa os seis slots Casa do Papai Noel e corrige duplicação de versões.

`supabase/migrations/20261201000100_syncpay_store_checkout.sql` cria pedidos da loja e aplica eventos SyncPay assinados de forma idempotente. Migration ainda não aplicada no Supabase real.

`supabase/migrations/20261205000100_personalized_video_fulfillment.sql` vincula pagamentos a pedidos de geração, adiciona estados de produção, sementes Begonsi e modelo rascunho, fila de reprocessamento e RPCs de aprovação. Migration ainda não aplicada nem validada em PostgreSQL local.

A migration também inclui RLS, índices, constraints, cinco modelos rascunho, seis placeholders de oito segundos no primeiro modelo, reserva atômica de jobs, criação idempotente de pedido, orçamento e métricas administrativas.

Os sete produtos existentes em `src/data/products.ts` foram copiados para o seed como rascunhos. Capas continuam referenciando imagens locais; migração dessas capas para Cloudinary segue pendente.

Valide as três variáveis Supabase antes de aplicar qualquer migration:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` — ou `SUPABASE_SERVICE_ROLE_KEY`

Todas devem pertencer ao mesmo projeto. As chaves atuais retornaram HTTP 401. Credenciais foram expostas numa saída de diagnóstico; revogue e substitua as chaves Supabase e Cloudinary antes de retomar testes remotos.

Não cole essas variáveis em chat. Atualize-as no `.env` local usando credenciais copiadas do mesmo projeto Supabase. Depois instale a CLI oficial, vincule o projeto correto e aplique migrations versionadas:

```powershell
supabase login
supabase link --project-ref <project-ref>
supabase migration list
supabase db push
```

Confirme projeto e diff antes de aceitar prompts de migration. Não rode `db reset` no projeto remoto. Após aplicar, valide tabelas, índices, relacionamentos, seeds e políticas RLS no Dashboard SQL Editor. Nenhuma migration foi aplicada no Supabase real.

### Cloudinary

O serviço central está em `server/media.mjs`. Ele valida assinatura de arquivo, limite de tamanho, dimensões e duração; organiza public IDs aleatórios; consulta metadados; gera links privados temporários e exclui assets.

Capas, demonstrações e marketing usam entrega pública. Fotos, cenas-base, áudios, prévias, miniaturas e arquivos finais usam entrega `authenticated`. Downloads privados passam pelo backend e links expiram em até 15 minutos.

O modo de pastas anteriormente consultado retornou `dynamic`. Confirme após rotacionar credenciais e defina `CLOUDINARY_FOLDER_MODE=dynamic` no `.env`. O serviço separa `asset_folder` de public IDs; nunca inclui nome, e-mail ou outro dado pessoal no caminho.

### API administrativa e visitante

As rotas ficam sob `/api` e usam a sessão administrativa já existente. Não há escrita direta do navegador no Supabase.

- `GET /api/catalog`: produtos e templates publicados.
- `POST /api/uploads/photo`: upload privado com sessão visitante e expiração curta.
- `POST /api/orders`: cria pedido, personalização e job via RPC; exige consentimento, idempotency key, orçamento e geração habilitada.
- `POST /api/checkout/pix`: cria cobrança Pix SyncPay; valida valor no servidor e salva pedido no Supabase.
- `GET /api/checkout/orders/:publicId`: consulta pagamento e produção, limitado à sessão que criou o pedido.
- `POST /api/checkout/orders/:publicId/retry`: reenvia pedido pago à fila somente quando worker está online.
- `GET /api/checkout/orders/:publicId/video` e `/download`: servem vídeo privado apenas após aprovação e sessão autenticada.
- `POST /api/webhooks/syncpay`: valida HMAC, janela de cinco minutos, valor e moeda; processa eventos idempotentes.
- `GET /api/orders/:publicId/status`: progresso e estágio real, limitado à sessão dona.
- `GET /api/orders/:publicId/preview`: link temporário da prévia privada.
- `GET /api/orders/:publicId/download`: libera arquivo final somente após pagamento confirmado no banco.
- `GET /api/admin/platform/status`, `/dashboard`, `/orders`, `/products`, `/templates`, `/media` e `/settings`: endpoints protegidos.
- `/api/admin/platform/characters`, `/voices`, `/queue` e `/costs`: cadastro e consultas administrativas protegidas.
- `/api/admin/platform/templates/:id/scenes`, `/reorder-scenes`, `/publish`, `/duplicate`: editor e versionamento server-side.
- `/api/admin/platform/templates/:id/preview`: storyboard no navegador com links privados temporários; não é render FFmpeg.
- `/api/admin/platform/media/sign` e `/complete`: upload direto assinado ao Cloudinary; segredos permanecem no servidor.
- `/api/admin/platform/store-orders/:code/media`, `/retry` e `/approve`: revisão, retry, mídia privada e liberação administrativa.

Checkout SyncPay exige `SYNCPAY_ENABLED=true`, credenciais válidas, Supabase funcional e domínio HTTPS. Cada cobrança envia `webhook_url`; callback é confirmado consultando a transação pela API. Pagamento confirmado vincula pedido e tenta enfileirar vídeo se worker estiver online. A fila exige template publicado com quatro cenas prontas; ausência de worker ou template mantém pedido para revisão manual.

### Worker e FFmpeg

Execute `npm run worker` em terminal separado ou processo/container dedicado. Worker usa PostgreSQL como fila e não renderiza em requisição HTTP.

Configure `FFMPEG_PATH`, `FFPROBE_PATH`, `WORKER_CONCURRENCY`, `WORKER_LEASE_SECONDS`, `WORKER_TEMP_DIR` e `WORKER_FONT_PATH`. Instale FFmpeg com filtros `drawtext`, `overlay` e encoder H.264 no host.

O renderizador usa argumentos de processo sem shell, arquivo temporário para textos, verifica duração de fala, mistura narração e áudio original, permite remover áudio original, configura deslocamento, proporção, volumes, transições, posições e marca-d'água, gera miniatura e remove workspace ao terminar. Prévia recebe marca-d'água; arquivo final exige job `final` e pagamento `paid` verificado novamente pelo worker.

O worker implementa heartbeat, reserva com `SKIP LOCKED`, leases, retentativas, progresso persistido, cancelamento por estado de job e limpeza de dados vencidos. Retry reexecuta montagem; renderização parcial não sobrevive à perda do diretório local.

### Voz e dados de crianças

O adaptador ElevenLabs fica em `server/voice.mjs`; a chave nunca sai do servidor. A geração aceita somente Begonsi, Voice ID `zJ72ys7tsUtDi2rbhNPg`, modelo `eleven_v4`. Geração só ocorre se `ELEVENLABS_ENABLED=true` e `PAID_GENERATION_AUTHORIZED=true`. Ambos permanecem falsos no `.env.example`.

Testes usam áudio local criado por FFmpeg, não ElevenLabs. Worker chama o provider apenas após pagamento, template publicado, voice ativa e autorização explícita; áudios gerados persistem para evitar nova cobrança em retry.

Pedidos registram consentimento e versão do texto. Visitor cookie é aleatório, `HttpOnly`, `SameSite=Strict` e armazenado no banco somente como hash. RLS limita pedidos de contas ao próprio `user_id`; visitante consulta apenas pelo backend com hash de sessão.

Limpeza remove personalizações e mídia após expiração, e verifica referências antes de excluir Cloudinary. Política inicial: prévias/saídas não pagas configuráveis; arquivo pago por 30 dias. Exclusão imediata de áudio após processamento segue pendente. Revisão jurídica LGPD e política pública ainda são necessárias.

## Bloqueios e resultados validados

- `npm run build`: passou após divisão sob demanda; chunk principal ficou em aproximadamente 454 kB e sem aviso de 500 kB.
- `npm run lint`: passou sem avisos após refatorar carregamento administrativo.
- `npm run test:admin-auth`: passou; inclui proteção do status administrativo e confirma ausência de campos secretos na resposta.
- `npm run test:render`: passou com dois clipes temporários, áudio, texto dinâmico, foto, marca-d'água, fade, remoção do áudio original, miniatura e saída 1080 × 1920.
- `npm run test:voice`: validação local confirma que a chamada paga fica bloqueada sem os dois opt-ins.
- `npm run test:syncpay`: passou com `fetch` simulado; chamadas de pagamento reais: zero.
- `npm run test:cloudinary`: testes anteriores passaram para imagem, vídeo e áudio genéricos. Teste ampliado por categoria está implementado, mas não foi executado após a exposição de credenciais.
- Migration 20261205000100 ainda aguarda validação num PostgreSQL descartável. `psql` não está instalado e Docker Engine está indisponível neste ambiente.
- Conexão real Supabase, migration remota, RLS remoto, ordem remota, fila em worker real e pagamento continuam não validados.
- Nenhuma chamada paga de IA ou voz ocorreu. Limpeza Cloudinary do teste por categoria ainda não pode ser confirmada.
- Cloudinary usa quota de armazenamento e tráfego da conta; custo depende do plano. Não foi possível validar faturamento da conta.

## Próximo passo para implantação

1. Revogue as chaves Supabase e Cloudinary expostas; salve novos valores apenas no `.env` local.
2. Valide URL/chaves Supabase do mesmo projeto com consultas somente de leitura.
3. Inspecione schema remoto antes de aplicar migration. Use `supabase login`, `supabase link --project-ref <project-ref>`, `supabase migration list` e `supabase db push`; não rode `db reset` remoto.
4. Confirme Cloudinary em modo de pastas `dynamic`; rode testes temporários por categoria e confirme exclusão.
5. Cadastre personagem e referências privadas; associe voz ativa sem habilitar geração paga.
6. Envie quatro vídeos-base reais para as cenas semeadas de 10 segundos; configure narração Begonsi ou MP3 privado e publique somente após revisão.
7. Aplique a migration SyncPay e valide callback por cobrança, consulta autenticada e idempotência com `npm run test:syncpay`; não crie cobrança real para este teste.
8. Teste Supabase → fila → Cloudinary → FFmpeg → prévia privada → saída final privada num ambiente isolado.
9. Faça backup PostgreSQL e confirme recuperação de mídia no Cloudinary antes do lançamento.
