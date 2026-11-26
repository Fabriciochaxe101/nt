import { useState } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { SiteLayout } from './components/SiteLayout'
import { AdminPage } from './pages/AdminPage'
import {
  CheckoutPage, ContactPage, CustomizePage, ExperiencesPage, FaqPage,
  HomePage, HowItWorksPage, LegalPage, NotFoundPage, OrderStatusPage, OrdersPage,
  PreviewPage, ProductPage,
} from './pages/StorePages'
import type { PersonalizationDraft } from './types'
import './App.css'

function App() {
  const [draft, setDraft] = useState<PersonalizationDraft | null>(null)

  return (
    <BrowserRouter>
      <div className="holiday-effects" aria-hidden="true">
        <span>❄</span><span>✦</span><span>❅</span><span>✧</span>
        <span>❄</span><span>✦</span><span>❅</span><span>✧</span>
      </div>
      <Routes>
        <Route element={<SiteLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/experiencias" element={<ExperiencesPage />} />
          <Route path="/experiencias/:slug" element={<ProductPage />} />
          <Route path="/personalizar/:slug" element={<CustomizePage onPreview={setDraft} />} />
          <Route path="/previa" element={<PreviewPage draft={draft} />} />
          <Route path="/checkout" element={<CheckoutPage draft={draft} />} />
          <Route path="/pedidos" element={<OrdersPage />} />
          <Route path="/pedido/:code" element={<OrderStatusPage />} />
          <Route path="/como-funciona" element={<HowItWorksPage />} />
          <Route path="/faq" element={<FaqPage />} />
          <Route path="/contato" element={<ContactPage />} />
          <Route path="/termos" element={<LegalPage type="terms" />} />
          <Route path="/privacidade" element={<LegalPage type="privacy" />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path="/admin" element={<AdminPage />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
