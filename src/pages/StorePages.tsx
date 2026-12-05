import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, BadgeCheck, Camera, Check, Copy,
  ChevronDown, CircleHelp, Clock3, FileText, Gift, Heart, Home, LockKeyhole,
  Mail, QrCode, ShieldCheck, Sparkles, Video, Volume2, VolumeX, type LucideIcon,
} from 'lucide-react'
import QRCode from 'qrcode'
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

const faqItems = [
  ['Posso comprar uma experiência?', 'O checkout aceita Pix via SyncPay quando a integração está habilitada. A disponibilidade aparece na etapa de pagamento.'],
  ['A prévia já é um vídeo ou uma foto personalizada?', 'Não. Ela mostra vídeos demonstrativos com marca-d’água; não gera o arquivo personalizado final.'],
  ['Minhas fotos ou informações da criança são enviadas?', 'Não. Os campos ficam na memória desta sessão, e as fotos selecionadas não são enviadas.'],
  ['Quanto custa? Existe alguma taxa escondida?', 'Os valores de referência aparecem no catálogo. O preço final e eventuais taxas serão apresentados antes de qualquer compra.'],
  ['Posso acompanhar pedido por e-mail ou número?', 'A confirmação do Pix aparece nesta sessão. A consulta de pedidos por e-mail ainda não está disponível.'],
  ['Quanto tempo leva para receber?', 'Os prazos de produção e entrega serão informados antes da abertura das compras.'],
  ['E se eu não gostar ou quiser reembolso?', 'As regras de cancelamento e reembolso precisam ser publicadas antes de habilitar vendas.'],
  ['Preciso criar uma conta?', 'Não. Você pode explorar as experiências e montar uma prévia sem criar uma conta.'],
  ['Quem pode contratar?', 'Somente adultos responsáveis devem contratar e compartilhar informações de crianças, com autorização adequada.'],
  ['As imagens desta página são os produtos finais?', 'Não. Os cards mostram cenas dos vídeos demonstrativos disponíveis; ainda não são arquivos personalizados.'],
]

const exampleVideos = [
  { src: '/videos/santa-lendo-livro-web.mp4', poster: '/images/santa-lendo-livro-card.jpg', title: 'Papai Noel lendo um livro' },
  { src: '/videos/papai-noel-acenando-oficina-web.mp4', poster: '/images/papai-noel-oficina-card.jpg', title: 'Papai Noel acenando na oficina' },
  { src: '/videos/papai-noel-colocando-presente-web.mp4', poster: '/images/papai-noel-casa-card.jpg', title: 'Papai Noel colocando um presente sob a árvore', className: 'example-video-gift' },
]

const demoPreviewVideos: Record<string, { src: string; title: string }> = {
  'video-papai-noel': { src: '/videos/preview-demo-book-watermarked.mp4', title: 'Papai Noel lendo um livro' },
  'video-papai-noel-em-casa': { src: '/videos/preview-demo-gift-watermarked.mp4', title: 'Papai Noel colocando um presente sob a árvore' },
  'combo-natal-magico': { src: '/videos/preview-demo-book-watermarked.mp4', title: 'Papai Noel lendo um livro' },
}

export function HomePage() {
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
            <p>Personalize uma mensagem com as histórias da sua família e visualize uma prévia no navegador.</p>
            <div className="hero-actions"><Link className="button button-gold" to="/experiencias">Criar minha prévia <ArrowRight size={17} /></Link><a className="text-link light-link" href="#como-funciona">Descubra como funciona <ArrowDown size={15} /></a></div>
            <div className="hero-proof"><span className="proof-icon"><ShieldCheck size={16} /></span><span>Feito com carinho. Dados tratados com cuidado.</span></div>
          </div>
          <LoopingVideo className="hero-video-note" src={exampleVideos[1].src} poster={exampleVideos[1].poster} title={exampleVideos[1].title} />
          <div className="hero-caption"><span>NOEL MÁGICO</span><span>LEMBRANÇAS QUE ACONTECEM UMA VEZ POR ANO</span></div>
        </div>
        <div className="snow-layer" aria-hidden="true" />
      </section>

      <section className="trust-strip page-width" aria-label="Sobre a experiência">
        <div><Sparkles size={18} /><span>Feito para cada criança</span></div><span className="strip-divider" />
        <div><LockKeyhole size={17} /><span>Sem cadastro para começar</span></div><span className="strip-divider" />
        <div><Heart size={17} /><span>Uma lembrança para guardar</span></div>
      </section>

      <section className="price-ribbon page-width"><div className="price-ribbon-mark"><Sparkles size={19} /></div><div><span className="eyebrow">VALORES DE REFERÊNCIA</span><p>Experiências a partir de <strong>R$ 4,90</strong></p></div><Link to="/experiencias">Ver valores <ArrowRight size={16} /></Link></section>

      <section className="section page-width collection-section" id="experiencias">
        <div className="section-heading"><div><span className="eyebrow">UM PRESENTE DIFERENTE</span><h2>Escolha a magia<br /><em>que combina com vocês.</em></h2></div><Link className="text-link" to="/experiencias">Ver todas as experiências <ArrowUpRight size={16} /></Link></div>
        <div className="product-grid home-product-grid">{products.slice(0, 4).map((product, index) => <ProductCard key={product.slug} product={product} index={index} />)}</div>
        <div className="collection-bottom"><span>Do primeiro “ho, ho, ho” ao abraço apertado.</span><Link to="/experiencias">Conheça todas as opções <ArrowRight size={15} /></Link></div>
      </section>

      <MagicMoments />
      <ExampleVideos />

      <section className="story-section" id="como-funciona">
        <div className="story-inner page-width">
          <div className="story-visual"><div className="story-image" /><div className="story-stamp"><span>feito</span><span>com</span><strong>✦</strong><span>carinho</span></div><div className="story-quote"><span>“</span><p>O presente é a surpresa.<br /><em>A lembrança é para sempre.</em></p></div></div>
          <div className="story-copy"><span className="eyebrow light-eyebrow">SIMPLES COMO ACREDITAR</span><h2>Três passos.<br /><em>Um momento inesquecível.</em></h2><p className="story-lede">A magia começa nos detalhes que só vocês conhecem.</p>
            <ol className="steps-list"><li><span>01</span><div><b>Escolha a experiência</b><p>Vídeo, foto, carta ou um combo cheio de encanto.</p></div></li><li><span>02</span><div><b>Conte um pouquinho sobre a criança</b><p>Nome, interesses e conquistas deixam a surpresa pessoal.</p></div></li><li><span>03</span><div><b>Revise sua prévia</b><p>Confira uma simulação personalizada no navegador.</p></div></li></ol>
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
      </div>
    </section>
  )
}

function ExampleVideos() {
  return (
    <section className="example-videos-section">
      <div className="page-width">
        <div className="example-videos-heading">
          <span className="eyebrow">CENAS DE EXEMPLO</span>
          <h2>Um pouco da magia<br /><em>em movimento.</em></h2>
          <p>Conheça algumas cenas que inspiram as experiências Noel Mágico.</p>
        </div>
        <div className="example-videos-grid">
          {exampleVideos.map((video) => (
            <article className="example-video-card" key={video.src}>
              <LoopingVideo className={`example-video-player ${video.className ?? ''}`} src={video.src} poster={video.poster} title={video.title} />
            </article>
          ))}
        </div>
        <p className="example-videos-note">Vídeos demonstrativos; não são arquivos personalizados entregues após a compra.</p>
      </div>
    </section>
  )
}

