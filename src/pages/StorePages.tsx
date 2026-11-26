import { useState, type FormEvent } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, BadgeCheck, Camera, Check,
  ChevronDown, CircleHelp, Clock3, FileText, Gift, Heart, Home, LockKeyhole,
  Mail, ShieldCheck, Sparkles, Video, type LucideIcon,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FairyLights } from '../components/SiteLayout'
import { formatPrice, products, type Product } from '../data/products'
import type { PersonalizationDraft } from '../types'

const productIcons: Record<Product['icon'], LucideIcon> = {
  video: Video,
  photo: Camera,
  home: Home,
  letter: FileText,
  certificate: BadgeCheck,
  gift: Gift,
}

function daysUntilChristmas() {
  const today = new Date()
  const christmas = new Date(today.getFullYear(), 11, 25)
  if (christmas < today) christmas.setFullYear(christmas.getFullYear() + 1)
  return Math.ceil((christmas.getTime() - today.getTime()) / 86_400_000)
}

const faqItems = [
  ['Já posso comprar uma experiência?', 'Ainda não. O checkout e o Mercado Pago não estão conectados. Não faça pagamentos por fora do site.'],
  ['A prévia já é um vídeo ou uma foto criada por IA?', 'Não. A prévia é um exemplo de roteiro montado no navegador. Nenhum vídeo, foto ou PDF final é produzido nesta versão.'],
  ['Minhas fotos ou informações da criança são enviadas?', 'Não. A foto não sai do seu dispositivo, e os campos ficam apenas na memória desta sessão.'],
  ['Quanto custa? Existe alguma taxa escondida?', 'Os preços de cada experiência aparecem no catálogo. O checkout real ainda não existe; o valor final e eventuais taxas deverão aparecer antes de qualquer pagamento.'],
  ['Posso acompanhar pedido por e-mail ou número?', 'A página já mostra os dois caminhos, mas a consulta ainda não está conectada a um banco de pedidos. Nenhum pedido pode ser localizado hoje.'],
  ['Quanto tempo leva para receber?', 'Ainda não há prazo de entrega. Produção e entrega digital serão definidas e testadas antes de abrir as vendas.'],
  ['E se eu não gostar ou quiser reembolso?', 'Como não há compra ativa, nenhuma cobrança ou solicitação de reembolso pode ser feita. A política completa será publicada antes do lançamento.'],
  ['Preciso criar uma conta?', 'Não para explorar o site e criar uma prévia. A versão final permitirá compra sem cadastro prévio.'],
  ['Quem pode contratar?', 'A contratação é destinada exclusivamente a adultos responsáveis. A versão final exigirá autorização adequada para compartilhar dados de crianças.'],
  ['As imagens desta página são os produtos finais?', 'Não. São imagens ilustrativas de clima natalino. Os produtos personalizados ainda não são produzidos.'],
]

