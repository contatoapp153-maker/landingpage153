import { useState } from 'react';
import { Plus, Layers, LoaderCircle } from 'lucide-react';
import { api } from '../lib.js';
import { useCategories } from '../categories.jsx';
import { ErrorMessage } from '../components/UI.jsx';

export function CategoryCreator({ onCreated, onExpired, inline = false }) {
  const { setCategories } = useCategories();
  const [name, setName] = useState(''); const [busy, setBusy] = useState(false);
  const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const create = async () => {
    if (busy) return;
    setError(''); setMessage('');
    if (name.trim().length < 2) return setError('Informe um nome com pelo menos 2 caracteres.');
    setBusy(true);
    try {
      const result = await api('/api/admin/categories', { method: 'POST', data: { name } });
      setCategories(result.categories); setName('');
      setMessage(`Categoria “${result.category.name}” criada.`); onCreated?.(result.category);
    } catch (err) { setError(err.message); onExpired?.(err); }
    finally { setBusy(false); }
  };
  return <div className={`category-creator ${inline ? 'category-creator-inline' : ''}`}>
    <label>Nome da nova categoria<input name="categoryName" value={name} onChange={e => setName(e.target.value)} minLength={2} maxLength={60} placeholder="Ex.: Redes e conectividade" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); create(); } }} /></label>
    <button type="button" className="button secondary" onClick={create} disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}{busy ? 'Criando…' : 'Criar categoria'}</button>
    <ErrorMessage>{error}</ErrorMessage>{message && <p className="field-hint" role="status">{message}</p>}
  </div>;
}

export default function AdminCategories({ onExpired }) {
  const { categories, error, refreshCategories } = useCategories();
  return <section className="team-access-panel category-manager">
    <div className="panel-heading"><Layers size={22} /><div><h2>Um lugar para cada equipamento.</h2><p>Crie categorias para organizar os produtos. As novas opções ficam disponíveis no cadastro e nos filtros do catálogo.</p></div></div>
    <div className="team-access-grid"><div className="category-list" aria-label="Categorias cadastradas">{Object.entries(categories).map(([id, name]) => <div key={id}><Layers size={17} /><span>{name}</span></div>)}</div>
    <div className="team-form"><h3>Adicionar categoria</h3><CategoryCreator onExpired={onExpired} /><ErrorMessage>{error}</ErrorMessage>{error && <button type="button" className="button secondary" onClick={() => refreshCategories()}>Atualizar categorias</button>}</div></div>
  </section>;
}
