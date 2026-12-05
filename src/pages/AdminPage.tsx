import { lazy, Suspense, useEffect, useState, type ComponentType, type FormEvent } from 'react'
import {
  Activity, ArrowLeft, ArrowRight, ArrowUpRight, Clapperboard, CircleDollarSign,
  Clock3, Cog, CreditCard, HardDrive, LayoutDashboard, LockKeyhole, Mic2, Package,
  Settings, ShieldAlert, ShoppingBag, Users, type LucideProps,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatPrice, products } from '../data/products'

type AdminSection = 'overview' | 'orders' | 'catalog' | 'customers' | 'tracking' | 'production' | 'payments' | 'settings' | 'characters' | 'voices' | 'media' | 'templates' | 'costs' | 'videos'
type AdminIcon = ComponentType<LucideProps>
const AdminStudio = lazy(() => import('./AdminStudio').then((module) => ({ default: module.AdminStudio })))
type PlatformStatus = {
  supabase: { configured: boolean; publishableConfigured?: boolean; keysHaveExpectedRoles?: boolean; projectMatches: boolean | null; databaseReady?: boolean }
  cloudinary: boolean
  elevenlabsCredentials: boolean
  voiceGeneration: string
  checkout: string
  renderWorkerOnline?: boolean
  videoFulfillmentReady?: boolean
}
type DashboardMetrics = {
  orders: number
  paid_orders: number
  revenue_cents: number
  previews_completed: number
  preview_purchase_rate: number
  pending_jobs: number
  failed_jobs: number
  estimated_cost_usd: number
  storage_bytes: number
}
type StoreOrder = {
  public_id: string
  product_name: string
  amount_cents: number
  payment_status: string
  syncpay_reference_id: string | null
  customer_email: string | null
  personalization: Record<string, string | number | null>
  created_at: string
}

const navigation: { id: AdminSection; label: string; icon: AdminIcon }[] = [
  { id: 'overview', label: 'Visão geral', icon: LayoutDashboard },
  { id: 'catalog', label: 'Produtos e preços', icon: Package },
  { id: 'characters', label: 'Personagens', icon: Users },
  { id: 'voices', label: 'Vozes', icon: Mic2 },
  { id: 'media', label: 'Biblioteca de mídia', icon: HardDrive },
  { id: 'templates', label: 'Modelos e cenas', icon: Clapperboard },
  { id: 'videos', label: 'Vídeos Personalizados', icon: Clapperboard },
  { id: 'production', label: 'Fila de produção', icon: Cog },
  { id: 'orders', label: 'Pedidos', icon: ShoppingBag },
  { id: 'costs', label: 'Custos', icon: CircleDollarSign },
  { id: 'customers', label: 'Clientes', icon: Users },
  { id: 'tracking', label: 'Rastreamento', icon: Activity },
  { id: 'payments', label: 'Pagamentos', icon: CreditCard },
  { id: 'settings', label: 'Configurações', icon: Settings },
]

const pageTitles: Record<AdminSection, string> = {
  overview: 'Visão geral',
  orders: 'Pedidos',
  catalog: 'Produtos e preços',
  characters: 'Personagens',
  voices: 'Voz oficial',
  media: 'Biblioteca de mídia',
  templates: 'Modelos e cenas',
  videos: 'Vídeos Personalizados',
  costs: 'Custos de produção',
  customers: 'Clientes',
  tracking: 'Rastreamento',
  production: 'Fila de produção',
  payments: 'Pagamentos e custos',
  settings: 'Configurações',
}