function LoopingVideo({ src, title, poster, className = '' }: { src: string; title: string; poster?: string; className?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [muted, setMuted] = useState(true)

  const toggleAudio = () => {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
    setMuted(video.muted)
  }

  return (
    <div className={`looping-video ${className}`}>
      <video
        ref={videoRef}
        autoPlay
        controls={false}
        controlsList="nodownload nofullscreen noremoteplayback"
        disablePictureInPicture
        disableRemotePlayback
        loop
        muted={muted}
        playsInline
        preload="metadata"
        poster={poster}
        aria-label={title}
        onContextMenu={(event) => event.preventDefault()}
      >
        <source src={src} type="video/mp4" />
        Seu navegador não suporta reprodução de vídeo.
      </video>
      <button
        className="looping-video-audio"
        type="button"
        aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
        aria-pressed={!muted}
        onClick={toggleAudio}
      >
        {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        <span>{muted ? 'Ativar áudio' : 'Silenciar'}</span>
      </button>
    </div>
  )
}

export function ExperiencesPage() {
  const [filter, setFilter] = useState('Todas')
  const categories = ['Todas', 'Vídeo', 'Foto', 'Imprimível', 'Combo']
  const visible = filter === 'Todas' ? products : products.filter((product) => product.category === filter)

  return (
    <section className="page-width inner-page catalog-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Experiências</span></div>
      <div className="page-intro"><span className="eyebrow">NATAL 2026 · ESCOLHA SUA SURPRESA</span><h1>Uma magia para<br /><em>cada jeito de acreditar.</em></h1><p>Escolha uma experiência, personalize uma simulação e veja o valor antes do pagamento Pix.</p></div>
      <div className="filter-row" role="group" aria-label="Filtrar experiências">{categories.map((category) => <button key={category} className={filter === category ? 'filter-chip active' : 'filter-chip'} onClick={() => setFilter(category)}>{category}</button>)}</div>
      <div className="product-grid catalog-grid">{visible.map((product, index) => <ProductCard key={product.slug} product={product} index={index} />)}</div>
      <div className="catalog-note"><ShieldCheck size={17} /><span>Sem cadastro. Dados de compra vão à SyncPay; personalização será salva para processar o pedido.</span></div>
    </section>
  )
}

export function HowItWorksPage() {
  const steps = [
    { number: '01', title: 'Escolha uma experiência', copy: 'Compare fotos, vídeos, carta, certificado e combo. O valor aparece no catálogo antes de começar.' },
    { number: '02', title: 'Conte só o necessário', copy: 'Personalize com nome e detalhes opcionais. A contratação final será destinada a adultos responsáveis.' },
    { number: '03', title: 'Confira a prévia', copy: 'Revise uma simulação no navegador. Ela não é um arquivo final.' },
    { number: '04', title: 'Pague via Pix', copy: 'Quando habilitado, o checkout gera QR Code Pix pela SyncPay e confirma o pagamento por webhook.' },
  ]

  return (
    <section className="page-width inner-page how-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Como funciona</span></div>
      <div className="page-intro"><span className="eyebrow">SEM SURPRESAS NO CAMINHO</span><h1>Como funciona<br /><em>do primeiro clique à lembrança.</em></h1><p>Explore as etapas, personalize uma simulação e pague via Pix quando o checkout estiver habilitado.</p></div>
      <div className="how-steps">{steps.map((step) => <article className="how-step" key={step.number}><span className="how-step-number">{step.number}</span><div><h2>{step.title}</h2><p>{step.copy}</p></div>{step.number === '04' && <span className="pending-chip">PIX</span>}</article>)}</div>
      <div className="how-truth"><div className="how-truth-icon"><ShieldCheck size={21} /></div><div><span className="eyebrow">INFORMAÇÃO IMPORTANTE</span><h2>Sobre a prévia</h2><p>A prévia é uma simulação no navegador, não um arquivo final. Checkout e produção dependem de configuração e disponibilidade.</p></div></div>
      <Link to="/experiencias" className="button button-green how-cta">Explorar experiências <ArrowRight size={16} /></Link>
    </section>
  )
}

function ProductMedia({ product, className }: { product: Product; className: string }) {
  if (!product.previewVideo) return <img className={className} src={product.image} alt="" loading="lazy" />

  return (
    <video
      className={className}
      autoPlay
      controls={false}
      controlsList="nodownload nofullscreen noremoteplayback"
      disablePictureInPicture
      disableRemotePlayback
      loop
      muted
      playsInline
      preload="metadata"
      poster={product.image}
      aria-hidden="true"
      onContextMenu={(event) => event.preventDefault()}
    >
      <source src={product.previewVideo} type="video/mp4" />
    </video>
  )
}

function ProductCard({ product, index }: { product: Product; index: number }) {
  const Icon = productIcons[product.icon]
  return (
    <Link className={`product-card card-${index % 4}`} to={`/personalizar/${product.slug}`} aria-label={`Personalizar ${product.name}`}>
      <div className="product-image-wrap">
        <ProductMedia product={product} className="product-image" />
        <span className="image-shade" />{product.badge && <span className="product-badge"><Sparkles size={12} />{product.badge}</span>}<span className="product-image-icon"><Icon size={18} /></span>
      </div>
      <div className="product-info"><div className="product-category">{product.category} <span>·</span> feito para você</div><span className="product-title">{product.name}</span><p>{product.description}</p><div className="product-card-bottom"><strong>{formatPrice(product.price)}</strong><span className="round-arrow" aria-hidden="true"><ArrowUpRight size={17} /></span></div></div>
    </Link>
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
      <div className="detail-layout"><div className="detail-photo"><img src={product.image} alt="" /><span className="detail-photo-tag"><Icon size={14} /> {product.category}</span><div className="detail-photo-caption">UMA SURPRESA QUE COMEÇA COM UM NOME</div></div><div className="detail-copy"><span className="eyebrow">UMA EXPERIÊNCIA NOEL MÁGICO</span><h1>{product.name}</h1><p className="detail-description">{product.description}</p><strong className="detail-price">{formatPrice(product.price)}</strong><span className="detail-delivery"><Clock3 size={15} /> Pagamento via Pix · produção após confirmação</span><ul className="detail-features">{product.details.map((detail) => <li key={detail}><Check size={16} />{detail}</li>)}</ul>{product.needsPhoto && <p className="photo-disclaimer"><LockKeyhole size={15} /> O envio de fotos ainda não está disponível para pagamento.</p>}<Link className="button button-green detail-cta" to={`/personalizar/${product.slug}`}>Personalizar esta experiência <ArrowRight size={17} /></Link><span className="detail-no-account"><ShieldCheck size={14} /> Sem cadastro para começar</span></div></div>
    </section>
  )
}

export function CustomizePage({ onPreview }: { onPreview: (draft: PersonalizationDraft) => void }) {
  const { slug } = useParams()
  const navigate = useNavigate()
  const product = products.find((item) => item.slug === slug)
  const [fields, setFields] = useState<PersonalizationDraft>({ productSlug: slug ?? '', childName: '', pronunciation: '', age: '', achievements: '', interests: '', specialMessage: '', scenario: '', photoName: '' })
  const [photoError, setPhotoError] = useState(false)

  if (!product) return <NotFoundPage />

  const update = (field: keyof PersonalizationDraft, value: string) => setFields((current) => ({ ...current, [field]: value }))
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onPreview(fields)
    navigate('/previa')
  }

  return (
    <section className="page-width inner-page customize-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><Link to="/experiencias">Experiências</Link><span>/</span><span>Personalização</span></div>
      <div className="form-heading"><span className="eyebrow">PASSO 1 DE 2 · PERSONALIZE</span><h1>Vamos preparar<br /><em>uma surpresa especial.</em></h1><p>Conte só o que ajuda a deixar a mensagem com a cara da sua família.</p></div>
      <div className="personalize-layout"><form className="personalize-form" onSubmit={submit}>
        <div className="form-section"><div className="form-section-heading"><span>01</span><div><h2>Para quem é a surpresa?</h2><p>Todos os campos são opcionais.</p></div></div><div className="form-grid"><label className="field field-wide">Nome da criança <span className="optional-label">opcional</span><input maxLength={40} value={fields.childName} onChange={(event) => update('childName', event.target.value)} placeholder="Como ela é chamada?" /></label><label className="field">Como pronunciar? <span className="optional-label">opcional</span><input maxLength={60} value={fields.pronunciation} onChange={(event) => update('pronunciation', event.target.value)} placeholder="Ex.: Ma-ri-a" /></label><label className="field">Idade <span className="optional-label">opcional</span><input type="number" value={fields.age} onChange={(event) => update('age', event.target.value)} placeholder="Anos" /></label></div></div>
        <div className="form-section">
          <div className="form-section-heading"><span>02</span><div><h2>O que faz essa criança única?</h2><p>Compartilhe apenas o que quiser.</p></div></div>
          <div className="form-grid">
            <label className="field field-wide">Conquistas ou algo de que se orgulha <span className="optional-label">opcional</span><textarea maxLength={220} rows={3} value={fields.achievements} onChange={(event) => update('achievements', event.target.value)} placeholder="Uma gentileza, um desafio superado, algo novo que aprendeu…" /></label>
            <label className="field field-wide">O que a criança gosta? <span className="optional-label">opcional</span><textarea maxLength={220} rows={3} value={fields.interests} onChange={(event) => update('interests', event.target.value)} placeholder="Brinquedos, animais, esportes, desenhos, hobbies…" /></label>
            <label className="field field-wide">Mensagem especial <span className="optional-label">opcional</span><textarea maxLength={220} rows={3} value={fields.specialMessage} onChange={(event) => update('specialMessage', event.target.value)} placeholder="Algo que os pais gostariam que o Papai Noel dissesse…" /></label>
            <label className="field field-wide">Cenário <span className="optional-label">opcional</span><select value={fields.scenario} onChange={(event) => update('scenario', event.target.value)}><option value="">Sem preferência</option><option value="sala decorada">Sala decorada</option><option value="perto da árvore">Perto da árvore</option><option value="cantinho aconchegante">Cantinho aconchegante</option><option value="oficina do Papai Noel">Oficina do Papai Noel</option></select></label>
          </div>
        </div>
         {product.needsPhoto && <div className="form-section photo-form-section"><div className="form-section-heading"><span>03</span><div><h2>Escolha uma fotografia</h2><p>Opcional. Somente do ambiente ou da criança, conforme a experiência.</p></div></div><label className="upload-box"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file && file.size > 10 * 1024 * 1024) { event.currentTarget.value = ''; setPhotoError(true); update('photoName', ''); return } setPhotoError(false); update('photoName', file?.name ?? '') }} /><span className="upload-icon"><Camera size={19} /></span><span className="upload-copy"><b>{fields.photoName || 'Selecionar fotografia'}</b><small>JPG, PNG ou WebP · até 10 MB</small></span><span className="upload-button">Escolher arquivo</span></label>{photoError && <p className="photo-error" role="alert">Escolha uma imagem de até 10 MB.</p>}<p className="privacy-note"><LockKeyhole size={14} /> A foto permanece no seu dispositivo e não é enviada.</p></div>}
        <button className="button button-green form-submit" type="submit">Ver minha prévia <ArrowRight size={17} /></button><p className="form-footnote"><LockKeyhole size={14} /> Os dados ficam na memória desta sessão e não são enviados.</p>
      </form>
      <aside className="order-aside"><div className="aside-product-image"><ProductMedia product={product} className="aside-product-media" /></div><span className="eyebrow">SUA ESCOLHA</span><h3>{product.shortName}</h3><p>{product.description}</p><div className="aside-price"><span>Valor</span><strong>{formatPrice(product.price)}</strong></div><div className="aside-reminder"><Sparkles size={16} /><span>A prévia é ilustrativa. Pagamento Pix aparece no checkout quando habilitado.</span></div></aside></div>
    </section>
  )
}


