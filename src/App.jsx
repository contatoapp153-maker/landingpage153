import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, useLocation, Link } from 'react-router-dom';
import { ArrowLeft, LoaderCircle } from 'lucide-react';
import { Header, Footer } from './components/Layout.jsx';
import Home from './pages/Home.jsx';
import PageMotion from './components/PageMotion.jsx';

const Catalog = lazy(() => import('./pages/Catalog.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));
const System = lazy(() => import('./pages/System.jsx'));
function RouteEffects() {
  const location = useLocation();
  useEffect(() => {
    if (!location.hash) { window.scrollTo({ top: 0, behavior: 'instant' }); return; }
    let anchor;
    try { anchor = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const timer = setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }), 100);
    return () => clearTimeout(timer);
  }, [location.pathname, location.hash]);
  return null;
}
function Public({ children }) { return <><Header /><main id="conteudo">{children}</main><Footer /><PageMotion /></>; }
function Loading() { return <div className="page-loading" role="status"><LoaderCircle className="spin" size={22} /> Carregando…</div>; }
function PageRoutes() {
  return <><RouteEffects /><Suspense fallback={<Loading />}><Routes>
    <Route path="/" element={<Public><Home /></Public>} />
    <Route path="/index.html" element={<Public><Home /></Public>} />
    {['/equipamentos', '/equipamentos.html'].map(path => <Route key={path} path={path} element={<Public><Catalog /></Public>} />)}
    {['/admin', '/admin.html'].map(path => <Route key={path} path={path} element={<Admin />} />)}
    {['/sistemas', '/sistemas.html', '/boraaqui', '/boraaqui.html'].map(path => <Route key={path} path={path} element={<Public><System /></Public>} />)}
    <Route path="*" element={<Public><section className="not-found container"><span className="eyebrow">404 / PÁGINA NÃO ENCONTRADA</span><h1>Vamos voltar<br />ao começo?</h1><Link className="button primary" to="/"><ArrowLeft size={16} /> Página inicial</Link></section></Public>} />
  </Routes></Suspense></>;
}
export default function App() { return <BrowserRouter><PageRoutes /></BrowserRouter>; }