export function HomePage() {
  const daysToChristmas = daysUntilChristmas()

  return (
    <>
      <section className="hero-section">
        <FairyLights />
        <div className="hero-photo" aria-hidden="true" />
        <div className="hero-grain" aria-hidden="true" />
        <div className="hero-content page-width">
          <div className="hero-copy">
            <span className="eyebrow light-eyebrow"><span className="eyebrow-star">✦</span> UM NATAL FEITO PARA ACREDITAR</span>
            <h1>O Papai Noel<br />sabe <em>seu nome.</em></h1>
            <p>Transforme as pequenas histórias da sua família em uma surpresa que vai ficar no coração.</p>
            <div className="hero-actions"><Link className="button button-gold" to="/experiencias">Criar minha surpresa <ArrowRight size={17} /></Link><a className="text-link light-link" href="#como-funciona">Descubra como funciona <ArrowDown size={15} /></a></div>
            <div className="hero-proof"><span className="proof-icon"><ShieldCheck size={16} /></span><span>Feito com carinho. Dados tratados com cuidado.</span></div>
          </div>
          <div className="hero-note"><span className="note-ornament">✦</span><strong>{daysToChristmas}</strong><span>dias para<br />o Natal</span></div>
          <div className="hero-caption"><span>NOEL MÁGICO</span><span>LEMBRANÇAS QUE ACONTECEM UMA VEZ POR ANO</span></div>
        </div>
        <div className="snow-layer" aria-hidden="true" />
      </section>

      <section className="trust-strip page-width" aria-label="Sobre a experiência">
        <div><Sparkles size={18} /><span>Feito para cada criança</span></div><span className="strip-divider" />
        <div><LockKeyhole size={17} /><span>Sem cadastro para começar</span></div><span className="strip-divider" />
        <div><Heart size={17} /><span>Uma lembrança para guardar</span></div>
      </section>

      <section className="price-ribbon page-width"><div className="price-ribbon-mark"><Sparkles size={19} /></div><div><span className="eyebrow">PREÇOS VISÍVEIS ANTES DE PERSONALIZAR</span><p>Experiências a partir de <strong>R$ 4,90</strong></p></div><Link to="/experiencias">Ver preços <ArrowRight size={16} /></Link></section>

      <section className="section page-width collection-section" id="experiencias">
        <div className="section-heading"><div><span className="eyebrow">UM PRESENTE DIFERENTE</span><h2>Escolha a magia<br /><em>que combina com vocês.</em></h2></div><Link className="text-link" to="/experiencias">Ver todas as experiências <ArrowUpRight size={16} /></Link></div>
        <div className="product-grid home-product-grid">{products.slice(0, 4).map((product, index) => <ProductCard key={product.slug} product={product} index={index} />)}</div>
        <div className="collection-bottom"><span>Do primeiro “ho, ho, ho” ao abraço apertado.</span><Link to="/experiencias">Conheça todas as opções <ArrowRight size={15} /></Link></div>
      </section>

      <MagicMoments />

      <section className="story-section" id="como-funciona">
        <div className="story-inner page-width">
          <div className="story-visual"><div className="story-image" /><div className="story-stamp"><span>feito</span><span>com</span><strong>✦</strong><span>carinho</span></div><div className="story-quote"><span>“</span><p>O presente é a surpresa.<br /><em>A lembrança é para sempre.</em></p></div></div>
          <div className="story-copy"><span className="eyebrow light-eyebrow">SIMPLES COMO ACREDITAR</span><h2>Três passos.<br /><em>Um momento inesquecível.</em></h2><p className="story-lede">A magia começa nos detalhes que só vocês conhecem.</p>
            <ol className="steps-list"><li><span>01</span><div><b>Escolha a experiência</b><p>Vídeo, foto, carta ou um combo cheio de encanto.</p></div></li><li><span>02</span><div><b>Conte um pouquinho sobre a criança</b><p>Nome, interesses e conquistas deixam a surpresa pessoal.</p></div></li><li><span>03</span><div><b>Revise sua prévia</b><p>Confira a mensagem antes de seguir para o pagamento.</p></div></li></ol>
            <Link className="button button-outline-light" to="/experiencias">Encontrar minha experiência <ArrowRight size={16} /></Link>
          </div>
        </div>
      </section>

      <section className="combo-banner page-width"><div className="combo-image" /><div className="combo-content"><span className="eyebrow light-eyebrow">PARA VIVER O NATAL POR MAIS TEMPO</span><h2>Uma surpresa.<br /><em>Três lembranças.</em></h2><p>Vídeo, carta e certificado em uma experiência completa para abrir, assistir e guardar.</p><Link className="button button-gold" to="/experiencias/combo-natal-magico">Conhecer o Combo Natal Mágico <ArrowRight size={16} /></Link></div><div className="combo-price"><small>EXPERIÊNCIA COMPLETA</small><strong>R$ 39,90</strong><span>entrega digital</span></div></section>

      <HomeFaq />
      <ClosingCallout />
    </>
  )
}

function MagicMoments() {
  return (
    <section className="moments-section">
      <FairyLights />
      <div className="page-width">
        <div className="moments-heading"><div><span className="eyebrow">PEQUENOS DETALHES, GRANDES MEMÓRIAS</span><h2>O Natal mora<br /><em>nesses momentos.</em></h2></div><p>Uma luz acesa, um nome conhecido, uma história para contar de novo no ano que vem.</p></div>
        <div className="moments-grid">
          <article className="moment-card moment-card-tall"><img src="/images/christmas-ornaments.jpg" alt="Enfeites vermelhos e luzes quentes na árvore de Natal" loading="lazy" /><div className="moment-overlay" /><div className="moment-copy"><span>01 <i /> UM RECADO SÓ SEU</span><h3>“Papai Noel<br />sabe meu nome!”</h3><Link to="/experiencias/video-papai-noel">Descobrir vídeos <ArrowUpRight size={15} /></Link></div></article>
          <article className="moment-card moment-card-offset"><img src="/images/christmas-greenery.jpg" alt="Ramos de pinheiro e detalhes vermelhos em uma composição natalina" loading="lazy" /><div className="moment-overlay" /><div className="moment-copy"><span>02 <i /> PARA GUARDAR</span><h3>Uma carta para<br />ler bem juntinhos.</h3><Link to="/experiencias/carta-do-papai-noel">Ver cartas <ArrowUpRight size={15} /></Link></div></article>
          <article className="moment-card moment-card-short"><img src="/images/wrapped-gift.jpg" alt="Presente de Natal embrulhado à mão" loading="lazy" /><div className="moment-overlay" /><div className="moment-copy"><span>03 <i /> UM PACOTE DE MAGIA</span><h3>Surpresa completa,<br />do começo ao fim.</h3><Link to="/experiencias/combo-natal-magico">Conhecer o combo <ArrowUpRight size={15} /></Link></div></article>
        </div>
        <p className="moments-caption"><Sparkles size={14} /> Imagens ilustrativas. Cada experiência final será produzida após a ativação dos serviços.</p>
      </div>
    </section>
  )
}