export function PreviewPage({ draft }: { draft: PersonalizationDraft | null }) {
  if (!draft) return <EmptyDraftPage />
  const product = products.find((item) => item.slug === draft.productSlug)
  if (!product) return <EmptyDraftPage />

  const demoVideo = demoPreviewVideos[product.slug]
  const videoPreview = Boolean(demoVideo)
  const name = draft.childName.trim() || 'meu querido'
  return (
    <section className="page-width inner-page preview-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><Link to="/experiencias">Experiências</Link><span>/</span><span>Prévia</span></div>
      <div className="preview-heading"><span className="eyebrow">PASSO 2 DE 2 · CONFIRA COM CARINHO</span><h1>{videoPreview ? <>Assista à amostra<br /><em>da experiência em vídeo.</em></> : <>Uma mensagem<br /><em>quase pronta para o trenó.</em></>}</h1><p>{videoPreview ? 'Este vídeo é uma amostra demonstrativa, não foi personalizado e não é o arquivo final.' : 'Esta é uma simulação de roteiro, não um arquivo final de foto ou PDF.'}</p></div>
      <div className="preview-layout">{videoPreview && demoVideo ? <DemoVideoPreview video={demoVideo} /> : <article className="letter-preview"><div className="letter-top"><span>✦ NOEL MÁGICO</span><span>UMA PRÉVIA ILUSTRATIVA</span></div><div className="letter-star">✦</div><p className="letter-greeting">Ho, ho, ho, {name}!</p><p>Recebi notícias muito especiais sobre você. {draft.achievements ? `Soube que ${draft.achievements.trim().replace(/[.!?]+$/, '')} — isso merece um sorriso bem grande.` : 'Soube que seu coração está cheio de curiosidade e coisas boas.'}</p><p>Continue espalhando gentileza por onde passar. Estarei torcendo por você neste Natal!</p><p className="letter-signoff">Com carinho e um abraço apertado,<br /><span>Papai Noel</span></p><div className="letter-bottom"><span>NATAL 2026</span><span>PRÉVIA · NÃO É UM ARQUIVO FINAL</span></div></article>}
        <aside className="preview-aside"><div className="preview-summary"><span className="eyebrow">SUA EXPERIÊNCIA</span><div className="preview-product-row"><img src={product.image} alt="" /><div><b>{product.shortName}</b><span>{formatPrice(product.price)}</span></div></div><div className="summary-divider" /><p><Check size={15} /> Prévia ilustrativa no navegador</p><p><LockKeyhole size={15} /> Dados de compra enviados somente no checkout</p><p><Clock3 size={15} /> Produção após confirmação do pagamento</p></div><Link className="button button-green preview-continue" to="/checkout">Continuar para pagamento Pix <ArrowRight size={16} /></Link><Link className="back-link" to={`/personalizar/${product.slug}`}><ArrowLeft size={14} /> Voltar e editar</Link></aside></div>
    </section>
  )
}