export function AdminPage() {
  const [auth, setAuth] = useState<'loading' | 'login' | 'authenticated'>('loading')
  const [configured, setConfigured] = useState(false)
  const [authEmail, setAuthEmail] = useState('')
  const [authError, setAuthError] = useState('')
  const [serverUnavailable, setServerUnavailable] = useState(false)

  useEffect(() => {
    let active = true
    fetch('/api/admin/session', { credentials: 'same-origin' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Servidor de autenticação indisponível.')
        return response.json() as Promise<{ configured: boolean; authenticated: boolean; email: string | null }>
      })
      .then((session) => {
        if (!active) return
        setConfigured(session.configured)
        setAuthEmail(session.email ?? '')
        setAuth(session.authenticated ? 'authenticated' : 'login')
      })
      .catch(() => {
        if (!active) return
        setServerUnavailable(true)
        setAuthError('Não foi possível conectar ao servidor de autenticação.')
        setAuth('login')
      })

    return () => { active = false }
  }, [])

  if (auth === 'loading') return <div className="admin-loading"><span className="loading-spinner" /> Verificando acesso seguro…</div>
  if (auth !== 'authenticated') return <AdminLogin configured={configured} serverUnavailable={serverUnavailable} initialError={authError} onAuthenticated={(email) => { setAuthEmail(email); setAuth('authenticated'); setAuthError('') }} />
  return <AdminDashboard email={authEmail} onLogout={() => { setAuth('login'); setAuthEmail('') }} />
}