export function ExperiencesPage() {
  const [filter, setFilter] = useState('Todas')
  const categories = ['Todas', 'Vídeo', 'Foto', 'Imprimível', 'Combo']
  const visible = filter === 'Todas' ? products : products.filter((product) => product.category === filter)

  return (
    <section className="page-width inner-page catalog-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Experiências</span></div>
      <div className="page-intro"><span className="eyebrow">NATAL 2026 · ESCOLHA SUA SURPRESA</span><h1>Uma magia para<br /><em>cada jeito de acreditar.</em></h1><p>Escolha um presente, conte os detalhes e confira sua prévia antes de continuar.</p></div>
      <div className="filter-row" role="group" aria-label="Filtrar experiências">{categories.map((category) => <button key={category} className={filter === category ? 'filter-chip active' : 'filter-chip'} onClick={() => setFilter(category)}>{category}</button>)}</div>
      <div className="product-grid catalog-grid">{visible.map((product, index) => <ProductCard key={product.slug} product={product} index={index} />)}</div>
      <div className="catalog-note"><ShieldCheck size={17} /><span>Você começa sem criar uma conta. Suas informações não são enviadas durante esta prévia.</span></div>
    </section>
  )
}

export function HowItWorksPage() {
  const steps = [
    { number: '01', title: 'Escolha uma experiência', copy: 'Compare fotos, vídeos, carta, certificado e combo. O valor aparece no catálogo antes de começar.' },
    { number: '02', title: 'Conte só o necessário', copy: 'Personalize com nome e detalhes opcionais. A contratação final será destinada a adultos responsáveis.' },
    { number: '03', title: 'Confira a prévia', copy: 'Revise a mensagem antes de qualquer pagamento. Nesta versão, a prévia é ilustrativa e fica no navegador.' },
    { number: '04', title: 'Pague e acompanhe', copy: 'Esta etapa ainda não está ativa. Quando pagamento e produção forem implementados, o pedido só seguirá após confirmação real.' },
  ]

  return (
    <section className="page-width inner-page how-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Como funciona</span></div>
      <div className="page-intro"><span className="eyebrow">SEM SURPRESAS NO CAMINHO</span><h1>Como funciona<br /><em>do primeiro clique à lembrança.</em></h1><p>Veja cada etapa com clareza. Hoje, personalização e prévia funcionam; compra e produção ainda não.</p></div>
      <div className="how-steps">{steps.map((step) => <article className="how-step" key={step.number}><span className="how-step-number">{step.number}</span><div><h2>{step.title}</h2><p>{step.copy}</p></div>{step.number === '04' && <span className="pending-chip">EM PREPARAÇÃO</span>}</article>)}</div>
      <div className="how-truth"><div className="how-truth-icon"><ShieldCheck size={21} /></div><div><span className="eyebrow">TRANSPARÊNCIA PRIMEIRO</span><h2>O que acontece nesta versão?</h2><p>Você pode navegar, personalizar e revisar uma prévia. Seus dados não são enviados, nenhum pedido é criado e nenhuma cobrança ou produção acontece.</p></div></div>
      <Link to="/experiencias" className="button button-green how-cta">Explorar experiências <ArrowRight size={16} /></Link>
    </section>
  )
}

function ProductCard({ product, index }: { product: Product; index: number }) {
  const Icon = productIcons[product.icon]
  return (
    <article className={`product-card card-${index % 4}`}>
      <Link className="product-image-link" to={`/experiencias/${product.slug}`} aria-label={`Ver ${product.name}`}>
        <div className="product-image-wrap"><img className="product-image" src={product.image} alt="" loading="lazy" /><span className="image-shade" />{product.badge && <span className="product-badge"><Sparkles size={12} />{product.badge}</span>}<span className="product-image-icon"><Icon size={18} /></span></div>
      </Link>
      <div className="product-info"><div className="product-category">{product.category} <span>·</span> feito para você</div><Link to={`/experiencias/${product.slug}`} className="product-title">{product.name}</Link><p>{product.description}</p><div className="product-card-bottom"><strong>{formatPrice(product.price)}</strong><Link to={`/experiencias/${product.slug}`} aria-label={`Escolher ${product.name}`} className="round-arrow"><ArrowUpRight size={17} /></Link></div></div>
    </article>
  )
}

