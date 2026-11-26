# Noel Mágico

MVP para uma loja de experiências natalinas personalizadas. Tem login administrativo e infraestrutura server-side em construção, mas **não está pronto para produção**. Supabase configurado no ambiente não corresponde às chaves; pedidos, pagamentos e entregas seguem bloqueados.

## Arquitetura desta entrega

- React 19, TypeScript, Vite e React Router para uma aplicação web responsiva.
- Catálogo e preços em `src/data/products.ts`.
- Componentes compartilhados em `src/components/`.
- Páginas e fluxos em `src/pages/`.
- Painel administrativo em `src/pages/AdminPage.tsx`; autenticação server-side em `server/index.mjs`.
- Senha administrativa verificada por hash scrypt; cookie HttpOnly/SameSite Strict; sessão em memória expira em duas horas.
- Há migration PostgreSQL, APIs server-side, serviço Cloudinary e worker FFmpeg. Migration ainda não foi aplicada ao projeto Supabase.
- Supabase REST rejeita as chaves atuais com HTTP 401. Cloudinary autenticou e passou testes temporários de upload, download autorizado e exclusão.
- A loja e a prévia atual continuam locais; não representam geração personalizada real.
- Estado de personalização somente em memória, dentro da sessão do navegador.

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
scripts/
  create-admin-hash.mjs
  test-admin-auth.mjs
  test-render.mjs
  test-cloudinary.mjs
.env.example
```

## Fluxo do cliente

1. Início → catálogo → página do produto.
2. Personalização com nome, detalhes opcionais e confirmação de adulto responsável.
3. Prévia ilustrativa local no navegador; não é um resultado personalizado nem usa IA.
4. Checkout informativo, bloqueado até configuração do pagamento.
5. Meus pedidos oferece busca visual por e-mail ou número, mas não consulta dados reais.
6. `/admin` exige credenciais configuradas no servidor; métricas e dados operacionais ainda não estão conectados.

Atualizar a página limpa os dados preenchidos. Fotografias não são enviadas. Nenhum dado de criança é persistido.

## Dependências

- `react`, `react-dom`: interface.
- `react-router-dom`: navegação entre páginas.
- `lucide-react`: ícones.
- `@supabase/supabase-js`: acesso server-side ao PostgreSQL do Supabase.
- `cloudinary`: uploads e downloads autorizados.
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
npm run test:cloudinary
```

`test:render` cria clipes locais temporários e valida MP4 1080 × 1920, áudio, texto, foto, marca-d'água e transição. Remove todos os arquivos ao terminar.

`test:cloudinary` faz upload temporário privado de imagem, vídeo e áudio. Valida metadados, bloqueio de URL sem assinatura e download autorizado. Exclui os assets ao terminar. Usa quota da conta Cloudinary; não chama IA nem ElevenLabs.

## Configuração e implantação

Segredos ficam apenas no `.env` do servidor, ignorado pelo Git. Nunca use prefixo `VITE_` para credenciais. Defina `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` e `SUPABASE_SECRET_KEY` do mesmo projeto; não cole chaves em chat ou documentação.

Para testar login local, configure `ADMIN_EMAIL` e `ADMIN_PASSWORD_HASH` em `.env`; `npm run dev` inicia web e API. Para servir a build e a API no mesmo host, execute `npm run build` e `npm start`.

Em produção, configure `NODE_ENV=production`, `PORT`, `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH` e `PUBLIC_ORIGIN` com a origem HTTPS exata. Cookie exige HTTPS. Sessão administrativa e rate limits ficam em memória e reinicializações encerram sessões; múltiplas instâncias exigem armazenamento compartilhado.

Não publique a build em host estático isolado: o login depende da API. As fotografias ilustrativas ficam em `public/images/`; fontes do Google carregam externamente. Confirme licenças e autoria antes de produção.

Isso **não ativa vendas**. Antes de vender, alinhe as chaves Supabase, aplique e valide migration real, configure pagamento com webhook autenticado, conecte as telas administrativas, revise consentimento e retenção, e complete testes ponta a ponta. Não libere arquivo final antes da confirmação do pagamento no servidor.

## Estado das funcionalidades

