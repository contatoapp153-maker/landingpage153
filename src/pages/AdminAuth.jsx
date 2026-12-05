import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, LockKeyhole, ShieldCheck, LoaderCircle } from 'lucide-react';
import { api } from '../lib.js';
import { ErrorMessage } from '../components/UI.jsx';
import './admin-security.css';

export const hasSecurityLink = () => /^#(reset|verify)=/.test(window.location.hash);

export default function AdminAuth({ setup, recoveryAvailable, onLogin, initialError, retry, onLinkDone }) {
  const [link, setLink] = useState(() => new URLSearchParams(window.location.hash.slice(1)));
  const [mode, setMode] = useState(() => link.has('reset') ? 'reset' : link.has('verify') ? 'verify' : 'login');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (link.has('reset') || link.has('verify')) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, [link]);
  useEffect(() => {
    const receiveLink = () => {
      const next = new URLSearchParams(window.location.hash.slice(1));
      if (!next.has('reset') && !next.has('verify')) return;
      setLink(next); setMode(next.has('reset') ? 'reset' : 'verify'); setError(''); setMessage('');
    };
    window.addEventListener('hashchange', receiveLink);
    return () => window.removeEventListener('hashchange', receiveLink);
  }, []);
  const changeMode = next => { setMode(next); setError(''); setMessage(''); };
  const submit = async event => {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    setError(''); setMessage('');
    if ((mode === 'reset' || mode === 'register') && data.get('password') !== data.get('confirmation')) return setError('As senhas não conferem.');
    setBusy(true);
    try {
      if (mode === 'login') {
        const result = await api('/api/login', { method: 'POST', data: { username: data.get('username'), password: data.get('password') } });
        onLinkDone?.(); onLogin(result.user);
      } else if (mode === 'register') {
        const result = await api('/api/register', { method: 'POST', data: { username: data.get('username'), password: data.get('password') } });
        form.reset(); setMode('login'); setMessage(result.message);
      } else if (mode === 'forgot') {
        const result = await api('/api/forgot-password', { method: 'POST', data: { email: data.get('email') } });
        setMessage(result.message); form.reset();
      } else {
        await api(mode === 'reset' ? '/api/reset-password' : '/api/verify-email', { method: 'POST', data: { token: link.get(mode === 'reset' ? 'reset' : 'verify'), ...(mode === 'reset' ? { password: data.get('password') } : {}) } });
        form.reset(); setMode('login'); setMessage(mode === 'reset' ? 'Senha redefinida. As sessões anteriores foram encerradas. Entre com a nova senha.' : 'E-mail confirmado. Você já pode usá-lo para recuperar sua senha.');
      }
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const titles = { login: 'Bom ter você aqui.', register: 'Crie sua conta.', forgot: 'Recupere seu acesso.', reset: 'Uma nova senha.', verify: 'Confirme seu e-mail.' };
  return <main className="auth-layout"><section className="auth-story"><Link to="/" className="logo"><img src="/assets/153-logo.png" alt="153, início" /></Link><div><p className="eyebrow">UM ESPAÇO PARA QUEM FAZ ACONTECER.</p><h1>Seu catálogo.<br /><em>Em boas mãos.</em></h1><p>Equipamentos, informações e novidades.<br />Tudo organizado, do seu jeito.</p><div className="auth-feature"><ShieldCheck size={17} /> Acesso exclusivo da equipe 153</div></div><Link to="/equipamentos" className="text-link"><ArrowLeft size={14} /> Voltar ao catálogo</Link><span className="auth-decoration" aria-hidden="true">✳</span></section><section className="auth-form-side"><div className="auth-card"><span className="auth-lock"><LockKeyhole size={23} /></span><p className="eyebrow">ÁREA DA EQUIPE</p><h2>{titles[mode]}</h2><p>{mode === 'login' ? 'Entre com seu acesso individual para cuidar do catálogo.' : mode === 'register' ? 'Escolha seu usuário e senha. Um administrador da equipe aprova seu acesso ao catálogo.' : mode === 'forgot' ? 'Informe o e-mail já confirmado na sua conta. O link de recuperação vale por 20 minutos.' : mode === 'reset' ? 'Escolha uma frase longa e exclusiva, com pelo menos 6 caracteres.' : 'Confirme para associar este endereço à sua conta 153.'}</p>
    <nav className="auth-public-links" aria-label="Explorar o site"><Link to="/">Ver site</Link><Link to="/equipamentos">Catálogo</Link><Link to="/sistemas">Sistemas</Link></nav>
    {initialError ? <><ErrorMessage>{initialError}</ErrorMessage><button className="button secondary" onClick={retry}>Tentar novamente</button></> : setup && mode === 'login' ? <p className="security-notice">O primeiro administrador deve ser criado no terminal do servidor. Procure o responsável pela instalação.</p> : <form className="auth-form" onSubmit={submit}>
      {(mode === 'login' || mode === 'register') && <label>Usuário<input name="username" required minLength={mode === 'register' ? 3 : 1} maxLength={60} autoCapitalize="none" autoComplete="username" spellCheck={false} placeholder="Seu usuário" /></label>}
      {mode === 'forgot' && recoveryAvailable && <label>E-mail de recuperação<input name="email" type="email" required maxLength={254} autoComplete="email" placeholder="voce@empresa.com.br" /></label>}
      {(mode === 'login' || mode === 'reset' || mode === 'register') && <label>{mode === 'reset' ? 'Nova senha' : 'Senha'}<div className="password-input"><input name="password" type={visible ? 'text' : 'password'} required minLength={mode === 'login' ? 1 : 6} maxLength={200} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /><button type="button" aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>}
      {(mode === 'reset' || mode === 'register') && <label>Confirme a senha<input name="confirmation" type="password" required minLength={6} maxLength={200} autoComplete="new-password" /></label>}
      {(mode === 'reset' || mode === 'register') && <p className="field-hint">Use pelo menos 6 caracteres e evite sequências óbvias. Senhas maiores também são aceitas.</p>}
      {mode === 'forgot' && !recoveryAvailable && <p className="security-notice" role="status">A recuperação por e-mail ainda não está disponível. Peça ao responsável pelo painel para redefinir sua senha.</p>}
      <ErrorMessage>{error}</ErrorMessage>{message && <p className="security-notice" role="status">{message}</p>}
      <button className="button primary" disabled={busy || (mode === 'forgot' && !recoveryAvailable)}>{busy && <LoaderCircle className="spin" size={17} />}{mode === 'login' ? 'Entrar no painel' : mode === 'register' ? 'Enviar cadastro' : mode === 'forgot' ? 'Enviar instruções' : mode === 'reset' ? 'Salvar nova senha' : 'Confirmar e-mail'}</button>
      {mode === 'login' && <button type="button" className="button secondary" disabled={busy} onClick={() => changeMode('register')}>Criar conta</button>}
      {mode === 'login' ? <button type="button" className="auth-recovery" disabled={busy} onClick={() => changeMode('forgot')}>Esqueci minha senha</button> : <button type="button" className="auth-recovery" disabled={busy} onClick={() => changeMode('login')}>Voltar para o login</button>}
    </form>}</div><span className="auth-copyright">153.app · Gestão do catálogo</span></section></main>;
}
