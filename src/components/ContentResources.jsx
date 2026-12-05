import { useState } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import { useContent } from '../content.jsx';

export function FAQ({ items, title = 'Dúvidas frequentes' }) {
  if (!items.length) return null;
  return <section className="faq-section section container" id="duvidas"><p className="eyebrow">RESPOSTAS PARA O SEU DIA A DIA</p><h2>{title}</h2><div className="faq-list">{items.map(item => <details key={item.id}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</div></section>;
}
function VideoCard({ item }) {
  const [playing, setPlaying] = useState(false);
  const ready = !!item.embedUrl;
  return <article className="tutorial-video-card"><div className="tutorial-player">{!playing ? <button type="button" onClick={() => setPlaying(true)} aria-label={`Assistir: ${item.title}`}><Play size={32} /><span>Assistir ao tutorial</span></button> : !ready ? <p className="video-preview-hint">Salve o rascunho para validar o link e testar a reprodução.</p> : item.kind === 'file' ? <video src={item.embedUrl} controls playsInline preload="metadata" aria-label={item.title} /> : <iframe title={item.title} src={item.embedUrl} loading="lazy" referrerPolicy="no-referrer" allow="fullscreen; picture-in-picture" allowFullScreen />}</div><div className="tutorial-video-copy"><h3>{item.title}</h3>{item.description && <p>{item.description}</p>}<a href={item.url} target="_blank" rel="noreferrer">Abrir vídeo em outra aba <ExternalLink size={15} /></a></div></article>;
}
export function Videos({ items }) {
  if (!items.length) return null;
  return <section className="tutorial-videos section container" id="videos"><p className="eyebrow">APRENDA NO SEU RITMO</p><h2>Tutoriais em vídeo</h2><div className="tutorial-videos-grid">{items.map(item => <VideoCard key={item.id + item.url} item={item} />)}</div></section>;
}
export function SystemResources({ system }) {
  const { content } = useContent();
  return <><Videos items={content.videos.filter(item => item.system === 'all' || item.system === system)} /><FAQ items={content.faqs.filter(item => item.system === 'all' || item.system === system)} /></>;
}
