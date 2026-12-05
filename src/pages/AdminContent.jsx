import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, Film, HelpCircle, LayoutTemplate, LoaderCircle, Plus, Save, Trash2, UploadCloud } from 'lucide-react';
import { api } from '../lib.js';
import { ErrorMessage, Modal, Spinner } from '../components/UI.jsx';
import { systemGuides } from '../data/system-guides.js';
import Home from './Home.jsx';

const sectionNames = { hero: 'Abertura da página', about: 'Sobre a 153', systems: 'Sistemas', equipment: 'Equipamentos', network: 'Presença regional', team: 'Equipe', custom: 'Seções adicionais', faq: 'Vídeos e dúvidas gerais', contact: 'Contato' };
const fieldNames = { eyebrow: 'Frase de abertura', line1: 'Título — primeira linha', line2: 'Título — segunda linha', title: 'Título', highlight: 'Trecho em destaque', description: 'Texto', button: 'Texto do botão', lead: 'Texto de apresentação' };
const clone = value => JSON.parse(JSON.stringify(value));
function MoveButtons({ index, total, onMove }) {
  return <div className="content-move"><button type="button" className="icon-button" aria-label="Mover para cima" disabled={index === 0} onClick={() => onMove(index, -1)}><ArrowUp size={17} /></button><button type="button" className="icon-button" aria-label="Mover para baixo" disabled={index === total - 1} onClick={() => onMove(index, 1)}><ArrowDown size={17} /></button></div>;
}
function SystemSelect({ value, onChange }) {
  return <label>Onde exibir<select value={value} onChange={e => onChange(e.target.value)}><option value="all">Geral — página inicial e todos os sistemas</option>{Object.entries(systemGuides).map(([key, guide]) => <option key={key} value={key}>{guide.title}</option>)}</select></label>;
}
export default function AdminContent({ onExpired, onDirtyChange }) {
  const [saved, setSaved] = useState(null); const [draft, setDraft] = useState(null);
  const [dirty, setDirty] = useState(false); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false); const [tab, setTab] = useState('landing'); const [preview, setPreview] = useState(false);
  const load = useCallback(async signal => {
    try { const result = await api('/api/admin/content', { signal }); setSaved(result); setDraft(clone(result.draft)); setDirty(false); setError(''); }
    catch (err) { if (err.name !== 'AbortError') { setError(err.message); if (err.status === 401) onExpired(); } }
  }, [onExpired]);
  useEffect(() => { const controller = new AbortController(); load(controller.signal); return () => controller.abort(); }, [load]);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { const warn = event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [dirty]);
  const update = transform => { setDraft(current => transform(current)); setDirty(true); setMessage(''); };
  const section = (key, field, value) => update(current => ({ ...current, landing: { ...current.landing, [key]: { ...current.landing[key], [field]: value } } }));
  const item = (key, id, patch) => update(current => ({ ...current, [key]: current[key].map(entry => entry.id === id ? { ...entry, ...patch, ...(Object.hasOwn(patch, 'url') ? { embedUrl: undefined, kind: undefined } : {}) } : entry) }));
  const move = (key, index, step) => update(current => { const list = [...(key === 'order' ? current.landing.order : current[key])]; [list[index], list[index + step]] = [list[index + step], list[index]]; return key === 'order' ? { ...current, landing: { ...current.landing, order: list } } : { ...current, [key]: list }; });
  const add = key => update(current => ({ ...current, [key]: [...current[key], { id: crypto.randomUUID(), published: false, ...(key === 'videos' ? { title: '', description: '', url: '', system: 'all' } : key === 'faqs' ? { question: '', answer: '', system: 'all' } : { title: '', description: '', image: '', imageAlt: '' }) }] }));
  const remove = (key, id) => { if (confirm('Remover este item do rascunho? A mudança só aparece no site após publicar.')) update(current => ({ ...current, [key]: current[key].filter(entry => entry.id !== id) })); };
  const save = async action => {
    if (busy) return; setBusy(true); setError(''); setMessage('');
    try {
      const result = await api('/api/admin/content', { method: 'PUT', data: { version: saved.version, action, content: draft } });
      setSaved(result); setDraft(clone(result.draft)); setDirty(false);
      setMessage(action === 'publish' ? 'Conteúdo publicado. As alterações já estão disponíveis no site.' : 'Rascunho salvo. O site público continua com a última publicação.');
      if (action === 'publish') window.dispatchEvent(new Event('site-content-published'));
    } catch (err) { setError(err.message); if (err.status === 401) onExpired(); }
    finally { setBusy(false); }
  };
  const reload = () => { if (!dirty || confirm('Recarregar e descartar as alterações não salvas?')) load(); };
  const restore = () => { if (confirm('Substituir o rascunho pela última versão publicada? Você ainda poderá revisar antes de publicar.')) { setDraft(clone(saved.published)); setDirty(true); setMessage('Versão publicada carregada no editor. Salve para guardar como rascunho.'); } };
  const uploadImage = async (id, file) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) { setError('Escolha uma imagem JPG, PNG ou WebP de até 5 MB.'); return; }
    setBusy(true); setError('');
    try { const result = await api('/api/admin/uploads', { method: 'POST', data: file }); item('blocks', id, { image: result.url }); }
    catch (err) { setError(err.message); if (err.status === 401) onExpired(); }
    finally { setBusy(false); }
  };
  const uploadVideo = async (id, file) => {
    if (!file) return;
    if (!['video/mp4', 'video/webm'].includes(file.type) || file.size > 100 * 1024 * 1024) { setError('Escolha um vídeo MP4 ou WebM de até 100 MB.'); return; }
    setBusy(true); setError('');
    try { const result = await api('/api/admin/video-upload', { method: 'POST', data: file }); item('videos', id, { url: result.url }); }
    catch (err) { setError(err.message); if (err.status === 401) onExpired(); }
    finally { setBusy(false); }
  };
  if (!draft) return <><ErrorMessage>{error}</ErrorMessage>{error ? <button type="button" className="button secondary" onClick={reload}>Tentar novamente</button> : <Spinner>Carregando conteúdo…</Spinner>}</>;
  return <section className="content-manager" aria-label="Editor do conteúdo do site">
    <div className="content-intro"><div><h2>Seu site, nas suas mãos.</h2><p>Edite, salve um rascunho e publique quando estiver pronto. A publicação aplica as três abas de uma só vez.</p><small>{saved.publishedAt ? `Última publicação: ${new Date(saved.publishedAt * 1000).toLocaleString('pt-BR')}` : 'O site está usando o conteúdo original.'}</small></div><a className="button secondary" href="/" target="_blank" rel="noreferrer">Abrir site público</a></div>
    <div className="content-tabs" role="group" aria-label="Tipo de conteúdo">{[['landing', 'Landing page', LayoutTemplate], ['videos', 'Vídeos de tutoriais', Film], ['faqs', 'Dúvidas frequentes', HelpCircle]].map(([key, label, Icon]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}><Icon size={18} />{label}</button>)}</div>
    <ErrorMessage>{error}</ErrorMessage>{message && <p className="security-notice" role="status">{message}</p>}
    <fieldset className="content-fields" disabled={busy}>
      {tab === 'landing' ? <div className="landing-editor">
        <p className="content-help">Mude os textos, oculte ou reordene seções e adicione novos blocos com imagem. Use quebras de linha nos títulos para ajustar a composição.</p>
        {['hero', ...draft.landing.order.filter(key => !['custom', 'faq'].includes(key))].map(key => <details className="content-editor-card" key={key} open={key === 'hero'}><summary>{sectionNames[key]}</summary><div className="content-card-fields">{Object.entries(draft.landing[key]).map(([field, value]) => field === 'visible' ? <label className="content-check" key={field}><input type="checkbox" checked={value} onChange={e => section(key, field, e.target.checked)} />Exibir esta seção</label> : <label key={field}>{fieldNames[field]}{['description', 'lead', 'title'].includes(field) ? <textarea rows={field === 'description' ? 4 : 2} maxLength={['description', 'lead'].includes(field) ? 2000 : 180} value={value} onChange={e => section(key, field, e.target.value)} /> : <input maxLength={180} value={value} onChange={e => section(key, field, e.target.value)} />}</label>)}</div></details>)}
        <div className="content-editor-card"><h3>Ordem das seções</h3><div className="content-order">{draft.landing.order.map((key, index) => <div key={key}><span>{sectionNames[key]}</span><MoveButtons index={index} total={draft.landing.order.length} onMove={(i, step) => move('order', i, step)} /></div>)}</div></div>
        <div className="content-list-heading"><div><h3>Seções adicionais</h3><p>Crie novidades, campanhas e apresentações para a página inicial.</p></div><button type="button" className="button secondary" disabled={draft.blocks.length >= 20} onClick={() => add('blocks')}><Plus size={17} />Adicionar seção</button></div>
        {!draft.blocks.length && <p className="content-empty">Você ainda não adicionou novas seções.</p>}
        {draft.blocks.map((entry, index) => <article className="content-editor-card" key={entry.id}><div className="content-item-heading"><h3>{entry.title || 'Nova seção'}</h3><MoveButtons index={index} total={draft.blocks.length} onMove={(i, step) => move('blocks', i, step)} /></div><div className="content-card-fields"><label>Título<input value={entry.title} maxLength={180} onChange={e => item('blocks', entry.id, { title: e.target.value })} /></label><label>Texto<textarea rows={5} value={entry.description} maxLength={4000} onChange={e => item('blocks', entry.id, { description: e.target.value })} /></label><label>Imagem por link HTTPS<input type="url" value={entry.image.startsWith('/media/') ? '' : entry.image} placeholder={entry.image.startsWith('/media/') ? 'Imagem enviada do dispositivo' : 'https://…'} onChange={e => item('blocks', entry.id, { image: e.target.value })} /></label><label>Ou enviar imagem do dispositivo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { uploadImage(entry.id, e.target.files?.[0]); e.target.value = ''; }} /></label>{entry.image && <div className="content-image-preview"><img src={entry.image} alt={entry.imageAlt || 'Prévia da seção'} /><button type="button" className="button secondary" onClick={() => item('blocks', entry.id, { image: '' })}>Remover imagem</button></div>}<label>Descrição da imagem<input value={entry.imageAlt} maxLength={200} onChange={e => item('blocks', entry.id, { imageAlt: e.target.value })} /></label><ItemActions entry={entry} onToggle={published => item('blocks', entry.id, { published })} onRemove={() => remove('blocks', entry.id)} /></div></article>)}
      </div> : <div className="resource-editor"><div className="content-list-heading"><div><h3>{tab === 'videos' ? 'Vídeos de tutoriais' : 'Perguntas e respostas'}</h3><p>{tab === 'videos' ? 'Cole um link do YouTube, Vimeo ou MP4 HTTPS. A reprodução fica disponível no site.' : 'As dúvidas gerais aparecem na landing page e nos sistemas. Escolha um sistema para exibir somente no guia correspondente.'}</p></div><button type="button" className="button secondary" disabled={draft[tab].length >= 100} onClick={() => add(tab)}><Plus size={17} />{tab === 'videos' ? 'Adicionar vídeo' : 'Adicionar dúvida'}</button></div>
        {!draft[tab].length && <p className="content-empty">Nenhum item cadastrado. Adicione o primeiro para começar.</p>}
        {draft[tab].map((entry, index) => <article className="content-editor-card" key={entry.id}><div className="content-item-heading"><h3>{entry.title || entry.question || (tab === 'videos' ? 'Novo vídeo' : 'Nova dúvida')}</h3><MoveButtons index={index} total={draft[tab].length} onMove={(i, step) => move(tab, i, step)} /></div><div className="content-card-fields">{tab === 'videos' ? <><label>Título do vídeo<input value={entry.title} maxLength={180} onChange={e => item(tab, entry.id, { title: e.target.value })} /></label><label>Link do YouTube, Vimeo ou MP4 HTTPS<input type="url" value={entry.url.startsWith('/media/') ? '' : entry.url} placeholder={entry.url.startsWith('/media/') ? 'Vídeo enviado do dispositivo' : 'https://www.youtube.com/watch?v=…'} maxLength={2000} onChange={e => item(tab, entry.id, { url: e.target.value })} /></label><label><UploadCloud size={16} /> Ou enviar vídeo do dispositivo (MP4 ou WebM, até 100 MB)<input type="file" accept="video/mp4,video/webm" onChange={e => { uploadVideo(entry.id, e.target.files?.[0]); e.target.value = ''; }} /></label><label>Descrição (opcional)<textarea value={entry.description} maxLength={1500} rows={3} onChange={e => item(tab, entry.id, { description: e.target.value })} /></label></> : <><label>Pergunta<input value={entry.question} maxLength={250} onChange={e => item(tab, entry.id, { question: e.target.value })} /></label><label>Resposta<textarea value={entry.answer} maxLength={4000} rows={5} onChange={e => item(tab, entry.id, { answer: e.target.value })} /></label></>}<SystemSelect value={entry.system} onChange={system => item(tab, entry.id, { system })} /><ItemActions entry={entry} onToggle={published => item(tab, entry.id, { published })} onRemove={() => remove(tab, entry.id)} /></div></article>)}
      </div>}
    </fieldset>
    <div className="content-savebar"><p role="status">{busy ? 'Salvando…' : dirty ? 'Você tem alterações não salvas.' : 'Rascunho salvo.'}</p><div><button type="button" className="button secondary" disabled={busy} onClick={reload}>Recarregar</button><button type="button" className="button secondary" disabled={busy} onClick={restore}>Usar versão publicada</button><button type="button" className="button secondary" disabled={busy} onClick={() => setPreview(true)}><Eye size={16} />Prévia da landing page</button><button type="button" className="button secondary" disabled={busy} onClick={() => save('save')}><Save size={16} />Salvar rascunho</button><button type="button" className="button primary" disabled={busy} onClick={() => save('publish')}>{busy && <LoaderCircle className="spin" size={16} />}Publicar alterações</button></div></div>
    {preview && <Modal title="Prévia da landing page" eyebrow="153 / CONTEÚDO EM EDIÇÃO" wide onClose={() => setPreview(false)}><p className="content-preview-note">Prévia do rascunho. As alterações só aparecem para os visitantes depois de publicar.</p><div className="content-preview" onClickCapture={event => { if (event.target.closest('a')) event.preventDefault(); }}><Home contentOverride={draft} /></div></Modal>}
  </section>;
}
function ItemActions({ entry, onToggle, onRemove }) {
  return <div className="content-item-actions"><label className="content-check"><input type="checkbox" checked={entry.published} onChange={e => onToggle(e.target.checked)} />Mostrar no site ao publicar</label><button type="button" className="button secondary" onClick={onRemove}><Trash2 size={16} />Remover item</button></div>;
}