export function ProductPage() {
  const { slug } = useParams()
  const product = products.find((item) => item.slug === slug)
  if (!product) return <NotFoundPage />

  const Icon = productIcons[product.icon]
  return (
    <section className="page-width inner-page product-detail-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><Link to="/experiencias">Experiências</Link><span>/</span><span>{product.shortName}</span></div>
      <div className="detail-layout"><div className="detail-photo"><img src={product.image} alt="" /><span className="detail-photo-tag"><Icon size={14} /> {product.category}</span><div className="detail-photo-caption">UMA SURPRESA QUE COMEÇA COM UM NOME</div></div><div className="detail-copy"><span className="eyebrow">UMA EXPERIÊNCIA NOEL MÁGICO</span><h1>{product.name}</h1><p className="detail-description">{product.description}</p><strong className="detail-price">{formatPrice(product.price)}</strong><span className="detail-delivery"><Clock3 size={15} /> Produto digital · produção após confirmação de pagamento</span><ul className="detail-features">{product.details.map((detail) => <li key={detail}><Check size={16} />{detail}</li>)}</ul>{product.needsPhoto && <p className="photo-disclaimer"><LockKeyhole size={15} /> A fotografia será selecionada no formulário. Ela não será enviada nesta versão.</p>}<Link className="button button-green detail-cta" to={`/personalizar/${product.slug}`}>Personalizar esta experiência <ArrowRight size={17} /></Link><span className="detail-no-account"><ShieldCheck size={14} /> Sem cadastro para começar</span></div></div>
    </section>
  )
}