function DemoVideoPreview({ video }: { video: { src: string; title: string } }) {
  return (
    <div className="video-preview-gallery">
      <figure className="video-preview-card">
        <div className="video-preview-frame">
          <video
            autoPlay
            controls={false}
            controlsList="nodownload nofullscreen noremoteplayback"
            disablePictureInPicture
            disableRemotePlayback
            loop
            muted
            playsInline
            preload="metadata"
            aria-label={`Amostra demonstrativa: ${video.title}`}
            onContextMenu={(event) => event.preventDefault()}
          >
            <source src={video.src} type="video/mp4" />
            Seu navegador não suporta reprodução de vídeo.
          </video>
          <div className="video-preview-watermark" aria-hidden="true"><span>DEMONSTRAÇÃO</span></div>
          <span className="video-preview-badge">AMOSTRA</span>
        </div>
      </figure>
    </div>
  )
}

type OrderProgressData = {
  paymentStatus: string
  productSlug: string
  productionStatus?: string
  productionProgress?: number
  productionStage?: string
  productionError?: string | null
  videoReady?: boolean
  workerOnline?: boolean
}
type CheckoutPayment = OrderProgressData & { orderId: string; pixCode: string; amountCents: number }
const checkoutPaymentStorageKey = 'noel-syncpay-payment'
const recentOrderStorageKey = 'noel-video-orders'

function rememberVideoOrder(orderId: string) {
  if (!/^[a-f\d]{32}$/i.test(orderId)) return
  try {
    const stored = JSON.parse(localStorage.getItem(recentOrderStorageKey) ?? '[]')
    const ids = Array.isArray(stored) ? stored.filter((value): value is string => typeof value === 'string' && /^[a-f\d]{32}$/i.test(value)) : []
    localStorage.setItem(recentOrderStorageKey, JSON.stringify([orderId, ...ids.filter((id) => id !== orderId)].slice(0, 10)))
  } catch {}
}

function readRecentVideoOrders(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(recentOrderStorageKey) ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && /^[a-f\d]{32}$/i.test(id)).slice(0, 10) : []
  } catch {
    return []
  }
}

function useOrderProgress(orderId: string | null) {
  const [data, setData] = useState<(OrderProgressData & { orderId: string }) | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    if (!orderId || !/^[a-f\d]{32}$/i.test(orderId)) return
    setLoading(true)
    try {
      const response = await fetch(`/api/checkout/orders/${orderId}`, { credentials: 'same-origin' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Pedido não encontrado nesta sessão.')
      setData((current) => JSON.stringify(current) === JSON.stringify(result) ? current : result)
      setError('')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Não foi possível consultar o pedido.')
    } finally {
      setLoading(false)
    }
  }, [orderId])
  useEffect(() => {
    if (!orderId) return
    const timer = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(timer)
  }, [orderId, refresh])
  useEffect(() => {
    if (!orderId || data?.videoReady || (data && data.productSlug !== 'video-papai-noel')) return
    const timer = window.setInterval(() => void refresh(), 15_000)
    return () => window.clearInterval(timer)
  }, [orderId, refresh, data])
  return { data, loading, error, refresh }
}

function VideoOrderExperience({ orderId, data, onRetry }: {
  orderId: string; data: OrderProgressData | null; onRetry?: () => Promise<void>
}) {
  const [visualProgress, setVisualProgress] = useState(5)
  const [sharing, setSharing] = useState(false)
  const [message, setMessage] = useState('')
  const status = data?.productionStatus ?? 'received'
  const serverProgress = Math.max(0, Math.min(95, Number(data?.productionProgress ?? 5)))
  const isWorking = status === 'preparing' && data?.workerOnline === true

  useEffect(() => {
    if (!isWorking) return
    const timer = window.setInterval(() => {
      setVisualProgress((current) => Math.min(90, Math.max(current + 0.12, serverProgress)))
    }, 900)
    return () => window.clearInterval(timer)
  }, [isWorking, serverProgress])

  const safeProgress = status === 'completed' ? 100 : status === 'awaiting_review' ? 95
    : isWorking ? Math.min(90, Math.max(serverProgress, visualProgress)) : Math.min(15, serverProgress)
  const messages = [
    'Ho, ho, ho! Recebi seu pedido!',
    'Preparando uma surpresa especial...',
    'Colocando o nome da criança na lista mágica...',
    'Gravando uma mensagem cheia de carinho...',
    'Finalizando a magia do Natal...',
  ]
  const messageIndex = Math.min(4, Math.floor(safeProgress / 20))
  const headline = status === 'completed' ? 'Sua surpresa está pronta!'
    : status === 'awaiting_review' ? 'Seu vídeo está em revisão final.'
      : status === 'failed' ? 'A preparação precisa de uma nova tentativa.'
        : status === 'received' ? 'Seu pedido foi recebido.' : messages[messageIndex]
  const retryAllowed = ['failed', 'received'].includes(status) && data?.workerOnline === true && onRetry

  const shareVideo = async () => {
    if (!navigator.share || !navigator.canShare) {
      setMessage('Baixe o vídeo para compartilhar pelo seu aplicativo favorito.')
      return
    }
    setSharing(true)
    setMessage('')
    try {
      const response = await fetch(`/api/checkout/orders/${orderId}/video`, { credentials: 'same-origin' })
      if (!response.ok) throw new Error('O vídeo não está disponível para compartilhamento.')
      const blob = await response.blob()
      if (blob.size > 50 * 1024 * 1024) throw new Error('O arquivo é grande demais para compartilhar daqui. Baixe e compartilhe pelo dispositivo.')
      const file = new File([blob], `noel-magico-${orderId}.mp4`, { type: 'video/mp4' })
      const shareData = { files: [file], title: 'Minha surpresa de Natal', text: 'Uma mensagem especial do Papai Noel.' }
      if (!navigator.canShare(shareData)) throw new Error('Seu navegador não permite compartilhar este arquivo. Baixe para continuar.')
      await navigator.share(shareData)
    } catch (shareError) {
      if (shareError instanceof Error && shareError.name === 'AbortError') return
      setMessage(shareError instanceof Error ? shareError.message : 'Não foi possível compartilhar o vídeo.')
    } finally {
      setSharing(false)
    }
  }

  return <section className={`christmas-order-card ${status === 'completed' ? 'is-complete' : ''}`} aria-live="polite">
    <div className="christmas-snow" aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <span key={index} className={`snowflake snowflake-${index + 1}`}>❄</span>)}</div>
    <div className="christmas-order-art" aria-hidden="true"><span className="christmas-star star-one">✦</span><span className="christmas-santa">🎅</span><span className="christmas-gift gift-one">🎁</span><span className="christmas-gift gift-two">🎁</span><span className="christmas-star star-two">✧</span></div>
    <span className="eyebrow">PEDIDO {orderId}</span>
    <h2>{headline}</h2>
    {status === 'received' && <p>{data?.workerOnline ? 'Seu pedido está registrado e aguarda entrada segura na fila.' : 'Seu pedido segue registrado. A equipe iniciará a preparação quando o worker estiver disponível.'}</p>}
    {status === 'preparing' && data?.workerOnline !== true && <p>A produção automática está offline. Seu pedido continua salvo e pode seguir por revisão manual.</p>}
    {status === 'awaiting_review' && <p>O arquivo foi gerado de verdade. A equipe revisa resultado antes de liberar download.</p>}
    {status === 'failed' && <p>Não liberamos arquivo incompleto. Consulte o status novamente ou tente quando produção estiver online.</p>}
    {status !== 'completed' && <div className="christmas-progress-wrap"><div className="christmas-progress-label"><span>{status === 'awaiting_review' ? 'Revisão administrativa' : status === 'received' ? 'Pedido registrado' : 'Preparação'}</span><strong>{safeProgress}%</strong></div><progress max="100" value={safeProgress} aria-label={`Preparação do vídeo: ${safeProgress}%`} /><p>{status === 'awaiting_review' ? '100% aparece após aprovação e liberação real.' : 'O indicador é visual e nunca confirma arquivo pronto.'}</p></div>}
    {status === 'completed' && data?.videoReady && <div className="christmas-result">
      <video src={`/api/checkout/orders/${orderId}/video`} controls playsInline preload="metadata" aria-label="Prévia do vídeo personalizado" />
      <div className="christmas-result-actions"><a className="button button-green" href={`/api/checkout/orders/${orderId}/download`}><ArrowDown size={16} /> Baixar meu vídeo</a><button className="button button-share" type="button" disabled={sharing} onClick={() => void shareVideo()}>{sharing ? 'Preparando…' : 'Compartilhar vídeo'}</button></div>
      <p>Sua surpresa está pronta!</p>
    </div>}
    {retryAllowed && <button className="button button-green christmas-retry" type="button" onClick={() => void onRetry?.().catch((retryError) => setMessage(retryError instanceof Error ? retryError.message : 'Nova tentativa indisponível.'))}>Tentar preparar novamente</button>}
    {message && <p className="christmas-feedback" role="status">{message}</p>}
    <Link className="christmas-order-link" to={`/pedido/${orderId}`}>Acompanhar este pedido depois</Link>
  </section>
}