| Funcionalidade | Estado |
| --- | --- |
| Landing page, catálogo, filtros, preços e páginas de produto | Implementado na interface |
| Formulário dinâmico, prévia local e navegação | Implementado; prévia é ilustrativa e dados não persistem |
| Como funciona e FAQ honesto | Implementado na interface |
| Busca de pedidos por e-mail ou número | Interface implementada; consulta não conectada |
| Login administrativo `/admin` | Implementado no servidor; credenciais via `.env`, sem senha padrão |
| Painel: visão geral, pedidos, preços, clientes, rastreamento, produção e configurações | Interface existente; métricas tentam API real; listas e editor visual ainda não conectados |
| Consentimento de adulto e textos informativos de privacidade | Interface implementada; revisão jurídica pendente |
| Migration PostgreSQL, tabelas, constraints, RLS e RPCs | Implementadas; aplicadas e testadas em PostgreSQL temporário; **não aplicadas no Supabase real** |
| Conexão Supabase | Implementada no servidor; **bloqueada** porque URL e chaves atuais não combinam (HTTP 401) |
| Cloudinary | Upload, metadados, URLs autenticadas e exclusão implementados; três formatos validados com assets temporários excluídos |
| API catálogo, sessões visitante, pedidos, modelos, cenas, mídia e status | Implementada no servidor; uso real bloqueado até corrigir Supabase e publicar modelo válido |
| Worker PostgreSQL e FFmpeg | Implementado em processo separado; render local validado; worker real aguarda Supabase, assets e cenas publicadas |
| Prévia privada com marca-d'água e download final pago | Controle backend implementado; nenhuma entrega final testada; pagamento ainda sem provedor |
| Gerenciamento visual de modelos, cenas, mídia e pedidos | API administrativa preparada; interface CRUD ainda pendente |
| Checkout e webhook | Bloqueados; Mercado Pago não integrado |
| Voz | Adaptador ElevenLabs preparado; geração exige credenciais e dois opt-ins explícitos; sem geração paga nos testes |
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

A migration também inclui RLS, índices, constraints, cinco modelos rascunho, seis placeholders de oito segundos no primeiro modelo, reserva atômica de jobs, criação idempotente de pedido, orçamento e métricas administrativas.

Os sete produtos existentes em `src/data/products.ts` foram copiados para o seed como rascunhos. Capas continuam referenciando imagens locais; migração dessas capas para Cloudinary segue pendente.