export function CustomizePage({ onPreview }: { onPreview: (draft: PersonalizationDraft) => void }) {
  const { slug } = useParams()
  const product = products.find((item) => item.slug === slug)
  const [fields, setFields] = useState<PersonalizationDraft>({ productSlug: slug ?? '', childName: '', pronunciation: '', age: '', achievements: '', interests: '', personalMessage: '', sender: '', scenario: 'sala decorada', photoName: '', contactEmail: '', whatsapp: '' })
  const [adultConfirmed, setAdultConfirmed] = useState(false)
  const [photoError, setPhotoError] = useState(false)

  if (!product) return <NotFoundPage />

  const update = (field: keyof PersonalizationDraft, value: string) => setFields((current) => ({ ...current, [field]: value }))
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onPreview(fields)
  }

  return (
    <section className="page-width inner-page customize-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><Link to="/experiencias">Experiências</Link><span>/</span><span>Personalização</span></div>
      <div className="form-heading"><span className="eyebrow">PASSO 1 DE 2 · PERSONALIZE</span><h1>Vamos preparar<br /><em>uma surpresa especial.</em></h1><p>Conte só o que ajuda a deixar a mensagem com a cara da sua família.</p></div>
      <div className="personalize-layout"><form className="personalize-form" onSubmit={submit}>
        <div className="form-section"><div className="form-section-heading"><span>01</span><div><h2>Para quem é a surpresa?</h2><p>Nome é suficiente. Os outros detalhes são opcionais.</p></div></div><div className="form-grid"><label className="field field-wide">Nome da criança <span className="required-mark">*</span><input required maxLength={40} value={fields.childName} onChange={(event) => update('childName', event.target.value)} placeholder="Como ela é chamada?" /></label><label className="field">Como pronunciar? <span className="optional-label">opcional</span><input maxLength={60} value={fields.pronunciation} onChange={(event) => update('pronunciation', event.target.value)} placeholder="Ex.: Ma-ri-a" /></label><label className="field">Idade <span className="optional-label">opcional</span><input type="number" min="1" max="17" value={fields.age} onChange={(event) => update('age', event.target.value)} placeholder="Anos" /></label></div></div>
        <div className="form-section"><div className="form-section-heading"><span>02</span><div><h2>O que faz essa criança única?</h2><p>Pequenos detalhes deixam a mensagem mais próxima.</p></div></div><div className="form-grid"><label className="field field-wide">Conquistas ou algo de que se orgulha <span className="optional-label">opcional</span><textarea maxLength={220} rows={3} value={fields.achievements} onChange={(event) => update('achievements', event.target.value)} placeholder="Uma gentileza, um desafio superado, algo novo que aprendeu…" /></label><label className="field field-wide">Interesses e coisas favoritas <span className="optional-label">opcional</span><input maxLength={160} value={fields.interests} onChange={(event) => update('interests', event.target.value)} placeholder="Desenho, dinossauros, futebol…" /></label><label className="field field-wide">Uma mensagem da família <span className="optional-label">opcional</span><textarea maxLength={220} rows={3} value={fields.personalMessage} onChange={(event) => update('personalMessage', event.target.value)} placeholder="O que você gostaria que o Papai Noel dissesse?" /></label><label className="field">De quem é o presente? <span className="optional-label">opcional</span><input maxLength={50} value={fields.sender} onChange={(event) => update('sender', event.target.value)} placeholder="Ex.: Mamãe e papai" /></label><label className="field">Cenário <span className="optional-label">opcional</span><select value={fields.scenario} onChange={(event) => update('scenario', event.target.value)}><option value="sala decorada">Sala decorada</option><option value="perto da árvore">Perto da árvore</option><option value="cantinho aconchegante">Cantinho aconchegante</option><option value="oficina do Papai Noel">Oficina do Papai Noel</option></select></label></div></div>
         {product.needsPhoto && <div className="form-section photo-form-section"><div className="form-section-heading"><span>03</span><div><h2>Escolha uma fotografia</h2><p>Somente do ambiente ou da criança, conforme a experiência.</p></div></div><label className="upload-box"><input type="file" accept="image/jpeg,image/png,image/webp" required onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file && file.size > 10 * 1024 * 1024) { event.currentTarget.value = ''; setPhotoError(true); update('photoName', ''); return } setPhotoError(false); update('photoName', file?.name ?? '') }} /><span className="upload-icon"><Camera size={19} /></span><span className="upload-copy"><b>{fields.photoName || 'Selecionar fotografia'}</b><small>JPG, PNG ou WebP · até 10 MB</small></span><span className="upload-button">Escolher arquivo</span></label>{photoError && <p className="photo-error" role="alert">Escolha uma imagem de até 10 MB.</p>}<p className="privacy-note"><LockKeyhole size={14} /> Nesta prévia, o arquivo fica apenas no seu dispositivo e não é enviado.</p></div>}
        <ContactFields fields={fields} update={update} />
        <label className="adult-consent"><input type="checkbox" required checked={adultConfirmed} onChange={(event) => setAdultConfirmed(event.target.checked)} /><span>Confirmo que sou maior de 18 anos e responsável legal pela criança ou tenho autorização para compartilhar estas informações.</span></label>
        <button className="button button-green form-submit" type="submit">Ver minha prévia <ArrowRight size={17} /></button><p className="form-footnote"><LockKeyhole size={14} /> Seus dados ficam nesta sessão do navegador.</p>
      </form>
      <aside className="order-aside"><div className="aside-product-image"><img src={product.image} alt="" /></div><span className="eyebrow">SUA ESCOLHA</span><h3>{product.shortName}</h3><p>{product.description}</p><div className="aside-price"><span>Valor</span><strong>{formatPrice(product.price)}</strong></div><div className="aside-reminder"><Sparkles size={16} /><span>Você vai revisar uma prévia antes de qualquer pagamento.</span></div></aside></div>
    </section>
  )
}

function ContactFields({ fields, update }: { fields: PersonalizationDraft; update: (field: keyof PersonalizationDraft, value: string) => void }) {
  return (
    <div className="form-section">
      <div className="form-section-heading"><span><Mail size={14} /></span><div><h2>Como acompanhar o pedido?</h2><p>Informe e-mail e/ou WhatsApp se quiser usar esses contatos quando o acompanhamento estiver ativo.</p></div></div>
      <div className="form-grid">
        <label className="field">E-mail <span className="optional-label">opcional</span><input type="email" autoComplete="email" maxLength={254} value={fields.contactEmail} onChange={(event) => update('contactEmail', event.target.value)} placeholder="voce@exemplo.com" /></label>
        <label className="field">WhatsApp <span className="optional-label">opcional</span><input type="tel" autoComplete="tel" inputMode="tel" maxLength={20} value={fields.whatsapp} onChange={(event) => update('whatsapp', event.target.value)} placeholder="(11) 99999-9999" /></label>
      </div>
      <p className="privacy-note"><LockKeyhole size={14} /> Os contatos ficam nesta sessão. Nenhum pedido real pode ser acompanhado nesta versão.</p>
    </div>
  )
}