function readStoredCheckoutPayment(): CheckoutPayment | null {
  try {
    const value = sessionStorage.getItem(checkoutPaymentStorageKey)
    if (!value) return null
    const payment = JSON.parse(value) as Partial<CheckoutPayment>
    if (typeof payment.orderId !== 'string' || !/^[a-f\d]{32}$/i.test(payment.orderId)
        || typeof payment.pixCode !== 'string' || !payment.pixCode
        || typeof payment.paymentStatus !== 'string' || typeof payment.productSlug !== 'string'
        || !Number.isSafeInteger(payment.amountCents)) return null
    return payment as CheckoutPayment
  } catch {
    return null
  }
}

function getCheckoutIdempotencyKey(productSlug: string) {
  const storageKey = `noel-syncpay-idempotency:${productSlug}`
  try {
    const existing = sessionStorage.getItem(storageKey)
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing
    const next = crypto.randomUUID()
    sessionStorage.setItem(storageKey, next)
    return next
  } catch {
    return crypto.randomUUID()
  }
}

export function CheckoutPage({ draft }: { draft: PersonalizationDraft | null }) {
  const product = draft ? products.find((item) => item.slug === draft.productSlug) : undefined
  const navigate = useNavigate()
  const [checkoutEnabled, setCheckoutEnabled] = useState<boolean | null>(null)
  const [videoFulfillmentReady, setVideoFulfillmentReady] = useState<boolean | null>(null)
  const [checkoutStatusMessage, setCheckoutStatusMessage] = useState('')
  const [customer, setCustomer] = useState({ name: '', email: '', document: '', phone: '' })
  const [consent, setConsent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [payment, setPayment] = useState<CheckoutPayment | null>(readStoredCheckoutPayment)
  const [paymentVerified, setPaymentVerified] = useState(false)
  const [qrCode, setQrCode] = useState('')
  const [copied, setCopied] = useState(false)
  const checkoutProduct = product ?? products.find((item) => item.slug === payment?.productSlug)
  const paymentOrderId = payment?.orderId
  const currentPaymentStatus = payment?.paymentStatus

  useEffect(() => {
    try {
      if (payment) sessionStorage.setItem(checkoutPaymentStorageKey, JSON.stringify(payment))
      else sessionStorage.removeItem(checkoutPaymentStorageKey)
    } catch {}
  }, [payment])

  useEffect(() => {
    if (payment?.productSlug === 'video-papai-noel') rememberVideoOrder(payment.orderId)
  }, [payment?.orderId, payment?.productSlug])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 5_000)
    fetch('/api/checkout/status', { signal: controller.signal })
      .then((response) => {
        if (response.status === 404) throw new Error('A rota /api/checkout/status não está publicada neste domínio.')
        if (!response.ok) throw new Error(`O servidor de pagamento respondeu com HTTP ${response.status}.`)
        return response.json()
      })
      .then((data: { enabled?: boolean; databaseReady?: boolean | null; videoFulfillmentReady?: boolean }) => {
        if (!active) return
        const enabled = data.enabled === true
        setCheckoutEnabled(enabled)
        setVideoFulfillmentReady(data.videoFulfillmentReady === true)
        setCheckoutStatusMessage(data.databaseReady === false
          ? 'O banco ou as tabelas do checkout não estão acessíveis. Confira a configuração do Supabase em produção.'
          : data.videoFulfillmentReady !== true
            ? 'A migration de produção do vídeo ainda não está aplicada neste banco.'
          : enabled ? '' : 'O servidor ainda não habilitou o pagamento Pix.')
      })
      .catch((statusError: unknown) => {
        if (!active) return
        setCheckoutEnabled(false)
        setCheckoutStatusMessage(statusError instanceof Error && statusError.name === 'AbortError'
          ? 'A verificação do pagamento excedeu o tempo limite.'
          : statusError instanceof Error ? statusError.message : 'Não foi possível consultar o servidor de pagamento.')
      })
      .finally(() => window.clearTimeout(timeout))
    return () => { active = false; window.clearTimeout(timeout); controller.abort() }
  }, [])

  useEffect(() => {
    if (!payment?.pixCode) return
    let active = true
    QRCode.toDataURL(payment.pixCode, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 240,
      color: { dark: '#17392c', light: '#ffffff' },
    }).then((value) => { if (active) setQrCode(value) }).catch(() => { if (active) setQrCode('') })
    return () => { active = false }
  }, [payment?.pixCode])

  useEffect(() => {
    const failedStatuses = ['failed', 'refused', 'three_ds_failed', 'refunding', 'refunded', 'chargeback', 'med']
    const settled = paymentVerified && (failedStatuses.includes(currentPaymentStatus ?? '')
      || (currentPaymentStatus === 'completed' && payment?.productSlug !== 'video-papai-noel')
      || (currentPaymentStatus === 'completed' && payment?.videoReady === true))
    if (!paymentOrderId || settled) return
    let active = true
    const checkStatus = async () => {
      try {
        const response = await fetch(`/api/checkout/orders/${paymentOrderId}`, { credentials: 'same-origin' })
        if (!response.ok) return
        const data = await response.json()
        if (active && data.orderId === paymentOrderId && typeof data.pixCode === 'string'
            && typeof data.paymentStatus === 'string' && typeof data.productSlug === 'string'
            && Number.isSafeInteger(data.amountCents)) {
          setPayment({
            orderId: data.orderId,
            pixCode: data.pixCode,
            paymentStatus: data.paymentStatus,
            productSlug: data.productSlug,
            amountCents: data.amountCents,
            productionStatus: data.productionStatus,
            productionProgress: data.productionProgress,
            productionStage: data.productionStage,
            productionError: data.productionError,
            videoReady: data.videoReady,
            workerOnline: data.workerOnline,
          })
          setPaymentVerified(true)
        }
      } catch {}
    }
    void checkStatus()
    const timer = window.setInterval(checkStatus, 15_000)
    return () => { active = false; window.clearInterval(timer) }
  }, [paymentOrderId, paymentVerified, currentPaymentStatus, payment?.productSlug, payment?.videoReady])

  const updateCustomer = (field: keyof typeof customer, value: string) => {
    setCustomer((current) => ({ ...current, [field]: value }))
  }

  const submitPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!product || !draft || checkoutEnabled !== true || !consent) return
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/checkout/pix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: getCheckoutIdempotencyKey(product.slug),
          productSlug: product.slug,
          customer,
          personalization: draft,
          parentalConsent: consent,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Não foi possível criar a cobrança Pix.')
      setPayment({ orderId: data.orderId, pixCode: data.pixCode, paymentStatus: data.paymentStatus, productSlug: product.slug, amountCents: data.amountCents })
      setPaymentVerified(true)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Não foi possível criar a cobrança Pix.')
    } finally {
      setLoading(false)
    }
  }

  const copyPixCode = async () => {
    if (!payment || !paymentVerified) return
    try {
      await navigator.clipboard.writeText(payment.pixCode)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione e copie o código Pix.')
    }
  }

  const retryProduction = async () => {
    if (!payment) return
    const response = await fetch(`/api/checkout/orders/${payment.orderId}/retry`, {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}',
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? 'Nova tentativa indisponível.')
    const statusResponse = await fetch(`/api/checkout/orders/${payment.orderId}`, { credentials: 'same-origin' })
    const statusData = await statusResponse.json()
    if (!statusResponse.ok) throw new Error(statusData.error ?? 'Status do pedido indisponível.')
    setPayment((current) => current ? { ...current, ...statusData } : current)
  }

  const paymentConfirmed = paymentVerified && payment?.paymentStatus === 'completed'
  const paymentFailed = paymentVerified && ['failed', 'refused', 'three_ds_failed', 'refunding', 'refunded', 'chargeback', 'med'].includes(payment?.paymentStatus ?? '')
  const startAnotherPurchase = () => {
    if (payment) {
      const nextKey = crypto.randomUUID()
      try { sessionStorage.setItem(`noel-syncpay-idempotency:${payment.productSlug}`, nextKey) } catch {}
    }
    setPayment(null)
    setPaymentVerified(false)
    setQrCode('')
    if (paymentConfirmed) navigate('/experiencias')
  }

  return (
    <section className="page-width inner-page checkout-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Checkout</span></div>
      <div className="checkout-shell">
        <div className="checkout-main">
          <span className="eyebrow">PAGAMENTO SEGURO · PIX</span>
          {payment ? (
            <div className="pix-payment-panel">
              <div className={paymentConfirmed ? 'checkout-status payment-status-success' : paymentFailed ? 'checkout-status payment-status-error' : 'checkout-status'}>
                <span className="status-icon">{paymentConfirmed ? <Check size={21} /> : paymentFailed ? <LockKeyhole size={21} /> : <QrCode size={21} />}</span>
                <div><b>{!paymentVerified ? 'Verificando pedido' : paymentConfirmed ? 'Pagamento confirmado' : paymentFailed ? 'Pagamento não confirmado' : 'Pix aguardando pagamento'}</b><p>Pedido {payment.orderId}</p></div>
              </div>
              {!paymentVerified ? <p className="payment-followup">Estamos confirmando o status com o servidor antes de exibir os dados do Pix.</p> : paymentConfirmed ? <>
                <p className="payment-followup">Recebemos a confirmação da SyncPay. Guarde o número do pedido para falar com o atendimento.</p>
                {payment.productSlug === 'video-papai-noel' && <VideoOrderExperience orderId={payment.orderId} data={payment} onRetry={retryProduction} />}
              </> : paymentFailed ? <p className="payment-followup">Este Pix não foi confirmado. Você pode iniciar uma nova cobrança.</p> : <>
                <p className="pix-instructions">Leia o QR Code no aplicativo do banco ou copie o código Pix.</p>
                {qrCode && <img className="pix-qr-code" src={qrCode} alt="QR Code Pix para pagamento" />}
                <button className="button button-green pix-copy-button" type="button" onClick={copyPixCode}><Copy size={16} />{copied ? 'Código copiado' : 'Copiar código Pix'}</button>
                <textarea className="pix-code-field" readOnly rows={4} aria-label="Código Pix copia e cola" value={payment.pixCode} onFocus={(event) => event.currentTarget.select()} />
                <p className="payment-followup">A página confirma o pagamento automaticamente. Não pague mais de uma vez.</p>
              </>}
              {(paymentConfirmed || paymentFailed) && <button className="button button-green checkout-new-purchase" type="button" onClick={startAnotherPurchase}>{paymentConfirmed ? 'Comprar outra experiência' : 'Tentar outro Pix'}</button>}
            </div>
          ) : !product || !draft ? <div className="checkout-status"><span className="status-icon"><LockKeyhole size={21} /></span><div><b>Escolha uma experiência</b><p>Selecione e personalize uma experiência antes de continuar.</p></div></div> : product.needsPhoto ? <div className="checkout-status"><span className="status-icon"><LockKeyhole size={21} /></span><div><b>Envio de foto ainda não disponível</b><p>Esta experiência depende de uma foto. Não é possível cobrar por ela até o upload seguro ser configurado.</p></div></div> : checkoutEnabled === false || (product.slug === 'video-papai-noel' && videoFulfillmentReady === false) ? (
            <div className="checkout-status"><span className="status-icon"><LockKeyhole size={21} /></span><div><b>{product.slug === 'video-papai-noel' && videoFulfillmentReady === false ? 'Produção de vídeo ainda não configurada' : 'Checkout Pix ainda não habilitado'}</b><p>{checkoutStatusMessage || 'O pagamento será liberado quando a API, o banco e as configurações do servidor estiverem prontos.'}</p></div></div>
          ) : checkoutEnabled === null ? (
            <div className="checkout-status"><span className="status-icon"><QrCode size={21} /></span><div><b>Verificando o checkout</b><p>Estamos verificando a disponibilidade do pagamento Pix.</p></div></div>
          ) : (
            <form className="checkout-form" onSubmit={submitPayment}>
              <h2>Dados de quem está comprando</h2>
              <div className="checkout-fields">
                <label className="field field-wide">Nome completo<input required autoComplete="name" maxLength={160} value={customer.name} onChange={(event) => updateCustomer('name', event.target.value)} /></label>
                <label className="field">E-mail (opcional)<input type="email" autoComplete="email" maxLength={254} value={customer.email} onChange={(event) => updateCustomer('email', event.target.value)} /></label>
                <label className="field">CPF<input required inputMode="numeric" autoComplete="off" maxLength={14} value={customer.document} onChange={(event) => updateCustomer('document', event.target.value)} placeholder="000.000.000-00" /></label>
                <label className="field field-wide">Celular com DDD (opcional)<input type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={customer.phone} onChange={(event) => updateCustomer('phone', event.target.value)} placeholder="(11) 99999-9999" /></label>
              </div>
              <label className="checkout-consent"><input type="checkbox" required checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>Sou adulto responsável e tenho autorização para fornecer as informações deste pedido.</span></label>
              {error && <p className="checkout-error" role="alert">{error}</p>}
              <button className="button button-green checkout-submit" type="submit" disabled={loading}>{loading ? 'Criando Pix…' : <>Gerar Pix de {formatPrice(product.price)} <ArrowRight size={16} /></>}</button>
              <p className="checkout-privacy"><LockKeyhole size={14} /> E-mail e celular são opcionais. Se informados, são enviados à SyncPay para processar o Pix e prestar suporte em caso de erro; não armazenamos esses contatos no nosso banco. Guardamos pedido e personalização para preparar o vídeo.</p>
            </form>
          )}
          {!payment && error && <p className="checkout-error" role="alert">{error}</p>}
          <Link className="back-link checkout-back-link" to="/experiencias"><ArrowLeft size={14} /> Voltar às experiências</Link>
        </div>
        <aside className="checkout-summary">
          <span className="eyebrow">RESUMO DA EXPERIÊNCIA</span>
           {checkoutProduct && (draft || (payment && paymentVerified)) ? <><div className="checkout-product"><img src={checkoutProduct.image} alt="" /><div><b>{checkoutProduct.shortName}</b><span>{draft ? (draft.childName.trim() ? `Para ${draft.childName}` : 'Sem nome informado') : `Pedido ${payment?.orderId}`}</span></div></div><div className="summary-divider" /><div className="summary-line"><span>Experiência digital</span><span>{formatPrice(payment?.amountCents ? payment.amountCents / 100 : checkoutProduct.price)}</span></div><div className="summary-total"><b>Total</b><strong>{formatPrice(payment?.amountCents ? payment.amountCents / 100 : checkoutProduct.price)}</strong></div></> : <><p className="no-order-text">Não há experiência selecionada nesta sessão.</p><Link to="/experiencias" className="text-link">Escolher uma experiência <ArrowRight size={15} /></Link></>}
        </aside>
      </div>
    </section>
  )
}