Valide as três variáveis Supabase localmente antes de aplicar qualquer migration:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` — ou `SUPABASE_SERVICE_ROLE_KEY`

Todas devem pertencer ao mesmo projeto. As chaves atuais têm papéis `anon` e `service_role`, mas os emissores não correspondem à URL. REST retorna HTTP 401.

Não cole essas variáveis em chat. Atualize-as no `.env` local usando credenciais copiadas do mesmo projeto Supabase. Depois instale a CLI oficial, vincule o projeto correto e aplique migrations versionadas:

```powershell
supabase login
supabase link --project-ref <project-ref>
supabase db push
```

Confirme projeto e diff antes de aceitar prompts de migration. Não rode `db reset` no projeto remoto. A migration ainda não foi aplicada no Supabase real.

### Cloudinary

O serviço central está em `server/media.mjs`. Ele valida assinatura de arquivo, limite de tamanho, dimensões e duração; organiza public IDs aleatórios; consulta metadados; gera links privados temporários e exclui assets.

Capas, demonstrações e marketing usam entrega pública. Fotos, cenas-base, áudios, prévias, miniaturas e arquivos finais usam entrega `authenticated`. Downloads privados passam pelo backend e links expiram em até 15 minutos.

O modo de pastas da conta atual foi consultado e retornou `dynamic`. Defina `CLOUDINARY_FOLDER_MODE=dynamic` no `.env`. O serviço separa `asset_folder` de public IDs; nunca inclui nome, e-mail ou outro dado pessoal no caminho.

### API administrativa e visitante

As rotas ficam sob `/api` e usam a sessão administrativa já existente. Não há escrita direta do navegador no Supabase.

- `GET /api/catalog`: produtos e templates publicados.
- `POST /api/uploads/photo`: upload privado com sessão visitante e expiração curta.
- `POST /api/orders`: cria pedido, personalização e job via RPC; exige consentimento, idempotency key, orçamento e geração habilitada.
- `GET /api/orders/:publicId/status`: progresso e estágio real, limitado à sessão dona.
- `GET /api/orders/:publicId/preview`: link temporário da prévia privada.
- `GET /api/orders/:publicId/download`: libera arquivo final somente após pagamento confirmado no banco.
- `GET /api/admin/platform/status`, `/dashboard`, `/orders`, `/products`, `/templates`, `/media` e `/settings`: endpoints protegidos.
- `/api/admin/platform/templates/:id/scenes`, `/reorder-scenes`, `/publish`, `/duplicate`: editor e versionamento server-side.

O checkout e a geração começam desabilitados. O endpoint de configurações não permite ativá-los enquanto pagamento e produção não forem validados. Não existe webhook de pagamento; nenhum arquivo final pode ser produzido pelo fluxo atual.

### Worker e FFmpeg

Execute `npm run worker` em terminal separado ou processo/container dedicado. Worker usa PostgreSQL como fila e não renderiza em requisição HTTP.

Configure `FFMPEG_PATH`, `FFPROBE_PATH`, `WORKER_CONCURRENCY`, `WORKER_LEASE_SECONDS`, `WORKER_TEMP_DIR` e `WORKER_FONT_PATH`. Instale FFmpeg com filtros `drawtext`, `overlay` e encoder H.264 no host.

O renderizador usa argumentos de processo sem shell, arquivo temporário para textos, verifica duração de fala, normaliza áudio, evita ampliar artificialmente a fonte, gera miniatura e remove workspace ao terminar. Prévia recebe marca-d'água; arquivo final exige job `final` e pagamento `paid` verificado novamente pelo worker.

O worker implementa heartbeat, reserva com `SKIP LOCKED`, leases, retentativas, progresso persistido, cancelamento por estado de job e limpeza de dados vencidos. Retry reexecuta montagem; renderização parcial não sobrevive à perda do diretório local.

### Voz e dados de crianças

O adaptador ElevenLabs fica em `server/voice.mjs`; a chave nunca sai do servidor. Geração só ocorre se `ELEVENLABS_ENABLED=true` e `PAID_GENERATION_AUTHORIZED=true`. Ambos permanecem falsos no `.env.example`.

Testes usam áudio local criado por FFmpeg, não ElevenLabs. Voz personalizada ainda não está conectada ao worker e exige revisão de orçamento, consentimento e limite de caracteres.

Pedidos registram consentimento e versão do texto. Visitor cookie é aleatório, `HttpOnly`, `SameSite=Strict` e armazenado no banco somente como hash. RLS limita pedidos de contas ao próprio `user_id`; visitante consulta apenas pelo backend com hash de sessão.

Limpeza remove personalizações e mídia após expiração, e verifica referências antes de excluir Cloudinary. Política inicial: prévias/saídas não pagas configuráveis; arquivo pago por 30 dias. Exclusão imediata de áudio após processamento segue pendente. Revisão jurídica LGPD e política pública ainda são necessárias.

## Bloqueios e resultados validados

- `npm run build`: passou. Vite ainda alerta bundle JavaScript acima de 500 kB.
- `npm run lint`: passou sem avisos.
- `npm run test:admin-auth`: passou; inclui proteção do status administrativo e confirma ausência de campos secretos na resposta.
- `npm run test:render`: passou com dois clipes temporários, áudio, texto dinâmico, foto, marca-d'água, fade, miniatura e saída 1080 × 1920.
- `npm run test:cloudinary`: passou para imagem, vídeo e áudio; metadados, URL não assinada negada, URL temporária autorizada e exclusão confirmada.
- Migration foi aplicada a PostgreSQL WASM descartável para validar seed, constraints, idempotência, limite diário, claim de fila, versionamento, dashboard e isolamento RLS.
- Conexão real Supabase, migration remota, RLS remoto, ordem remota, fila em worker real e pagamento continuam não validados.
- Todos os assets e renders de teste foram removidos. Nenhuma chamada paga de IA ou voz ocorreu.
- Cloudinary usa quota de armazenamento e tráfego da conta; custo depende do plano. Não foi possível validar faturamento da conta.

## Próximo passo para implantação

1. Substitua localmente URL e chaves Supabase por valores do mesmo projeto; não envie valores pelo chat.
2. Valide status e conexão somente de leitura. Aplique migration e teste RLS no projeto correto.
3. Confirme Cloudinary em modo de pastas `dynamic`; mantenha chaves apenas no servidor.
4. Cadastre e valide primeiro vídeo-base e cenas como rascunho; publique modelo e produto somente após teste local.
5. Configure provider de pagamento, assinatura de webhook, limites e retenção antes de habilitar checkout.
6. Conecte telas de catálogo, pedidos e editor às APIs administrativas; teste visitante e autorização em produção isolada.
7. Faça backup PostgreSQL e confirme recuperação de mídia no Cloudinary antes do lançamento.