export function PreviewPage({ draft }: { draft: PersonalizationDraft | null }) {
  if (!draft) return <EmptyDraftPage />
  const product = products.find((item) => item.slug === draft.productSlug)
  if (!product) return <EmptyDraftPage />

  const name = draft.childName.trim() || 'meu querido'
  return (
    <section className="page-width inner-page preview-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><Link to="/experiencias">Experiências</Link><span>/</span><span>Prévia</span></div>
      <div className="preview-heading"><span className="eyebrow">PASSO 2 DE 2 · CONFIRA COM CARINHO</span><h1>Uma mensagem<br /><em>quase pronta para o trenó.</em></h1><p>Esta é uma prévia de roteiro. A produção final ainda depende de integrações que não estão ativas.</p></div>
      <div className="preview-layout"><article className="letter-preview"><div className="letter-top"><span>✦ NOEL MÁGICO</span><span>UMA PRÉVIA ILUSTRATIVA</span></div><div className="letter-star">✦</div><p className="letter-greeting">Ho, ho, ho, {name}!</p><p>Recebi notícias muito especiais sobre você. {draft.achievements ? `Soube que ${draft.achievements.trim().replace(/[.!?]+$/, '')} — isso merece um sorriso bem grande.` : 'Soube que seu coração está cheio de curiosidade e coisas boas.'}</p>{draft.interests && <p>Também me contaram que você gosta de {draft.interests}. Vou guardar esse detalhe com muito carinho!</p>}{draft.personalMessage && <p>{draft.personalMessage}</p>}<p>Continue espalhando gentileza por onde passar. Estarei torcendo por você neste Natal!</p><p className="letter-signoff">Com carinho e um abraço apertado,<br /><span>Papai Noel</span></p><div className="letter-bottom"><span>NATAL 2026</span><span>FEITO COM CARINHO · NÃO É UMA PRODUÇÃO FINAL</span></div></article>
        <aside className="preview-aside"><div className="preview-summary"><span className="eyebrow">SUA EXPERIÊNCIA</span><div className="preview-product-row"><img src={product.image} alt="" /><div><b>{product.shortName}</b><span>{formatPrice(product.price)}</span></div></div><div className="summary-divider" /><p><Check size={15} /> Prévia revisada no seu navegador</p><p><LockKeyhole size={15} /> Nenhum dado enviado ou salvo</p><p><Clock3 size={15} /> Produção e pagamento indisponíveis</p></div><Link className="button button-green preview-continue" to="/checkout">Continuar para o checkout <ArrowRight size={16} /></Link><Link className="back-link" to={`/personalizar/${product.slug}`}><ArrowLeft size={14} /> Voltar e editar</Link><p className="preview-hint">O checkout ainda não está ativo. Nenhuma cobrança será feita.</p></aside></div>
    </section>
  )
}

export function CheckoutPage({ draft }: { draft: PersonalizationDraft | null }) {
  const product = draft ? products.find((item) => item.slug === draft.productSlug) : undefined
  return (
    <section className="page-width inner-page checkout-page"><div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Checkout</span></div><div className="checkout-shell"><div className="checkout-main"><span className="eyebrow">ÚLTIMA ETAPA · PAGAMENTO</span><h1>Sua surpresa<br /><em>merece um final seguro.</em></h1><div className="checkout-status"><span className="status-icon"><LockKeyhole size={21} /></span><div><b>Checkout ainda não disponível</b><p>A integração de pagamento não foi configurada. Não faça pagamentos por outros canais.</p></div></div><div className="checkout-explainer"><h2>O que falta para ativar?</h2><p>Precisamos configurar o Mercado Pago no servidor, validar a confirmação por webhook e preparar a entrega privada do produto.</p><div className="checkout-checklist"><span><Check size={15} /> Nenhuma cobrança foi criada</span><span><Check size={15} /> Seus dados não foram enviados</span><span><Check size={15} /> Nenhuma produção foi iniciada</span></div></div><Link className="button button-green" to="/experiencias">Voltar às experiências <ArrowLeft size={16} /></Link></div><aside className="checkout-summary"><span className="eyebrow">RESUMO DO PEDIDO</span>{product && draft ? <><div className="checkout-product"><img src={product.image} alt="" /><div><b>{product.shortName}</b><span>Para {draft.childName}</span></div></div><div className="summary-divider" /><div className="summary-line"><span>Experiência digital</span><span>{formatPrice(product.price)}</span></div><div className="summary-total"><b>Total</b><strong>{formatPrice(product.price)}</strong></div></> : <><p className="no-order-text">Não há experiência selecionada nesta sessão.</p><Link to="/experiencias" className="text-link">Escolher uma experiência <ArrowRight size={15} /></Link></>}<div className="summary-safe"><ShieldCheck size={16} /><span>Pagamento e entrega segura serão ativados após configuração do servidor.</span></div></aside></div></section>
  )
}

