import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Search, X, SlidersHorizontal, PackageSearch, MessageCircle, Monitor, ScanLine, Printer, Package, Layers, ChevronRight, Expand } from 'lucide-react';
import { api, availability, normalize, wa } from '../lib.js';
import { ErrorMessage, Image, Modal } from '../components/UI.jsx';
import { useCategories } from '../categories.jsx';

const icons = { computadores: Monitor, leitores: ScanLine, monitores: Monitor, impressoras: Printer, suprimentos: Package };
const productMessage = p => wa(`Olá! Tenho interesse em ${p.name} (ref. ${p.id.slice(0, 8)}). Gostaria de consultar preço, disponibilidade e condições de compra.`);
function WhatsAppLink({ product }) { return <a className="button product-whatsapp" href={productMessage(product)} target="_blank" rel="noreferrer"><MessageCircle size={18} /> Consultar pelo WhatsApp</a>; }
export function ProductCard({ product, onDetails }) {
  const { categories } = useCategories();
  return <article className="product-card"><button className="product-photo" onClick={() => onDetails(product)} aria-label={`Ver detalhes de ${product.name}`}><span className="product-photo-frame"><Image src={product.image} alt={product.imageAlt || product.name} loading="lazy" /></span><span className="product-photo-arrow" aria-hidden="true"><Expand size={17} /></span></button><div className="product-body"><p className="product-category">{categories[product.category]}</p><h3><button onClick={() => onDetails(product)}>{product.name}</button></h3><p className="product-description">{product.description}</p><div className="product-specs">{product.specs.slice(0, 2).map((s, i) => <span key={i}>{s.value}</span>)}</div><div className="product-bottom"><p className={`availability availability-${product.availability}`}><i />{availability[product.availability]}</p><WhatsAppLink product={product} /><button className="product-detail-link" onClick={() => onDetails(product)}>Características e detalhes <ChevronRight size={13} /></button></div></div></article>;
}
export default function Catalog() {
  const { categories, setCategories } = useCategories();
  const [params, setParams] = useSearchParams(); const category = Object.hasOwn(categories, params.get('categoria')) ? params.get('categoria') : 'todos';
  const [products, setProducts] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [search, setSearch] = useState(''); const [sort, setSort] = useState('default'); const [selected, setSelected] = useState(null); const query = useDeferredValue(normalize(search.trim()));
  const load = useCallback(async signal => {
    try { const result = await api('/api/products', { signal }); setProducts(result.products); setCategories(result.categories); setError(''); }
    catch (error) { if (error.name !== 'AbortError') setError(error.message); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [setCategories]);
  useEffect(() => {
    document.title = 'Equipamentos para o seu negócio | 153'; const controller = new AbortController(); load(controller.signal);
    const refresh = () => { if (document.visibilityState === 'visible') load(controller.signal); }; document.addEventListener('visibilitychange', refresh);
    return () => { controller.abort(); document.removeEventListener('visibilitychange', refresh); };
  }, [load]);
  const matches = useMemo(() => {
    const list = products.filter(p => (category === 'todos' || p.category === category) && normalize([p.name, p.description, categories[p.category], ...p.specs.flatMap(s => [s.label, s.value])].join(' ')).includes(query));
    if (sort === 'az') list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    if (sort === 'new') list.sort((a, b) => b.position - a.position);
    return list;
  }, [products, category, query, sort, categories]);
  const setCategory = value => { setParams(value === 'todos' ? {} : { categoria: value }, { replace: true, preventScrollReset: true }); };
  return <>
    <section className="catalog-hero"><div className="container"><Link to="/" className="back-link"><ArrowLeft size={14} /> Voltar para a 153</Link><div className="catalog-hero-grid"><div><p className="eyebrow">153 / CATÁLOGO DE EQUIPAMENTOS</p><h1>Sua operação.<br /><em>Bem equipada.</em></h1><p>Tecnologia para o dia a dia de quem empreende.<br />Encontre o equipamento. A gente cuida do próximo passo.</p></div><div className="purchase-info"><span className="purchase-icon"><MessageCircle size={23} strokeWidth={1.4} /></span><h2>Escolha por aqui.<br />Converse pelo WhatsApp.</h2><p>Preços, disponibilidade, condições de compra e dados da loja: nossa equipe te ajuda pelo WhatsApp.</p><a href={wa('Olá! Quero consultar os equipamentos e as condições de compra.')} target="_blank" rel="noreferrer">Falar com a equipe <ArrowUpRight size={16} /></a></div></div></div></section>
    <section className="catalog-section container" id="equipamentos"><div className="catalog-top"><div><p className="eyebrow">FEITO PARA O SEU NEGÓCIO</p><h2>Encontre sua próxima<br /><em>conexão.</em></h2></div><div className="catalog-search"><Search size={18} /><label className="sr-only" htmlFor="product-search">Buscar por nome, modelo ou característica</label><input id="product-search" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar nome, modelo ou característica" />{search && <button aria-label="Limpar busca" onClick={() => setSearch('')}><X size={16} /></button>}</div></div>
      <div className="catalog-layout"><aside className="catalog-sidebar"><p><SlidersHorizontal size={14} /> CATEGORIAS</p><div className="category-buttons" role="group" aria-label="Filtrar por categoria">{[['todos', 'Todos os equipamentos'], ...Object.entries(categories)].map(([key, label]) => { const Icon = icons[key] || Layers; return <button key={key} onClick={() => setCategory(key)} aria-pressed={category === key} className={category === key ? 'active' : ''}><Icon size={16} /><span>{label}</span><small>{key === 'todos' ? products.length : products.filter(p => p.category === key).length}</small></button>; })}</div><div className="sidebar-help"><MessageCircle size={22} strokeWidth={1.4} /><h3>Ficou em dúvida?</h3><p>Conte para a gente o que você precisa para sua operação.</p><a href={wa('Olá! Preciso de ajuda para escolher equipamentos para meu negócio.')} target="_blank" rel="noreferrer">Peça uma orientação <ArrowUpRight size={14} /></a></div></aside>
      <div className="catalog-results"><div className="results-toolbar"><p role="status">{loading ? 'Carregando catálogo…' : <><strong>{matches.length}</strong> {matches.length === 1 ? 'equipamento encontrado' : 'equipamentos encontrados'}</>}</p><label>Ordenar por <select value={sort} onChange={e => setSort(e.target.value)}><option value="default">Destaques</option><option value="az">Nome: A a Z</option><option value="new">Mais recentes</option></select></label></div>{error && <div className="error-block"><ErrorMessage>{error}</ErrorMessage><button className="button secondary" onClick={() => load()}>Tentar novamente</button></div>}
        {loading ? <div className="products-grid" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="product-skeleton"><div /><span /><span /><span /></div>)}</div> : matches.length ? <div className="products-grid">{matches.map(p => <ProductCard key={p.id} product={p} onDetails={setSelected} />)}</div> : !error && <div className="empty-state"><PackageSearch size={42} strokeWidth={1.2} /><h3>Nenhum equipamento por aqui.</h3><p>Tente outra busca ou explore todas as categorias.</p><button className="button secondary" onClick={() => { setSearch(''); setCategory('todos'); }}>Limpar filtros</button></div>}
        <p className="catalog-purchase-note"><MessageCircle size={14} /> O site é uma vitrine. Vendas finalizadas exclusivamente pelo WhatsApp ou na loja física.</p>
      </div></div>
    </section>
    <section className="catalog-contact"><div className="container"><div><p className="eyebrow">ATENDIMENTO COMERCIAL</p><h2>O próximo passo<br />a gente dá <em>junto.</em></h2><p>Consulte equipamentos, condições de compra e informações da loja física.</p></div><a className="button dark" href={wa('Olá! Quero comprar equipamentos e consultar os dados da loja física.')} target="_blank" rel="noreferrer">Converse pelo WhatsApp <ArrowUpRight size={18} /></a></div></section>
    {selected && <Modal eyebrow="153 / DETALHES DO EQUIPAMENTO" title={selected.name} onClose={() => setSelected(null)} wide><div className="product-detail"><div className="detail-image"><Image src={selected.image} alt={selected.imageAlt || selected.name} /></div><div className="detail-copy"><p className="eyebrow">{categories[selected.category]} · REF. {selected.id.slice(0, 8).toUpperCase()}</p><p className="prose muted">{selected.description}</p><dl className="spec-list">{selected.specs.map((s, i) => <div key={i}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}</dl><p className={`availability availability-${selected.availability}`}><i />{availability[selected.availability]}</p><WhatsAppLink product={selected} /><p className="small-note">Preço e condições de compra são informados pela equipe no WhatsApp.</p></div></div></Modal>}
  </>;
}
