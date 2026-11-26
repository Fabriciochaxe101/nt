import { lazy, Suspense, useState } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { SiteLayout } from './components/SiteLayout'
const AdminPage = lazy(() => import('./pages/AdminPage').then((module) => ({ default: module.AdminPage })))
const loadStorePages = () => import('./pages/StorePages')
const CheckoutPage = lazy(() => loadStorePages().then((module) => ({ default: module.CheckoutPage })))
const ContactPage = lazy(() => loadStorePages().then((module) => ({ default: module.ContactPage })))
const CustomizePage = lazy(() => loadStorePages().then((module) => ({ default: module.CustomizePage })))
const ExperiencesPage = lazy(() => loadStorePages().then((module) => ({ default: module.ExperiencesPage })))
const FaqPage = lazy(() => loadStorePages().then((module) => ({ default: module.FaqPage })))
const HomePage = lazy(() => loadStorePages().then((module) => ({ default: module.HomePage })))
const HowItWorksPage = lazy(() => loadStorePages().then((module) => ({ default: module.HowItWorksPage })))
const LegalPage = lazy(() => loadStorePages().then((module) => ({ default: module.LegalPage })))
const NotFoundPage = lazy(() => loadStorePages().then((module) => ({ default: module.NotFoundPage })))
const OrderStatusPage = lazy(() => loadStorePages().then((module) => ({ default: module.OrderStatusPage })))
const OrdersPage = lazy(() => loadStorePages().then((module) => ({ default: module.OrdersPage })))
const PreviewPage = lazy(() => loadStorePages().then((module) => ({ default: module.PreviewPage })))
const ProductPage = lazy(() => loadStorePages().then((module) => ({ default: module.ProductPage })))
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
      <Suspense fallback={<div className="page-loading">Carregando…</div>}>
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
      </Suspense>
    </BrowserRouter>
  )
}

export default App
