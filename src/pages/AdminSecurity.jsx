import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib.js';
import { ErrorMessage, Spinner } from '../components/UI.jsx';
import { ShieldCheck, LockKeyhole, Mail, LogOut } from 'lucide-react';

const labels = { registration_requested: 'Cadastro solicitado', registration_approved: 'Cadastro aprovado', registration_rejected: 'Cadastro recusado', team_password_reset: 'Senha da equipe redefinida', category_created: 'Categoria criada', login_success: 'Login realizado', login_failed: 'Tentativa de login recusada', recovery_requested: 'Recuperação solicitada', password_reset: 'Senha recuperada', password_changed: 'Senha alterada', email_verified: 'E-mail confirmado', email_verification_requested: 'Confirmação de e-mail solicitada', sessions_revoked: 'Sessões encerradas', logout: 'Saída da conta', team_access_created: 'Acesso criado', team_access_role_changed: 'Perfil de acesso alterado', team_access_enabled: 'Acesso reativado', team_access_disabled: 'Acesso desativado', product_created: 'Equipamento criado', product_updated: 'Equipamento atualizado', product_deleted: 'Equipamento excluído' };

export default function AdminSecurity({ user, onExpired }) {
  const [settings, setSettings] = useState(null); const [events, setEvents] = useState([]);
  const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    try {
      setSettings(await api('/api/admin/security'));
      if (user.role === 'owner') setEvents((await api('/api/admin/security/events')).events);
    } catch (err) { setError(err.message); onExpired(err); }
  }, [user.role, onExpired]);
  useEffect(() => { load(); }, [load]);
  const submit = async (event, action) => {
    event.preventDefault(); const form = event.currentTarget; const data = Object.fromEntries(new FormData(form));
    setError(''); setMessage('');
    if (action === 'password' && data.password !== data.confirmation) return setError('As senhas não conferem.');
    setBusy(action);
    try {
      await api(`/api/admin/security/${action}`, { method: 'POST', data });
      form.reset();
      if (action !== 'email') { onExpired(); return; }
      setMessage('Solicitação registrada. Confira sua caixa de entrada e confirme o link para ativar o e-mail de recuperação.'); await load();
    } catch (err) { setError(err.message); onExpired(err); }
    finally { setBusy(''); }
  };
  if (!settings) return <><ErrorMessage>{error}</ErrorMessage>{!error && <Spinner>Carregando segurança…</Spinner>}</>;
  return <section className="security-panel" aria-label="Segurança da conta">
    <p className="security-notice"><ShieldCheck size={20} /> Sessões expiram após 30 minutos sem atividade ou 8 horas de acesso. Alterar ou recuperar a senha encerra todos os acessos.</p>
    <ErrorMessage>{error}</ErrorMessage>{message && <p className="security-notice" role="status">{message}</p>}
    <div className="security-grid">
      <form className="profile-form" onSubmit={e => submit(e, 'username')}><ShieldCheck size={23} /><h2>Nome de usuário</h2><p>Altere o nome usado para entrar no painel. Ao salvar, entre novamente com o novo nome e a mesma senha.</p><label>Novo nome de usuário<input name="username" required minLength={3} maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false} pattern="[a-zA-Z0-9._\-]+" defaultValue={user.username === 'app153' ? 'APP153' : user.username} /></label><label>Confirme sua senha atual<input name="currentPassword" type="password" required maxLength={200} autoComplete="current-password" /></label><button className="button secondary" disabled={!!busy}>{busy === 'username' ? 'Salvando…' : 'Alterar nome de usuário'}</button></form>
      <form onSubmit={e => submit(e, 'password')}><LockKeyhole size={23} /><h2>Trocar senha</h2><p>Use uma senha exclusiva ou uma frase longa. Não compartilhe seu acesso.</p><label>Senha atual<input name="currentPassword" type="password" required maxLength={200} autoComplete="current-password" /></label><label>Nova senha<input name="password" type="password" required minLength={6} maxLength={200} autoComplete="new-password" /></label><label>Confirmar nova senha<input name="confirmation" type="password" required minLength={6} maxLength={200} autoComplete="new-password" /></label><button className="button primary" disabled={!!busy}>{busy === 'password' ? 'Salvando…' : 'Alterar senha e sair'}</button></form>
      <form onSubmit={e => submit(e, 'email')}><Mail size={23} /><h2>E-mail de recuperação</h2><p>{settings.emailVerified ? `Confirmado: ${settings.email}` : 'Você ainda não confirmou um e-mail de recuperação.'}</p>{!settings.mailConfigured && <p className="security-notice">O responsável precisa configurar o envio de e-mails para ativar a recuperação.</p>}<label>E-mail<input name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={settings.email} /></label><label>Confirme sua senha atual<input name="currentPassword" type="password" required maxLength={200} autoComplete="current-password" /></label><button className="button secondary" disabled={!!busy || !settings.mailConfigured}>{busy === 'email' ? 'Solicitando…' : 'Enviar confirmação'}</button></form>
      <form onSubmit={e => submit(e, 'revoke-sessions')}><LogOut size={23} /><h2>Encerrar acessos</h2><p>{settings.activeSessions} {settings.activeSessions === 1 ? 'sessão ativa' : 'sessões ativas'}. Encerra também o acesso neste dispositivo.</p><label>Confirme sua senha atual<input name="currentPassword" type="password" required maxLength={200} autoComplete="current-password" /></label><button className="button secondary" disabled={!!busy}>Sair de todos os dispositivos</button></form>
    </div>
    {user.role === 'owner' && <div className="security-events"><h2>Eventos de segurança</h2><p>Últimos 100 eventos. Registros mantidos por 90 dias; senhas e links de recuperação não são registrados.</p><div className="security-table-wrap"><table><thead><tr><th>Quando</th><th>Evento</th><th>Usuário</th><th>Origem</th></tr></thead><tbody>{events.map((event, i) => <tr key={i}><td>{new Date(event.at * 1000).toLocaleString('pt-BR')}</td><td>{labels[event.action.split(':')[0]] || event.action}{event.action.includes(':') && <small>{event.action.split(':').slice(1).join(':')}</small>}</td><td>{event.actor || 'Não autenticado'}</td><td>{event.ip}</td></tr>)}</tbody></table></div></div>}
  </section>;
}