export function OrdersPage() {
  const [lookupType, setLookupType] = useState<'email' | 'code'>('email')
  const [lookupValue, setLookupValue] = useState('')
  const [showStatus, setShowStatus] = useState(false)

  const submitLookup = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setShowStatus(true)
  }

  return <section className="page-width inner-page orders-page"><div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Meus pedidos</span></div><div className="orders-layout"><div className="orders-copy"><span className="eyebrow">ACOMPANHE SUA SURPRESA</span><h1>Encontre seu pedido<br /><em>do seu jeito.</em></h1><p>Na loja completa, você poderá consultar por e-mail de compra ou número do pedido.</p><div className="notice-box"><LockKeyhole size={17} /><span>Nesta versão não existe banco de pedidos. A consulta abaixo não envia nem salva seus dados.</span></div></div><form className="orders-lookup" onSubmit={submitLookup}><span className="eyebrow">CONSULTA DE PEDIDO</span><div className="lookup-tabs" role="tablist" aria-label="Escolha como consultar"><button type="button" role="tab" aria-selected={lookupType === 'email'} className={lookupType === 'email' ? 'lookup-tab active' : 'lookup-tab'} onClick={() => { setLookupType('email'); setShowStatus(false); setLookupValue('') }}>Por e-mail</button><button type="button" role="tab" aria-selected={lookupType === 'code'} className={lookupType === 'code' ? 'lookup-tab active' : 'lookup-tab'} onClick={() => { setLookupType('code'); setShowStatus(false); setLookupValue('') }}>Por número do pedido</button></div><label className="lookup-field">{lookupType === 'email' ? 'E-mail usado na compra' : 'Número do pedido'}<input required type={lookupType === 'email' ? 'email' : 'text'} maxLength={100} value={lookupValue} onChange={(event) => { setLookupValue(event.target.value); setShowStatus(false) }} placeholder={lookupType === 'email' ? 'voce@exemplo.com' : 'Ex.: NM-2026-0001'} /></label><button className="button button-green lookup-submit" type="submit">Consultar pedido <ArrowRight size={16} /></button>{showStatus && <div className="lookup-result" role="status"><LockKeyhole size={16} /><span>Consulta ainda não conectada. Seu dado ficou apenas nesta página e não foi enviado.</span></div>}<p className="lookup-help">Não compartilhe seu número de pedido com outras pessoas.</p></form></div></section>
}

export function OrderStatusPage() {
  const { code } = useParams()
  return <section className="page-width inner-page simple-page"><div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Acompanhamento</span></div><div className="simple-card"><span className="simple-icon"><Clock3 size={22} /></span><span className="eyebrow">ACOMPANHAMENTO PRIVADO</span><h1>Seu pedido vai aparecer<br /><em>por aqui.</em></h1><p>{code ? `Código consultado: ${code}.` : 'O acompanhamento estará disponível quando pedidos reais forem ativados.'} Esta versão não consulta pagamentos nem status de produção.</p><div className="notice-box"><LockKeyhole size={17} /><span>Não compartilhe códigos de pedido. Nenhum pedido foi criado por esta prévia.</span></div><Link to="/experiencias" className="button button-green">Voltar ao catálogo <ArrowRight size={16} /></Link></div></section>
}

export function FaqPage() {
  return <section className="page-width inner-page faq-page"><div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Perguntas frequentes</span></div><div className="page-intro"><span className="eyebrow">TUDO ÀS CLARAS</span><h1>Boas perguntas.<br /><em>Respostas honestas.</em></h1><p>Esta experiência está em desenvolvimento. Veja o que funciona nesta versão.</p></div><div className="faq-list">{faqItems.map(([question, answer]) => <details className="faq-item" key={question}><summary>{question}<ChevronDown size={18} /></summary><p>{answer}</p></details>)}</div><div className="faq-contact"><CircleHelp size={19} /><span>Ficou com outra dúvida?</span><Link to="/contato">Fale com o suporte <ArrowUpRight size={14} /></Link></div></section>
}

export function ContactPage() {
  return <section className="page-width inner-page simple-page"><div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Contato e suporte</span></div><div className="simple-card"><span className="simple-icon"><Mail size={22} /></span><span className="eyebrow">ESTAMOS PREPARANDO TUDO</span><h1>Suporte de verdade,<br /><em>antes da primeira compra.</em></h1><p>O canal de atendimento será publicado antes de abrirmos os pedidos. Por enquanto, esta versão não coleta mensagens nem dados de contato.</p><div className="notice-box"><ShieldCheck size={17} /><span>Nenhum endereço de suporte fictício. Publicaremos o canal oficial quando estiver configurado.</span></div><Link to="/faq" className="button button-green">Consultar dúvidas frequentes <ArrowRight size={16} /></Link></div></section>
}

