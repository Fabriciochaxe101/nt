import { useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { ArrowUpRight, LockKeyhole, Menu, Snowflake, X } from 'lucide-react'

export function SiteLayout() {
  return (
    <div className="site-shell">
      <Header />
      <main className="site-main"><Outlet /></main>
      <Footer />
    </div>
  )
}

function Header() {
  const [open, setOpen] = useState(false)
  const closeMenu = () => setOpen(false)

  return (
    <>
      <div className="announcement"><Snowflake size={13} /> Prévia no navegador · Checkout Pix pela SyncPay</div>
      <header className="site-header">
        <div className="header-inner">
          <Link to="/" className="brand" onClick={closeMenu} aria-label="Noel Mágico, início">
            <span className="brand-mark"><span>✦</span></span>
            <span className="brand-words">noel<span>mágico</span><small>uma surpresa feita para acreditar</small></span>
          </Link>
          <button className="menu-toggle" aria-label={open ? 'Fechar menu' : 'Abrir menu'} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <X size={22} /> : <Menu size={22} />}
          </button>
          <nav className={open ? 'main-nav is-open' : 'main-nav'} aria-label="Navegação principal">
            <NavLink to="/experiencias" onClick={closeMenu}>Experiências</NavLink>
            <NavLink to="/como-funciona" onClick={closeMenu}>Como funciona</NavLink>
            <NavLink to="/faq" onClick={closeMenu}>Dúvidas</NavLink>
            <NavLink to="/pedidos" className="orders-link" onClick={closeMenu}>Meus pedidos <ArrowUpRight size={14} /></NavLink>
          </nav>
        </div>
      </header>
    </>
  )
}

function Footer() {
  return (
    <footer className="site-footer simple-site-footer">
      <FairyLights />
      <div className="footer-main page-width">
        <div className="footer-brand-block">
          <Link to="/" className="brand footer-brand">
            <span className="brand-mark"><span>✦</span></span>
            <span className="brand-words">noel<span>mágico</span><small>uma surpresa feita para acreditar</small></span>
          </Link>
          <p>Surpresas de Natal feitas para guardar.</p>
        </div>
        <nav className="footer-quick-links" aria-label="Links úteis">
          <Link to="/experiencias">Experiências</Link><Link to="/como-funciona">Como funciona</Link><Link to="/faq">Dúvidas frequentes</Link><Link to="/pedidos">Meus pedidos</Link>
        </nav>
        <div className="footer-status"><LockKeyhole size={17} /><span>Checkout Pix protegido pela SyncPay.<br />Disponibilidade depende da configuração do servidor.</span></div>
      </div>
      <div className="footer-bottom page-width"><span>© 2026 Noel Mágico</span><span className="footer-legal-links"><Link to="/termos">Termos</Link><Link to="/privacidade">Privacidade</Link></span><span>Informação clara antes de qualquer compra.</span></div>
    </footer>
  )
}

export function FairyLights() {
  return (
    <div className="fairy-light-string" aria-hidden="true">
      <svg className="fairy-light-wire" viewBox="0 0 1000 64" preserveAspectRatio="none">
        <path d="M0 5 Q100 60 200 5 Q300 60 400 5 Q500 60 600 5 Q700 60 800 5 Q900 60 1000 5" />
      </svg>
      {Array.from({ length: 10 }, (_, index) => <span key={index} />)}
    </div>
  )
}