export function OrdersPage() {
  const navigate = useNavigate()
  const [orderCode, setOrderCode] = useState('')
  const [recentOrders] = useState(readRecentVideoOrders)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (/^[a-f\d]{32}$/i.test(orderCode.trim())) navigate(`/pedido/${orderCode.trim()}`)
  }
  return <section className="page-width inner-page orders-page"><div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Meus pedidos</span></div><div className="orders-layout"><div className="orders-copy"><span className="eyebrow">ACOMPANHAMENTO</span><h1>Sua surpresa,<br /><em>em cada etapa.</em></h1><p>Consulte status usando mesmo navegador e sessão usados na compra.</p></div><aside className="orders-lookup"><span className="eyebrow">CONSULTA PRIVADA</span><h2>Encontrar pedido</h2><form className="orders-lookup-form" onSubmit={submit}><label className="field">Código do pedido<input required inputMode="text" autoComplete="off" pattern="[a-fA-F0-9]{32}" maxLength={32} value={orderCode} onChange={(event) => setOrderCode(event.target.value)} placeholder="32 caracteres" /></label><button className="button button-green" type="submit">Consultar pedido <ArrowRight size={16} /></button></form><p>O código fica no checkout e nesta lista neste navegador. A consulta exige sessão da compra.</p>{recentOrders.length > 0 && <div className="recent-order-list"><b>Pedidos recentes neste dispositivo</b>{recentOrders.map((code) => <Link key={code} to={`/pedido/${code}`}>Pedido {code} <ArrowRight size={14} /></Link>)}</div>}<Link className="text-link" to="/experiencias">Explorar experiências <ArrowRight size={15} /></Link></aside></div></section>
}
export function OrderStatusPage() {
  const { code } = useParams()
  const status = useOrderProgress(code ?? null)
  const validCode = /^[a-f\d]{32}$/i.test(code ?? '')
  return <section className="page-width inner-page simple-page"><div className="breadcrumb"><Link to="/">Início</Link><span>/</span><Link to="/pedidos">Meus pedidos</Link><span>/</span><span>Acompanhamento</span></div><div className="simple-card order-status-page"><span className="simple-icon"><Clock3 size={22} /></span><span className="eyebrow">ACOMPANHAMENTO</span><h1>Seu pedido,<br /><em>com cuidado.</em></h1>{!validCode ? <p>O código do pedido é inválido.</p> : status.loading && !status.data ? <p>Consultando pedido seguro…</p> : status.error ? <><p>{status.error}</p><div className="notice-box"><LockKeyhole size={17} /><span>Abra pedido neste navegador usado na compra.</span></div></> : status.data?.productSlug === 'video-papai-noel' ? <VideoOrderExperience orderId={status.data.orderId} data={status.data} onRetry={async () => {
    const response = await fetch(`/api/checkout/orders/${status.data!.orderId}/retry`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? 'Nova tentativa indisponível.')
    await status.refresh()
  }} /> : status.data ? <><p>Pagamento: {status.data.paymentStatus}. Pedido {status.data.orderId}.</p><Link to="/experiencias" className="button button-green">Voltar ao catálogo <ArrowRight size={16} /></Link></> : <p>Consulta aguardando resposta do servidor.</p>}<Link to="/pedidos" className="text-link">Consultar outro pedido <ArrowRight size={15} /></Link></div></section>
}