export function LegalPage({ type }: { type: 'terms' | 'privacy' }) {
  const privacy = type === 'privacy'
  return <section className="page-width inner-page legal-page"><div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>{privacy ? 'Política de privacidade' : 'Termos de uso'}</span></div><span className="eyebrow">DOCUMENTO INFORMATIVO · REQUER REVISÃO</span><h1>{privacy ? 'Privacidade com cuidado.' : 'Termos claros, sem surpresas.'}</h1><p className="legal-warning"><ShieldCheck size={17} /> Texto provisório. Revise com assessoria jurídica e atualize antes de operar ou coletar dados.</p>{privacy ? <div className="legal-copy"><h2>Dados nesta versão</h2><p>Os campos de personalização e a prévia permanecem somente na memória da sessão do navegador. Não há envio para servidor, armazenamento persistente, analytics ou treinamento de modelos.</p><h2>Fotografias</h2><p>Ao escolher uma fotografia no formulário, o navegador mostra apenas o nome do arquivo. A imagem não é carregada ou armazenada.</p><h2>Dados de crianças</h2><p>O serviço final deve ser contratado por adultos responsáveis, com coleta mínima, autorização adequada, armazenamento privado, retenção limitada e meios para exclusão.</p><h2>Contato e exclusão</h2><p>Não existe canal automatizado de suporte ou exclusão nesta versão, pois ela não armazena pedidos ou perfis.</p></div> : <div className="legal-copy"><h2>Disponibilidade</h2><p>Esta versão permite navegar pelo catálogo, preencher uma personalização e ver uma prévia ilustrativa. Não vende, cobra, produz ou entrega produtos digitais.</p><h2>Responsabilidade</h2><p>O uso futuro deve ser feito por adultos com autoridade para compartilhar os dados fornecidos. Não envie informações sensíveis nesta versão.</p><h2>Pagamentos e produção</h2><p>Pagamento, confirmação, produção, reembolso e entrega dependem de integrações ainda pendentes. Não há pedido real criado por este site.</p><h2>Versão final</h2><p>Termos comerciais completos, cancelamento, reembolso, prazos e responsabilidades serão publicados antes do início das vendas.</p></div>}</section>
}

export function NotFoundPage() {
  return <section className="page-width inner-page simple-page"><div className="simple-card"><span className="eyebrow">OPS, A MAGIA SE PERDEU</span><h1>Essa página<br /><em>não está no mapa.</em></h1><p>Volte ao início ou escolha uma experiência do catálogo.</p><Link to="/" className="button button-green">Voltar ao início <ArrowRight size={16} /></Link></div></section>
}

function HomeFaq() {
  return <section className="home-faq-section"><FairyLights /><div className="page-width"><div className="home-faq-heading"><span className="eyebrow">DÚVIDAS SINCERAS</span><h2>O que você precisa<br /><em>saber antes de começar.</em></h2><p>Sem promessa escondida. Respondemos com clareza sobre compra, privacidade e entrega.</p></div><div className="home-faq-layout"><div className="faq-list home-faq-list">{faqItems.map(([question, answer]) => <details className="faq-item" key={question}><summary>{question}<ChevronDown size={18} /></summary><p>{answer}</p></details>)}</div><aside className="home-faq-aside"><span className="faq-aside-star">✦</span><span className="eyebrow">TUDO ÀS CLARAS</span><h3>Compra ainda não ativada.</h3><p>Explore com calma. Nenhum pagamento acontece nesta versão, e seus dados não saem do navegador.</p><Link to="/como-funciona">Veja como funciona <ArrowRight size={15} /></Link></aside></div></div></section>
}

function ClosingCallout() {
  return <section className="closing-callout page-width"><span className="closing-star">✦</span><span className="eyebrow">A MAGIA COMEÇA COM UMA HISTÓRIA</span><h2>Qual é a história<br /><em>que merece ser lembrada?</em></h2><Link className="button button-gold" to="/experiencias">Escolher uma experiência <ArrowRight size={16} /></Link><span className="closing-footnote">Sem cadastro · Prévia no seu navegador · Nenhum pagamento nesta versão</span></section>
}

function EmptyDraftPage() {
  const navigate = useNavigate()
  return <section className="page-width inner-page simple-page"><div className="simple-card"><span className="simple-icon"><Sparkles size={22} /></span><span className="eyebrow">SUA PRÉVIA</span><h1>Vamos começar<br /><em>com uma escolha.</em></h1><p>A personalização desta sessão não está disponível. Escolha uma experiência para montar uma nova prévia.</p><button className="button button-green" onClick={() => navigate('/experiencias')}>Ver experiências <ArrowRight size={16} /></button></div></section>
}
