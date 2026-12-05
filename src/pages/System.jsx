import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Check, CheckCircle2, CircleHelp, ExternalLink, Film, Globe, MapPin, MessageCircle, Monitor, Search, ShieldCheck, ShoppingBag, Store, Ticket, Utensils, Zap } from 'lucide-react';
import { systemGuides } from '../data/system-guides.js';
import { wa } from '../lib.js';
import './system.css';
import { useContent } from '../content.jsx';
import { SystemResources } from '../components/ContentResources.jsx';

const systemAppearance = {
  boraaqui: { label: 'Presença digital', Icon: MapPin, tagline: 'O comércio local, mais perto.', features: [Globe, ShoppingBag, Store] },
  food: { label: 'Alimentação', Icon: Utensils, tagline: 'Tecnologia à mesa.', features: [ShieldCheck, Monitor, MessageCircle] },
  pdv: { label: 'Frente de caixa', Icon: Monitor, tagline: 'Sua rotina de vendas. Conectada.', features: [ShoppingBag, Store, Zap] },
  'pdv-mais': { label: 'Automação comercial', Icon: ShoppingBag, tagline: 'Mais possibilidades no caixa.', features: [Monitor, ShoppingBag, ShieldCheck] },
  sorteio: { label: 'Campanhas', Icon: Ticket, tagline: 'Cada campanha, uma nova possibilidade.', features: [Ticket, BookOpen, ShieldCheck] },
};
const boraSteps = [
  ['Informe a cidade', 'Abra o BoraAqui! e digite o nome da cidade no campo de busca. Se preferir, use a opção de localização, quando disponível no seu dispositivo e navegador.'],
  ['Pesquise o que precisa', 'Use a busca para localizar o nome de uma empresa ou o tipo de serviço que procura. O catálogo apresenta negócios e profissionais cadastrados na cidade selecionada.'],
  ['Confira o perfil', 'Abra o resultado desejado e confira as informações publicadas, como endereço e formas de contato. Os dados e opções exibidos dependem do perfil de cada negócio.'],
  ['Entre em contato', 'Use o telefone ou WhatsApp apresentado no perfil para falar diretamente com a empresa. Confirme com o estabelecimento os detalhes de produtos, serviços, valores e atendimento.'],
];
const systemPath = key => key === 'boraaqui' ? '/boraaqui' : `/sistemas?sistema=${key}`;

function Tutorial({ guide, guideKey }) {
  const [active, setActive] = useState(0);
  const storageKey = `153-guide-progress-${guideKey}-${guide.steps.length}`;
  const [completed, setCompleted] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return guide.steps.map((_, i) => saved?.[i] === true);
    } catch { return guide.steps.map(() => false); }
  });
  const total = completed.filter(Boolean).length;
  const toggle = () => {
    const next = completed.map((value, i) => i === active ? !value : value);
    setCompleted(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* O guia funciona sem armazenamento. */ }
  };
  return <section className="tutorial-section" id="tutorial" aria-labelledby="tutorial-title">
    <div className="container">
      <div className="tutorial-heading">
        <div><p className="eyebrow"><BookOpen size={16} /> GUIA PASSO A PASSO</p><h2 id="tutorial-title">{guide.tutorialTitle || 'Comece por aqui.'}</h2></div>
        <p>{guide.tutorialIntro || 'Conheça o caminho para começar a usar o sistema. As opções disponíveis podem variar conforme a configuração do seu negócio.'}</p>
      </div>
      <div className="tutorial-layout">
        <aside className="tutorial-sidebar">
          <div className="tutorial-progress">
            <div className="lesson-progress-heading"><strong>Seu progresso</strong><span>{total}/{guide.steps.length}</span></div>
            <div className="lesson-progress" role="progressbar" aria-label="Progresso do guia" aria-valuemin={0} aria-valuemax={guide.steps.length} aria-valuenow={total} aria-valuetext={`${total} de ${guide.steps.length} etapas concluídas`}><span style={{ width: `${total / guide.steps.length * 100}%` }} /></div>
            <p>Marque as etapas conforme avançar.</p>
          </div>
          <nav className="lesson-tabs" aria-label="Etapas do tutorial">
            {guide.steps.map(([title], i) => <button key={title} className={`${active === i ? 'active' : ''} ${completed[i] ? 'is-complete' : ''}`} aria-pressed={active === i} aria-controls="lesson-content" onClick={() => setActive(i)}>
              <span className="step-marker">{completed[i] ? <Check size={16} /> : i + 1}</span>
              <span className="step-label"><small>Etapa {i + 1}{completed[i] ? ' · Concluída' : ''}</small><strong>{title}</strong></span>
            </button>)}
          </nav>
          <p className="progress-note"><ShieldCheck size={15} /> Progresso salvo neste navegador.</p>
        </aside>
        <article className="lesson-panel" id="lesson-content" aria-labelledby="lesson-title">
          <div className="lesson-content" aria-live="polite" aria-atomic="true">
            <div className="lesson-panel-meta"><span className="lesson-system"><span className="lesson-system-dot" />{guide.title}</span><span>Etapa {active + 1} de {guide.steps.length}</span></div>
            <div className={`lesson-illustration ${completed[active] ? 'is-complete' : ''}`} aria-hidden="true">{completed[active] ? <CheckCircle2 size={32} strokeWidth={1.5} /> : <BookOpen size={32} strokeWidth={1.5} />}</div>
            <h3 id="lesson-title">{guide.steps[active][0]}</h3>
            <p className="lesson-description">{guide.steps[active][1]}</p>
            <div className="lesson-tip"><CircleHelp size={19} /><p>{guide.access ? 'Deixe o sistema aberto em outra aba para acompanhar as orientações enquanto pratica.' : 'Acompanhe no equipamento da sua empresa. Se alguma opção for diferente, conte com a equipe 153.'}</p></div>
          </div>
          <div className="lesson-actions"><button className={`button ${completed[active] ? 'completed' : 'primary'}`} onClick={toggle}><CheckCircle2 size={18} />{completed[active] ? 'Etapa concluída' : 'Marcar como concluída'}</button><div className="lesson-pagination"><button className="button secondary" onClick={() => setActive(i => i - 1)} disabled={active === 0}>Anterior</button><button className="button secondary" onClick={() => setActive(i => i + 1)} disabled={active === guide.steps.length - 1}>Próxima</button></div></div>
          {total === guide.steps.length && <div className="guide-complete" role="status"><CheckCircle2 size={19} /><p><strong>Guia concluído!</strong> Você pode revisar qualquer etapa quando precisar.</p></div>}
        </article>
      </div>
    </div>
  </section>;
}