export function FaqPage() {
  return <section className="page-width inner-page faq-page"><div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Perguntas frequentes</span></div><div className="page-intro"><span className="eyebrow">TUDO ÀS CLARAS</span><h1>Boas perguntas.<br /><em>Respostas honestas.</em></h1><p>Informações sobre personalização, privacidade, compras e entrega.</p></div><div className="faq-list">{faqItems.map(([question, answer]) => <details className="faq-item" key={question}><summary>{question}<ChevronDown size={18} /></summary><p>{answer}</p></details>)}</div><div className="faq-contact"><CircleHelp size={19} /><span>Ficou com outra dúvida?</span><Link to="/contato">Informações de atendimento <ArrowUpRight size={14} /></Link></div></section>
}

export function ContactPage() {
  return <section className="page-width inner-page simple-page"><div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>Contato e suporte</span></div><div className="simple-card"><span className="simple-icon"><Mail size={22} /></span><span className="eyebrow">ATENDIMENTO AO CLIENTE</span><h1>Estamos aqui<br /><em>para ajudar.</em></h1><p>O canal oficial de atendimento será informado quando as compras pelo site estiverem disponíveis.</p><div className="notice-box"><ShieldCheck size={17} /><span>Não envie dados pessoais ou de pagamento por canais não oficiais.</span></div><Link to="/faq" className="button button-green">Consultar dúvidas frequentes <ArrowRight size={16} /></Link></div></section>
}