function AdminLogin({ configured, serverUnavailable, initialError, onAuthenticated }: { configured: boolean; serverUnavailable: boolean; initialError: string; onAuthenticated: (email: string) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email, password }),
      })
      const result = await response.json() as { email?: string; error?: string }
      if (!response.ok) throw new Error(result.error ?? 'Não foi possível autenticar.')
      setPassword('')
      onAuthenticated(result.email ?? email)
    } catch (submitError) {
      setPassword('')
      setError(submitError instanceof Error ? submitError.message : 'Não foi possível autenticar.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="admin-login-page"><section className="admin-login-card"><div className="admin-login-art"><img src="/images/red-ornaments.jpg" alt="Enfeites natalinos em uma árvore" /><div className="admin-login-art-copy"><span>NOEL MÁGICO</span><h1>Central de<br /><em>operação.</em></h1><p>Acesso reservado à equipe.</p></div></div><div className="admin-login-form-wrap"><Link to="/" className="admin-login-brand"><span className="brand-mark"><span>✦</span></span><span>noel<span>mágico</span></span></Link><span className="eyebrow">ÁREA RESTRITA</span><h2>Entre no painel</h2><p className="admin-login-intro">Use suas credenciais administrativas para continuar.</p>{serverUnavailable && <div className="admin-login-notice error" role="alert"><ShieldAlert size={17} /><span>{error}</span></div>}{!serverUnavailable && !configured && <div className="admin-login-notice" role="status"><LockKeyhole size={17} /><span>Login seguro ainda não configurado. Defina `ADMIN_EMAIL` e `ADMIN_PASSWORD_HASH` no servidor.</span></div>}{configured && error && <div className="admin-login-notice error" role="alert"><ShieldAlert size={17} /><span>{error}</span></div>}<form className="admin-login-form" onSubmit={submit}><label>E-mail administrativo<input type="email" autoComplete="username" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@seudominio.com" /></label><label>Senha<input type="password" autoComplete="current-password" required maxLength={256} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Sua senha administrativa" /></label><button className="button button-green" type="submit" disabled={!configured || busy}>{busy ? 'Verificando…' : 'Entrar no painel'} <ArrowRight size={16} /></button></form><Link to="/" className="admin-login-back"><ArrowLeft size={14} /> Voltar à loja</Link><p className="admin-login-security"><LockKeyhole size={13} /> Sessões expiram após 2 horas. A senha não é armazenada no navegador.</p></div></section></main>
}

function AdminDashboard({ email, onLogout }: { email: string; onLogout: () => void }) {
  const [section, setSection] = useState<AdminSection>('overview')
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [platform, setPlatform] = useState<PlatformStatus | null>(null)
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null)

  useEffect(() => {
    let active = true
    fetch('/api/admin/platform/status', { credentials: 'same-origin' })
      .then(async (response) => response.ok ? response.json() as Promise<PlatformStatus> : null)
      .then((status) => { if (active && status) setPlatform(status) })
      .catch(() => undefined)
    fetch('/api/admin/platform/dashboard', { credentials: 'same-origin' })
      .then(async (response) => response.ok ? response.json() as Promise<DashboardMetrics> : null)
      .then((data) => { if (active && data) setMetrics(data) })
      .catch(() => undefined)
    return () => { active = false }
  }, [])

  const integrationMessage = getIntegrationMessage(platform, metrics)

  const logout = async () => {
    setLoggingOut(true)
    setLogoutError('')
    try {
      const response = await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' })
      if (!response.ok) throw new Error('Não foi possível encerrar a sessão.')
      onLogout()
    } catch {
      setLogoutError('Não foi possível encerrar a sessão. Tente novamente.')
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Link to="/" className="admin-brand"><span className="brand-mark"><span>✦</span></span><span>noel<span>mágico</span><small>central de operação</small></span></Link>
        <div className="admin-nav-label">GERENCIAMENTO</div>
        <nav className="admin-nav" aria-label="Seções do painel">
          {navigation.map(({ id, label, icon: Icon }) => <button key={id} type="button" className={section === id ? 'admin-nav-item active' : 'admin-nav-item'} onClick={() => setSection(id)}><Icon size={17} /><span>{label}</span>{id === 'catalog' && <span className="admin-nav-count">{products.length}</span>}</button>)}
        </nav>
        <div className="admin-sidebar-status"><span className={platform?.supabase.databaseReady ? 'online-dot' : 'offline-dot'} /><div><b>Sessão protegida</b><span>{platform?.supabase.databaseReady ? 'Supabase conectado' : 'Verificando integração'}</span></div></div>
        <Link className="admin-back-link" to="/"><ArrowLeft size={15} /> Voltar ao site</Link>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar"><div><span className="eyebrow">NOEL MÁGICO · ADMINISTRAÇÃO</span><h1>{pageTitles[section]}</h1></div><div className="admin-top-actions"><span className="admin-top-status"><span className={platform?.supabase.databaseReady ? 'online-dot' : 'offline-dot'} /> {platform?.supabase.databaseReady ? 'Supabase conectado' : 'Integração operacional pendente'}</span><button type="button" className="admin-logout" onClick={logout} disabled={loggingOut}>{loggingOut ? 'Saindo…' : `Sair · ${email}`} <ArrowLeft size={14} /></button></div></header>
        {logoutError && <div className="admin-login-notice error" role="alert">{logoutError}</div>}
         <div className="admin-security-alert" role="status"><ShieldAlert size={21} /><div><b>{!platform ? 'Verificando integrações…' : platform.checkout === 'syncpay_pix' ? 'Checkout Pix habilitado; resultado só libera após revisão administrativa.' : 'Checkout Pix indisponível; confira configuração SyncPay e acesso ao banco.'}</b><p>{integrationMessage}</p></div></div>
        {section === 'overview' && <OverviewSection onOpen={setSection} metrics={metrics} />}
        {section === 'catalog' && <CatalogSection />}
         {['orders', 'characters', 'voices', 'media', 'templates', 'production', 'costs', 'videos'].includes(section)
           && <Suspense fallback={<div className="admin-loading"><span className="loading-spinner" /> Carregando área administrativa…</div>}>
             <AdminStudio section={section as 'orders' | 'characters' | 'voices' | 'media' | 'templates' | 'production' | 'costs' | 'videos'} />
          </Suspense>}
        {section === 'customers' && <EmptySection icon={Users} title="Cadastro de clientes não disponível" copy="O checkout salva e-mail e personalização nos pedidos. Consulte esses dados somente na área protegida de pagamentos." />}
        {section === 'tracking' && <TrackingSection />}
        {section === 'payments' && <PaymentsSection checkoutStatus={platform?.checkout} />}
        {section === 'settings' && <SettingsSection status={platform} />}
        <footer className="admin-footer"><span>NOEL MÁGICO · PAINEL EM DESENVOLVIMENTO</span><span>{metrics ? 'Métricas agregadas reais' : 'Métricas indisponíveis'}</span></footer>
      </main>
    </div>
  )
}

function getIntegrationMessage(platform: PlatformStatus | null, metrics: DashboardMetrics | null) {
  if (!platform) return 'Verificando conexão com Supabase e SyncPay.'
  const supabase = platform.supabase
  if (!supabase.configured) return 'Supabase ainda não configurado; painel não mostra dados operacionais.'
  if (supabase.databaseReady === false) {
    return 'Supabase configurado, mas leitura das tabelas do checkout falhou. Confira credenciais e migrations de produção.'
  }
  if (supabase.databaseReady === true) {
    if (platform.checkout !== 'syncpay_pix') {
      return 'Supabase conectado; Pix exige SYNCPAY_ENABLED=true, credenciais SyncPay e PUBLIC_ORIGIN.'
    }
    if (!platform.videoFulfillmentReady) return 'Migration de produção do vídeo ausente; checkout do Papai Noel permanece bloqueado.'
    if (!platform.renderWorkerOnline) return 'Checkout conectado; worker FFmpeg offline. Pedidos ficam registrados para gestão manual.'
    return metrics
      ? 'Worker FFmpeg ativo; geração depende de ElevenLabs autorizado e termina em revisão administrativa.'
      : 'Worker FFmpeg ativo; confira migrations da plataforma para carregar métricas.'
  }
  if (supabase.keysHaveExpectedRoles === false) {
    return 'As chaves Supabase não possuem papéis anon/service_role esperados; acesso permanece bloqueado.'
  }
  if (supabase.projectMatches === false) {
    return 'As chaves Supabase pertencem a outro projeto; dados operacionais permanecem bloqueados.'
  }
  return 'Banco configurado; conexão real aguarda validação.'
}

function OverviewSection({ onOpen, metrics: dashboardMetrics }: { onOpen: (section: AdminSection) => void; metrics: DashboardMetrics | null }) {
  const metricCards = [
    { label: 'Faturamento', icon: CircleDollarSign, value: dashboardMetrics ? formatPrice(dashboardMetrics.revenue_cents / 100) : '—', detail: dashboardMetrics ? `${dashboardMetrics.paid_orders} vendas pagas` : 'Sem conexão ao banco' },
    { label: 'Pedidos recebidos', icon: ShoppingBag, value: dashboardMetrics ? String(dashboardMetrics.orders) : '—', detail: 'Contagem total no banco' },
    { label: 'Em produção', icon: Cog, value: dashboardMetrics ? String(dashboardMetrics.pending_jobs) : '—', detail: dashboardMetrics ? `${dashboardMetrics.failed_jobs} falhas` : 'Fila indisponível' },
    { label: 'Custos estimados', icon: CreditCard, value: dashboardMetrics ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD' }).format(dashboardMetrics.estimated_cost_usd) : '—', detail: dashboardMetrics ? `${dashboardMetrics.previews_completed} prévias · ${dashboardMetrics.preview_purchase_rate}% conversão` : 'Sem integração ativa' },
  ]

  return <section className="admin-content"><div className="admin-section-heading"><div><span className="eyebrow">OPERAÇÃO</span><h2>Resumo do site</h2></div><span className="admin-date"><Clock3 size={14} /> {dashboardMetrics ? 'Dados do servidor' : 'Aguardando dados do servidor'}</span></div><div className="admin-metrics">{metricCards.map(({ label, icon: Icon, value, detail }) => <article className="admin-metric" key={label}><div className="admin-metric-top"><span>{label}</span><Icon size={18} /></div><strong>{value}</strong><small>{detail}</small></article>)}</div><div className="admin-overview-grid"><article className="admin-panel-card"><div className="admin-panel-heading"><div><span className="eyebrow">VENDAS</span><h3>Pedidos recentes</h3></div><button type="button" className="admin-text-action" onClick={() => onOpen('orders')}>Ver pedidos <ArrowUpRight size={14} /></button></div><EmptyInline copy="A listagem de pedidos está disponível na API; esta tela aguarda conexão do painel." /></article><article className="admin-panel-card"><div className="admin-panel-heading"><div><span className="eyebrow">CATÁLOGO</span><h3>Preços atuais</h3></div><button type="button" className="admin-text-action" onClick={() => onOpen('catalog')}>Abrir catálogo <ArrowUpRight size={14} /></button></div><div className="admin-price-mini">{products.slice(0, 4).map((product) => <div key={product.slug}><span>{product.shortName}</span><strong>{formatPrice(product.price)}</strong></div>)}</div><p className="admin-inline-note">Valores da interface local; não representam preços carregados do banco.</p></article></div></section>
}

function CatalogSection() {
  return <section className="admin-content"><div className="admin-section-heading"><div><span className="eyebrow">CATÁLOGO E MARGEM</span><h2>Produtos e preços</h2><p>Preços aparecem em reais. A fonte atual da loja é `src/data/products.ts`.</p></div><span className="admin-count-badge">{products.length} produtos</span></div><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Produto</th><th>Categoria</th><th>Preço atual</th><th>Estado</th><th>Ação</th></tr></thead><tbody>{products.map((product) => <tr key={product.slug}><td><b>{product.name}</b><small>{product.slug}</small></td><td>{product.category}</td><td><strong className="admin-price">{formatPrice(product.price)}</strong></td><td><span className="local-state">Catálogo local</span></td><td><button type="button" className="admin-disabled-action" disabled title="A API autenticada existe; ação visual ainda não conectada">Editar</button></td></tr>)}</tbody></table></div><div className="admin-info-box"><LockKeyhole size={17} /><span>Endpoints administrativos persistem preços e modelos no Supabase. Esta tabela visual ainda não usa esses endpoints; o catálogo público continua local.</span></div></section>
}

function TrackingSection() {
  return <section className="admin-content"><div className="admin-section-heading"><div><span className="eyebrow">ANÁLISE E CONVERSÃO</span><h2>Rastreamento do site</h2><p>Visitas, etapas de checkout e eventos ainda não são registrados.</p></div></div><div className="admin-tracking-grid">{['Visitas', 'Cliques no catálogo', 'Pré-vias concluídas', 'Abandono de checkout'].map((label) => <article className="admin-metric" key={label}><div className="admin-metric-top"><span>{label}</span><Activity size={17} /></div><strong>—</strong><small>Analytics não conectado</small></article>)}</div><div className="admin-info-box"><ShieldAlert size={17} /><span>Rastreamento futuro deve evitar dados pessoais de crianças. Configure consentimento, retenção curta e métricas agregadas.</span></div></section>
}

function PaymentsSection({ checkoutStatus }: { checkoutStatus?: string }) {
  const [orders, setOrders] = useState<StoreOrder[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    fetch('/api/admin/platform/store-orders', { credentials: 'same-origin' })
      .then(async (response) => {
        const body = await response.json()
        if (!response.ok) throw new Error(body.error ?? 'Pedidos de venda indisponíveis.')
        return body as StoreOrder[]
      })
      .then((data) => { if (active) setOrders(data) })
      .catch((requestError) => { if (active) setError(requestError instanceof Error ? requestError.message : 'Pedidos de venda indisponíveis.') })
    return () => { active = false }
  }, [])

  return <section className="admin-content"><div className="admin-section-heading"><div><span className="eyebrow">FINANCEIRO</span><h2>Pagamentos e pedidos Pix</h2><p>Confirmações chegam por callback individual e são verificadas na SyncPay.</p></div></div><div className="admin-integration-grid"><IntegrationCard name="SyncPay · Pix" status={checkoutStatus === 'syncpay_pix' ? 'Habilitado' : 'Desabilitado'} detail="Cobranças e confirmação por callback por pedido" /><IntegrationCard name="Produção de vídeos" status="Revisão admin" detail="Worker FFmpeg quando online; upload manual em Vídeos Personalizados" /><IntegrationCard name="Reembolsos" status="Manual" detail="Solicite e acompanhe reembolsos no painel SyncPay" /></div><div className="admin-section-heading admin-store-orders-heading"><div><span className="eyebrow">VENDAS</span><h3>Pedidos da loja</h3></div><span className="admin-count-badge">{orders.length} pedidos</span></div>{error ? <div className="admin-info-box"><ShieldAlert size={17} /><span>{error}</span></div> : orders.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Pedido / SyncPay</th><th>Produto</th><th>Cliente e personalização</th><th>Status</th><th>Valor</th><th>Data</th></tr></thead><tbody>{orders.map((order) => <tr key={order.public_id}><td><b>{order.public_id}</b><small>{order.syncpay_reference_id ?? 'Cobrança em processamento'}</small></td><td>{order.product_name}</td><td><b>{order.customer_email || 'Contato não armazenado'}</b><details className="admin-order-personalization"><summary>Ver personalização</summary><dl>{Object.entries(order.personalization).filter(([, value]) => value !== null && value !== '').map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></details></td><td>{order.payment_status}</td><td>{formatPrice(order.amount_cents / 100)}</td><td>{new Date(order.created_at).toLocaleString('pt-BR')}</td></tr>)}</tbody></table></div> : <div className="admin-empty-inline"><ShoppingBag size={18} /><span>Nenhum pedido Pix registrado.</span></div>}</section>
}

function SettingsSection({ status }: { status: PlatformStatus | null }) {
  const databaseStatus = status?.supabase.keysHaveExpectedRoles === false ? 'Papel de chave inválido'
    : status?.supabase.projectMatches === true ? 'Projeto validado'
    : status?.supabase.projectMatches === false ? 'Projeto incompatível'
      : status?.supabase.configured ? 'Validação pendente' : 'Pendente'
  return <section className="admin-content"><div className="admin-section-heading"><div><span className="eyebrow">SISTEMA</span><h2>Configurações e provedores</h2><p>Segredos nunca devem ficar no navegador ou neste painel visual.</p></div></div><div className="admin-integration-grid"><IntegrationCard name="Supabase" status={databaseStatus} detail="PostgreSQL server-side; migration e RLS ainda precisam validação no projeto" /><IntegrationCard name="Fila FFmpeg" status={status?.renderWorkerOnline ? 'Worker ativo' : 'Worker offline'} detail="Worker Node persistente; fila PostgreSQL e saída privada" /><IntegrationCard name="Cloudinary" status={status?.cloudinary ? 'Credenciais presentes' : 'Pendente'} detail="Uploads privados autenticados; tokens temporários gerados no backend" /><IntegrationCard name="Voz ElevenLabs" status={status?.voiceGeneration ?? 'Pendente'} detail="Begonsi / eleven_v4 exige credenciais e autorização explícita no servidor" /></div><div className="admin-info-box"><LockKeyhole size={17} /><span>Chaves e credenciais ficam em variáveis de ambiente protegidas no servidor. Este painel não lê nem mostra segredos.</span></div></section>
}

function IntegrationCard({ name, status, detail }: { name: string; status: string; detail: string }) {
  return <article className="admin-integration-card"><div><span className="offline-dot" /><span>{status}</span></div><h3>{name}</h3><p>{detail}</p></article>
}

function EmptySection({ icon: Icon, title, copy }: { icon: AdminIcon; title: string; copy: string }) {
  return <section className="admin-content"><div className="admin-section-heading"><div><span className="eyebrow">DADOS DO SISTEMA</span><h2>{pageTitlesFor(title)}</h2></div></div><div className="admin-empty-state"><span><Icon size={23} /></span><h3>{title}</h3><p>{copy}</p></div></section>
}

function pageTitlesFor(title: string) {
  return title === 'Nenhum pedido conectado' ? 'Pedidos' : title === 'Dados de clientes indisponíveis' ? 'Clientes' : 'Produção'
}

function EmptyInline({ copy }: { copy: string }) {
  return <div className="admin-empty-inline"><ShoppingBag size={18} /><span>{copy}</span></div>
}