function BoraDemo() {
  const [city, setCity] = useState('Fortaleza');
  const [result, setResult] = useState('Fortaleza');
  return <div className="bora-demo"><div className="demo-browser"><i /><i /><i /><span>PRÉVIA ILUSTRATIVA</span></div><div className="demo-body"><strong>BoraAqui!</strong><p className="eyebrow">O COMÉRCIO LOCAL, MAIS PERTO.</p><h2>Sua cidade.<br />Novas descobertas.</h2><form className="demo-search" onSubmit={e => { e.preventDefault(); setResult(city.trim() || 'sua cidade'); }}><MapPin size={18} /><label className="sr-only" htmlFor="demo-city">Cidade da demonstração</label><input id="demo-city" value={city} onChange={e => setCity(e.target.value)} placeholder="Sua cidade" /><button aria-label="Buscar cidade na demonstração"><Search size={18} /></button></form><div className="city-chips">{['Canindé', 'Fortaleza', 'Sobral'].map(name => <button key={name} aria-pressed={city === name} onClick={() => { setCity(name); setResult(name); }}>{name}</button>)}</div><div className="demo-result" aria-live="polite"><Store size={24} /><div><strong>Descubra {result}</strong><span>Empresas, serviços e profissionais.</span></div></div><p className="demo-disclaimer">Prévia ilustrativa. A busca real acontece no site BoraAqui!</p></div></div>;
}

function SystemIdentity({ guide, appearance }) {
  const { Icon } = appearance;
  return <div className="system-identity" aria-label={`${guide.title}, ${appearance.label}`}>
    <div className="identity-top"><span className="identity-icon"><Icon size={25} strokeWidth={1.5} /></span><span>ECOSSISTEMA 153</span></div>
    <div className="identity-wordmark"><strong>{guide.title}</strong><p>{appearance.tagline}</p></div>
    <span className="identity-orbit" aria-hidden="true" /><span className="identity-orbit orbit-two" aria-hidden="true" />
    <div className="identity-bottom"><span>{appearance.label}</span><span><BookOpen size={16} /> Guia de uso</span></div>
  </div>;
}