export function LegalPage({ type }: { type: 'terms' | 'privacy' }) {
  const privacy = type === 'privacy'
  return (
    <section className="page-width inner-page legal-page">
      <div className="breadcrumb"><Link to="/">Início</Link><span>/</span><span>{privacy ? 'Política de privacidade' : 'Termos de uso'}</span></div>
      <span className="eyebrow">INFORMAÇÕES LEGAIS</span>
      <h1>{privacy ? 'Privacidade com cuidado.' : 'Termos claros, sem surpresas.'}</h1>
      <p className="legal-warning"><ShieldCheck size={17} /> Revise estes textos com assessoria jurídica antes de habilitar vendas.</p>
      {privacy ? (
        <div className="legal-copy">
          <h2>1. Escopo desta política</h2>
          <p>Esta política explica como a Noel Mágico trata informações durante a navegação, a personalização de uma experiência e, quando disponível, a realização e o acompanhamento de um pedido.</p>
          <h2>2. Informações tratadas e finalidades</h2>
          <p>Podem ser tratadas informações fornecidas voluntariamente em formulários, dados necessários para identificar e acompanhar um pedido, dados de pagamento processados pelo provedor e informações técnicas básicas da sessão. Esses dados servem para apresentar a prévia, registrar o pedido, confirmar o pagamento, organizar a produção manual, prestar atendimento e proteger o funcionamento do serviço.</p>
          <p>As informações de personalização são usadas apenas para preparar a experiência solicitada e atender ao pedido. Não são usadas nesta versão para publicidade comportamental.</p>
          <h2>3. Pagamentos e prestadores</h2>
          <p>Quando o checkout estiver habilitado, a SyncPay processará a cobrança Pix. O servidor consulta a transação junto ao provedor antes de atualizar o status do pedido; uma notificação recebida, isoladamente, não confirma o pagamento.</p>
          <p>O banco de dados guarda o pedido, o status do pagamento e a personalização necessários para preparar o vídeo. E-mail e celular são opcionais; se informados, são enviados à SyncPay, mas não ficam armazenados no banco da Noel Mágico. Prestadores podem aplicar suas próprias políticas de privacidade.</p>
          <h2>4. Fotografias e informações de crianças</h2>
          <p>Nesta versão, selecionar uma fotografia não envia o arquivo ao servidor. Experiências que dependem do envio de uma foto não devem ser contratadas até que esse recurso esteja disponível e suas condições sejam informadas.</p>
          <p>O serviço é destinado à contratação por adultos responsáveis. A pessoa adulta deve ter autorização para fornecer informações relacionadas a crianças, limitar o conteúdo ao necessário e evitar informações sensíveis.</p>
          <h2>5. Sessão, armazenamento e segurança</h2>
          <p>Um cookie técnico pode manter a sessão necessária para associar a consulta ao pedido. Ele não é usado para rastreamento publicitário. Medidas técnicas e administrativas são adotadas para reduzir acesso, alteração ou divulgação indevidos; nenhum serviço conectado à internet pode garantir risco zero.</p>
          <h2>6. Retenção e direitos</h2>
          <p>As informações devem ser mantidas somente pelo período necessário para atender ao pedido, cumprir obrigações legais e proteger direitos. Os prazos específicos de retenção e eliminação precisam ser definidos antes da abertura das vendas.</p>
          <p>Pedidos de acesso, correção ou exclusão poderão ser feitos pelo canal oficial de atendimento, que deverá ser publicado antes da abertura das compras. Direitos previstos na legislação aplicável permanecem preservados.</p>
          <h2>7. Atualizações</h2>
          <p>Esta política poderá mudar quando o serviço, seus recursos ou suas obrigações mudarem. A versão vigente ficará disponível nesta página; alterações relevantes devem ser informadas de forma clara.</p>
        </div>
      ) : (
        <div className="legal-copy">
          <h2>1. Uso do site</h2>
          <p>O site permite conhecer as experiências Noel Mágico, preencher uma personalização e visualizar uma prévia ilustrativa. A navegação e a criação de uma prévia não concluem uma compra.</p>
          <h2>2. Contratação responsável</h2>
          <p>A contratação deve ser feita por uma pessoa adulta. Ao fornecer informações relacionadas a uma criança, a pessoa responsável declara ter autorização para fazê-lo e se compromete a compartilhar somente o necessário, sem conteúdo sensível ou inadequado.</p>
          <h2>3. Produtos, imagens e prévias</h2>
          <p>Imagens e vídeos exibidos no catálogo são demonstrações das experiências disponíveis. A prévia feita no navegador é uma simulação; não é o arquivo personalizado final, não garante reprodução idêntica e não representa uma entrega.</p>
          <h2>4. Pedido e pagamento</h2>
          <p>Preços, descrição do produto, formato, prazo e condições aplicáveis devem ser conferidos antes da confirmação do pedido. O checkout pode ficar indisponível enquanto a integração estiver desativada.</p>
          <p>Quando disponível, o Pix é processado pela SyncPay. O pedido só será considerado pago após validação da transação pelo servidor. Um Pix pendente ou uma prévia não iniciam a produção nem liberam um arquivo final.</p>
          <h2>5. Produção e entrega</h2>
          <p>A produção do conteúdo personalizado é manual e começa após a confirmação do pagamento. O arquivo final não é gerado nem enviado automaticamente pelo site. Prazo, formato e canal de entrega devem ser apresentados antes da compra.</p>
          <h2>6. Cancelamentos e atendimento</h2>
          <p>Condições de cancelamento, reembolso, correção do material e atendimento devem ser informadas antes da abertura das vendas. Direitos garantidos pela legislação aplicável não são limitados por estes termos. O canal oficial de suporte será publicado quando estiver disponível.</p>
          <h2>7. Uso de conteúdo</h2>
          <p>Quem envia conteúdo deve ter autorização para usá-lo e compartilhá-lo. Marcas, textos, vídeos, imagens e demais materiais do site não podem ser copiados, revendidos ou utilizados fora das permissões legais ou expressamente concedidas.</p>
          <h2>8. Disponibilidade e alterações</h2>
          <p>Recursos podem mudar ou ficar temporariamente indisponíveis por manutenção, segurança ou ajustes do serviço. Mudanças relevantes nestes termos serão publicadas nesta página e não retiram direitos previstos em lei.</p>
        </div>
      )}
    </section>
  )
}

export function NotFoundPage() {
  return <section className="page-width inner-page simple-page"><div className="simple-card"><span className="eyebrow">OPS, A MAGIA SE PERDEU</span><h1>Essa página<br /><em>não está no mapa.</em></h1><p>Volte ao início ou escolha uma experiência do catálogo.</p><Link to="/" className="button button-green">Voltar ao início <ArrowRight size={16} /></Link></div></section>
}

function HomeFaq() {
  return <section className="home-faq-section"><FairyLights /><div className="page-width"><div className="home-faq-heading"><span className="eyebrow">DÚVIDAS SINCERAS</span><h2>O que você precisa<br /><em>saber antes de começar.</em></h2><p>Informações claras sobre compra, privacidade e entrega.</p></div><div className="home-faq-layout"><div className="faq-list home-faq-list">{faqItems.map(([question, answer]) => <details className="faq-item" key={question}><summary>{question}<ChevronDown size={18} /></summary><p>{answer}</p></details>)}</div><aside className="home-faq-aside"><span className="faq-aside-star">✦</span><span className="eyebrow">PRÉVIA PERSONALIZADA</span><h3>Explore e personalize.</h3><p>Monte uma simulação no navegador. O checkout Pix depende da configuração do servidor.</p><Link to="/como-funciona">Veja como funciona <ArrowRight size={15} /></Link></aside></div></div></section>
}
function ClosingCallout() {
  return <section className="closing-callout page-width"><span className="closing-star">✦</span><span className="eyebrow">A MAGIA COMEÇA COM UMA HISTÓRIA</span><h2>Qual é a história<br /><em>que merece ser lembrada?</em></h2><Link className="button button-gold" to="/experiencias">Escolher uma experiência <ArrowRight size={16} /></Link><span className="closing-footnote">Sem cadastro · Prévia no navegador</span></section>
}

function EmptyDraftPage() {
  const navigate = useNavigate()
  return <section className="page-width inner-page simple-page"><div className="simple-card"><span className="simple-icon"><Sparkles size={22} /></span><span className="eyebrow">SUA PRÉVIA</span><h1>Vamos começar<br /><em>com uma escolha.</em></h1><p>Sua prévia não está aberta. Escolha uma experiência para montar uma nova prévia.</p><button className="button button-green" onClick={() => navigate('/experiencias')}>Ver experiências <ArrowRight size={16} /></button></div></section>
}
