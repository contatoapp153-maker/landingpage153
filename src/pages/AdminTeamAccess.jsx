import { useCallback, useEffect, useState } from 'react';
import { UsersRound, Plus, LoaderCircle } from 'lucide-react';
import { api } from '../lib.js';
import { ErrorMessage, Modal } from '../components/UI.jsx';

const roleName = role => role === 'owner' ? 'Administrador' : 'Equipe';

export default function AdminTeamAccess({ user, onError, notify }) {
  const [users, setUsers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const load = useCallback(async () => {
    try {
      const [accesses, registrations] = await Promise.all([api('/api/admin/users'), api('/api/admin/registrations')]);
      setUsers(accesses.users); setRequests(registrations.requests);
    }
    catch (err) { setError(err.message); onError(err); }
  }, [onError]);
  useEffect(() => { load(); }, [load]);
  const create = async event => {
    event.preventDefault(); const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form)); data.username = data.username.trim();
    setBusy(true); setError('');
    try {
      await api('/api/admin/users', { method: 'POST', data }); form.reset();
      notify(`${roleName(data.role)} criado. A pessoa já pode entrar com o usuário e a senha cadastrados.`); await load();
    } catch (err) { setError(err.message); onError(err); }
    finally { setBusy(false); }
  };
  const update = async event => {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    if (editing.action === 'reset-password' && data.password !== data.confirmation) { setError('As senhas não conferem.'); return; }
    setBusy(true); setError('');
    try {
      const registration = editing.action === 'approve' || editing.action === 'reject';
      await api(`/api/admin/${registration ? 'registrations' : 'users'}/${editing.action}`, { method: 'POST', data: { ...data, username: editing.target.username } });
      setEditing(null); notify(registration ? (editing.action === 'approve' ? 'Conta aprovada! A pessoa já pode entrar com o usuário e a senha cadastrados.' : 'Cadastro recusado.') : editing.action === 'reset-password' ? 'Senha redefinida. A pessoa já pode entrar com a nova senha.' : 'Acesso atualizado. As sessões anteriores dessa pessoa foram encerradas.'); await load();
    } catch (err) { setError(err.message); onError(err); }
    finally { setBusy(false); }
  };
  const open = (target, action) => { setError(''); setEditing({ target, action }); };
  const titles = { role: 'Alterar perfil', disable: 'Desativar acesso', enable: 'Reativar acesso', approve: 'Aprovar cadastro', reject: 'Recusar cadastro', 'reset-password': 'Redefinir senha' };
  return <section className="team-access-panel">
    <div className="panel-heading"><UsersRound size={20} /><div><h2>Um acesso para cada pessoa.</h2><p>Administradores gerenciam o catálogo, os acessos e os registros de segurança. A equipe gerencia equipamentos.</p></div></div>
    <section className="registration-panel" aria-label="Cadastros pendentes">
      <h3>Cadastros pendentes ({requests.length})</h3>
      <p>Quem usa “Criar conta” na entrada aparece aqui. Aprove somente pessoas da equipe. Novas contas recebem o perfil Equipe.</p>
      {requests.length ? <div className="team-user-list">{requests.map(person => <div key={person.username}>
        <strong>{person.username}</strong><span>Solicitado em {new Date(person.created * 1000).toLocaleDateString('pt-BR')}</span>
        <div className="team-user-actions"><button disabled={busy} onClick={() => open(person, 'approve')}>Aprovar cadastro</button><button disabled={busy} onClick={() => open(person, 'reject')}>Recusar cadastro</button></div>
      </div>)}</div> : <p>Nenhum cadastro aguardando aprovação.</p>}
    </section>
    <div className="team-access-grid"><div className="team-user-list">
      {users.map(person => <div key={person.username}>
        <span className="user-avatar">{person.username.slice(0, 2).toUpperCase()}</span>
        <strong>{person.username}{person.username === user.username ? ' (você)' : ''}</strong>
        <span className="badge">{roleName(person.role)}{person.disabled ? ' · Desativado' : ''}</span>
        {person.username !== user.username && <div className="team-user-actions">
          <button disabled={busy} onClick={() => open(person, 'role')}>Alterar perfil</button>
          <button disabled={busy} onClick={() => open(person, 'reset-password')}>Redefinir senha</button>
          <button disabled={busy} onClick={() => open(person, person.disabled ? 'enable' : 'disable')}>{person.disabled ? 'Reativar' : 'Desativar'}</button>
        </div>}
      </div>)}
    </div><form className="team-form" onSubmit={create}>
      <h3>Adicionar pessoa</h3>
      <label>Nome de usuário<input name="username" required minLength={3} maxLength={60} pattern="[a-zA-Z0-9._\-]+" autoComplete="off" placeholder="Ex.: maria.silva" /></label>
      <label>Perfil de acesso<select name="role" defaultValue="editor"><option value="editor">Equipe · gerencia equipamentos</option><option value="owner">Administrador · gerencia também os acessos</option></select></label>
      <p className="field-hint">Cada administrador tem acesso completo ao painel. Use contas individuais para identificar as ações de cada pessoa.</p>
      <label>Senha inicial<input name="password" type="password" required minLength={6} maxLength={200} autoComplete="new-password" placeholder="Pelo menos 6 caracteres" /></label>
      <label>Confirme sua senha de administrador<input name="currentPassword" type="password" required maxLength={200} autoComplete="current-password" /></label>
      {!editing && <ErrorMessage>{error}</ErrorMessage>}
      <button className="button primary" disabled={busy}>{busy ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />} Criar acesso</button>
    </form></div>
    <p className="security-notice">A empresa precisa manter ao menos um administrador ativo. Para alterar seu próprio perfil ou desativar sua conta, peça a outro administrador.</p>
    {editing && <Modal title={`${titles[editing.action]}: ${editing.target.username}`} onClose={() => { if (!busy) setEditing(null); }}>
      <form className="auth-form team-access-dialog" onSubmit={update}>
        {editing.action === 'role' ? <label>Novo perfil<select name="role" defaultValue={editing.target.role}><option value="editor">Equipe</option><option value="owner">Administrador</option></select></label> : <p>{editing.action === 'approve' ? 'Esta pessoa poderá entrar e gerenciar equipamentos com o perfil Equipe.' : editing.action === 'reject' ? 'Esta solicitação será removida sem conceder acesso ao painel.' : editing.action === 'disable' ? 'Esta pessoa perderá o acesso ao painel.' : 'Esta pessoa poderá entrar novamente com suas credenciais.'}</p>}
        {!['approve', 'reject'].includes(editing.action) && <p>As sessões e os links de recuperação anteriores serão invalidados.</p>}
        {editing.action === 'reset-password' && <>
          <p>A pessoa poderá entrar com a nova senha e alterá-la depois em Segurança da conta.</p>
          <label>Nova senha<input name="password" type="password" autoComplete="new-password" required minLength={6} maxLength={200} /></label>
          <label>Confirme a nova senha<input name="confirmation" type="password" autoComplete="new-password" required minLength={6} maxLength={200} /></label>
        </>}
        <label>Sua senha de administrador<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={200} /></label>
        <ErrorMessage>{error}</ErrorMessage>
        <button className="button primary" disabled={busy}>{busy ? 'Salvando…' : titles[editing.action]}</button>
      </form>
    </Modal>}
  </section>;
}