function Guide({ guide, guideKey, isBora }) {
  const { content } = useContent();
  const hasVideos = content.videos.some(item => item.system === 'all' || item.system === guideKey);
  const appearance = systemAppearance[guideKey];
  useEffect(() => { document.title = `${guide.title} | Sistemas 153`; }, [guide.title]);
  return <div className={`system-page theme-${guideKey}`}>
    <section className="system-hero"><div className="container">
      <div className="system-breadcrumb"><Link to="/#portfolio" className="back-link"><ArrowLeft size={15} /> Todos os sistemas</Link><span>/</span><span>{guide.title}</span></div>
      <nav className="system-switcher" aria-label="Guias dos sistemas">{Object.entries(systemGuides).map(([key, item]) => <Link key={key} to={systemPath(key)} aria-current={key === guideKey ? 'page' : undefined}>{item.title}</Link>)}</nav>
      <div className="system-hero-grid"><div className="system-hero-copy">
        <p className="eyebrow"><span className="system-category">{appearance.label}</span> CENTRAL DE TUTORIAIS</p>
        <h1>{guide.title}<br /><em>{isBora ? 'Explore sua cidade.' : 'Seu próximo passo.'}</em></h1>
        <p className="system-summary">{isBora ? 'Encontre empresas, serviços e profissionais locais. Aprenda a explorar o BoraAqui! e conecte-se com quem está perto.' : guide.summary}</p>
        <div className="hero-actions"><a className="button primary" href="#tutorial"><BookOpen size={18} /> Começar o tutorial</a><a className="button secondary" href={guide.access || wa(`Olá! Quero conhecer o sistema ${guide.title}.`)} target="_blank" rel="noreferrer">{guide.access ? 'Acessar sistema' : 'Falar com a equipe'}<ExternalLink size={16} /></a></div>
        <p className="guide-hero-note"><CheckCircle2 size={16} />{guide.steps.length} etapas práticas<span />No seu ritmo</p>
      </div>{isBora ? <BoraDemo /> : <SystemIdentity guide={guide} appearance={appearance} />}</div>
    </div></section>
    <section className="system-features container" aria-label="Sobre o sistema">{guide.features.map(([title, description], i) => { const Icon = appearance.features[i] || BookOpen; return <article key={title}><span className="feature-icon"><Icon size={21} strokeWidth={1.5} /></span><div><h2>{title}</h2><p>{description}</p></div></article>; })}</section>
    <Tutorial guide={guide} guideKey={guideKey} />
    {!hasVideos && <section className="video-section container" aria-labelledby="video-title"><div className="video-icon"><Film size={30} strokeWidth={1.5} /></div><div className="video-copy"><p className="eyebrow">MAIS FORMAS DE APRENDER</p><h2 id="video-title">Tutoriais em vídeo</h2><p>{guide.videoCopy || 'Os vídeos oficiais ainda não foram disponibilizados. Enquanto isso, acompanhe o guia interativo acima.'}</p></div><span className="video-status">Em preparação</span></section>}
    <SystemResources system={guideKey} />
    {isBora && <section className="bora-business section"><div className="container"><p className="eyebrow"><Store size={17} /> PARA QUEM EMPREENDE</p><div className="section-heading"><h2>Seu negócio<br /><em>no mapa local.</em></h2><p>Apresente sua empresa para quem está perto. Siga as instruções de cadastro no site oficial.</p></div><div className="business-steps">{[['Comece pelo cadastro', 'No BoraAqui!, escolha a opção de cadastrar seu negócio e siga as instruções apresentadas.'], ['Informe dados reais', 'Confira telefone, endereço, categoria e os canais de atendimento antes de enviar.'], ['Mantenha atualizado', 'Revise seu perfil e mantenha as informações corretas pelos canais disponíveis.']].map(([title, description]) => <article key={title}><CheckCircle2 size={22} /><h3>{title}</h3><p>{description}</p></article>)}</div><a className="button primary" href="https://153.delivery" target="_blank" rel="noreferrer">Cadastrar ou acessar <ExternalLink size={16} /></a></div></section>}
    <section className="system-help container"><span className="help-icon"><MessageCircle size={30} strokeWidth={1.5} /></span><div><p className="eyebrow">APOIO EM CADA ETAPA</p><h2>Ficou com alguma dúvida?</h2><p>A equipe 153 está por perto para ajudar você a continuar.</p></div><a className="button" href={wa(`Olá! Preciso de ajuda com o sistema ${guide.title}.`)} target="_blank" rel="noreferrer">Falar com a equipe <MessageCircle size={17} /></a></section>
  </div>;
}

export default function System() {
  const location = useLocation();
  const [params] = useSearchParams();
  const isBora = location.pathname.includes('boraaqui') || !params.get('sistema') || params.get('sistema') === 'boraaqui' || !Object.hasOwn(systemGuides, params.get('sistema'));
  const candidate = isBora ? 'boraaqui' : params.get('sistema') || 'boraaqui';
  const key = Object.hasOwn(systemGuides, candidate) ? candidate : 'boraaqui';
  const guide = isBora ? { ...systemGuides.boraaqui, steps: boraSteps, tutorialTitle: 'Encontre um negócio na sua cidade.' } : systemGuides[key];
  return <Guide key={key + isBora} guide={guide} guideKey={key} isBora={isBora} />;
}
