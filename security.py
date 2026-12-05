"""Authentication, recovery and session controls for the catalog.

Only token digests are persisted. Email delivery happens outside HTTP requests.
"""
import hashlib
import hmac
import json
import logging
import os
import queue
import re
import secrets
import smtplib
import ssl
import threading
import time
import uuid
from email.message import EmailMessage
from urllib.parse import urlsplit

SESSION_MAX_AGE = 8 * 60 * 60
SESSION_IDLE = 30 * 60
TOKEN_AGE = 20 * 60
GENERIC_RECOVERY = 'Se houver uma conta com esse e-mail verificado, enviaremos as instruções de recuperação.'
mail_queue = queue.Queue(maxsize=100)
_worker = None
_worker_lock = threading.Lock()


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def new_password(value):
    if not isinstance(value, str) or not 6 <= len(value) <= 200:
        raise ValueError('Use uma senha de 6 a 200 caracteres. Uma frase longa é uma boa escolha.')
    weak = {'123456', '654321', 'abcdef', 'qwerty', 'senha123', 'password', '123456789012345', '12345678901234567890', 'passwordpassword', 'senhasenhasenha', 'administrador123', 'abcdefghijklmnop'}
    if value.casefold() in weak or len(set(value)) < 5:
        raise ValueError('Essa senha é muito previsível. Escolha uma frase longa e exclusiva.')
    return value


def email_address(value):
    if not isinstance(value, str) or len(value) > 254 or not re.fullmatch(r'[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+', value):
        raise ValueError('Informe um e-mail válido.')
    return value.strip().lower()


def public_url():
    value = os.environ.get('CATALOG_PUBLIC_URL', '').rstrip('/')
    parts = urlsplit(value)
    if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password or parts.path or parts.query or parts.fragment:
        return None
    return value


def mail_ready():
    return bool(public_url() and os.environ.get('CATALOG_SMTP_HOST') and os.environ.get('CATALOG_MAIL_FROM'))


def send_mail(recipient, token, purpose):
    """Never derive links from request headers or log links/credentials."""
    origin = public_url()
    if not origin:
        raise ValueError('Configure CATALOG_PUBLIC_URL com a origem HTTPS do site.')
    message = EmailMessage()
    message['From'] = os.environ['CATALOG_MAIL_FROM']
    message['To'] = recipient
    verify = purpose == 'verify_email'
    message['Subject'] = '153 · Confirme seu e-mail' if verify else '153 · Recuperação de acesso'
    action = 'verify' if verify else 'reset'
    message.set_content(
        ('Confirme o e-mail da sua conta 153.' if verify else 'Recebemos uma solicitação para redefinir sua senha 153.')
        + f'\n\n{origin}/admin#{action}={token}\n\n'
        + 'Este link é de uso único e expira em 20 minutos. Se não foi você, ignore esta mensagem. '
        + 'A equipe nunca solicita sua senha ou códigos de acesso.')
    deliver_message(message)


def deliver_message(message):
    """Shared TLS SMTP transport for account mail and the explicit delivery check."""
    host = os.environ['CATALOG_SMTP_HOST']
    mode = os.environ.get('CATALOG_SMTP_TLS', 'starttls')
    port = int(os.environ.get('CATALOG_SMTP_PORT', '465' if mode == 'ssl' else '587'))
    if mode not in {'ssl', 'starttls'}:
        raise ValueError('SMTP exige TLS.')
    context = ssl.create_default_context()
    client = smtplib.SMTP_SSL(host, port, timeout=15, context=context) if mode == 'ssl' else smtplib.SMTP(host, port, timeout=15)
    with client:
        if mode == 'starttls':
            client.ehlo()
            client.starttls(context=context)
            client.ehlo()
        if os.environ.get('CATALOG_SMTP_USER'):
            client.login(os.environ['CATALOG_SMTP_USER'], os.environ['CATALOG_SMTP_PASSWORD'])
        client.send_message(message)


def _deliver():
    while True:
        task = mail_queue.get()
        try:
            send_mail(*task)
        except Exception:
            # Avoid exception details: SMTP replies can contain addresses or other secrets.
            logging.error('Falha no envio de e-mail de segurança. Verifique a configuração SMTP.')
        finally:
            mail_queue.task_done()


def start_mail_worker():
    global _worker
    with _worker_lock:
        if _worker is None or not _worker.is_alive():
            _worker = threading.Thread(target=_deliver, name='security-mail', daemon=True)
            _worker.start()


def migrate(conn):
    for table, column, declaration in [
        ('users', 'email', 'TEXT'), ('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0'),
        ('users', 'disabled', 'INTEGER NOT NULL DEFAULT 0'), ('users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0'), ('sessions', 'last_seen', 'REAL NOT NULL DEFAULT 0'),
    ]:
        columns = {r[1] for r in conn.execute(f'PRAGMA table_info({table})')}
        if column not in columns:
            conn.execute(f'ALTER TABLE {table} ADD COLUMN {column} {declaration}')
    conn.executescript('''
      CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email) WHERE email IS NOT NULL;
      CREATE TABLE IF NOT EXISTS security_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, started REAL NOT NULL);
      CREATE TABLE IF NOT EXISTS security_tokens (digest TEXT PRIMARY KEY, user_id TEXT NOT NULL,
        purpose TEXT NOT NULL, target TEXT, expires REAL NOT NULL);
      CREATE TABLE IF NOT EXISTS security_events (id INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL,
        actor TEXT, action TEXT NOT NULL, ip TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS registration_requests (username TEXT PRIMARY KEY, salt TEXT NOT NULL,
        password TEXT NOT NULL, created REAL NOT NULL);
    ''')
    # Invalidate sessions issued before idle expiration was introduced.
    conn.execute('DELETE FROM sessions WHERE last_seen=0')
    # Password changes are optional; release flags left by previous versions.
    conn.execute('UPDATE users SET must_change_password=0 WHERE must_change_password<>0')


def audit(conn, actor, action, ip):
    conn.execute('INSERT INTO security_events(at,actor,action,ip) VALUES (?,?,?,?)', (time.time(), actor, action, ip))
    conn.execute('DELETE FROM security_events WHERE at<?', (time.time() - 90 * 86400,))


def consume_limit(conn, key, maximum=5, window=900):
    now = time.time()
    # Caller owns a write transaction, so concurrent requests cannot bypass limits.
    row = conn.execute('SELECT * FROM security_limits WHERE key=?', (key,)).fetchone()
    conn.execute('DELETE FROM security_limits WHERE started<?', (now - 86400,))
    if row and now - row['started'] < window:
        if row['count'] >= maximum:
            return False
        conn.execute('UPDATE security_limits SET count=count+1 WHERE key=?', (key,))
    else:
        conn.execute('INSERT OR REPLACE INTO security_limits VALUES (?,?,?)', (key, 1, now))
    return True


def issue_token(conn, user_id, purpose, target=None):
    token = secrets.token_urlsafe(40)
    conn.execute('DELETE FROM security_tokens WHERE expires<? OR (user_id=? AND purpose=?)', (time.time(), user_id, purpose))
    conn.execute('INSERT INTO security_tokens VALUES (?,?,?,?,?)', (digest(token), user_id, purpose, target, time.time() + TOKEN_AGE))
    return token


class SecurityRoutes:
    """Mixin; database and password hashing supplied by the application's Handler."""

    def security_get(self, route):
        if route not in {'/api/admin/security', '/api/admin/security/events', '/api/admin/registrations'}:
            return False
        user = self.user()
        if not user:
            self.respond(401, {'error': 'Entre para acessar o painel.'})
            return True
        with self.database() as conn:
            if route == '/api/admin/registrations':
                if user['role'] != 'owner':
                    self.respond(403, {'error': 'Apenas o administrador gerencia cadastros.'})
                    return True
                requests = [dict(r) for r in conn.execute('SELECT username,created FROM registration_requests ORDER BY created')]
                self.respond(200, {'requests': requests})
            elif route.endswith('/events'):
                if user['role'] != 'owner':
                    self.respond(403, {'error': 'Apenas o administrador acessa os registros.'})
                    return True
                events = [dict(r) for r in conn.execute('SELECT at,actor,action,ip FROM security_events ORDER BY id DESC LIMIT 100')]
                self.respond(200, {'events': events})
            else:
                row = conn.execute('SELECT email,email_verified FROM users WHERE id=?', (user['id'],)).fetchone()
                count = conn.execute('SELECT COUNT(*) FROM sessions WHERE user_id=? AND expires>? AND last_seen>?', (user['id'], time.time(), time.time() - SESSION_IDLE)).fetchone()[0]
                self.respond(200, {'email': row['email'] or '', 'emailVerified': bool(row['email_verified']), 'mailConfigured': mail_ready(), 'activeSessions': count})
        return True

    def security_post(self, route, method):
        routes = {'/api/login', '/api/register', '/api/setup', '/api/forgot-password', '/api/reset-password', '/api/verify-email',
                  '/api/admin/registrations/approve', '/api/admin/registrations/reject',
                  '/api/admin/security/email', '/api/admin/security/password', '/api/admin/security/username', '/api/admin/security/revoke-sessions',
                  '/api/admin/users/disable', '/api/admin/users/enable', '/api/admin/users/role', '/api/admin/users/reset-password'}
        if method != 'POST' or route not in routes:
            return False
        ip = self.client_address[0]  # Never trust caller-supplied X-Forwarded-For.
        if route == '/api/setup':
            self.respond(403, {'error': 'A configuração inicial é feita somente pelo terminal do servidor: python manage_admin.py create-owner.'})
            return True
        data = self.read_json()
        if route == '/api/register':
            username = data.get('username')
            if not isinstance(username, str) or not re.fullmatch(r'[a-z0-9._-]{3,60}', username.strip().lower()):
                raise ValueError('Use de 3 a 60 letras, números, ponto, hífen ou sublinhado no usuário.')
            username = username.strip().lower()
            password = new_password(data.get('password'))
            with self.database() as conn:
                conn.execute('BEGIN IMMEDIATE')
                if not consume_limit(conn, 'register:ip:' + ip, 5):
                    self.respond(429, {'error': 'Muitos cadastros. Aguarde 15 minutos.'})
                    return True
                # A retry must never replace the password of an existing request.
                if (conn.execute('SELECT 1 FROM users WHERE username=?', (username,)).fetchone()
                        or conn.execute('SELECT 1 FROM registration_requests WHERE username=?', (username,)).fetchone()):
                    self.respond(409, {'error': 'Este usuário já possui uma conta ou cadastro pendente. Entre ou escolha outro usuário.'})
                    return True
                if conn.execute('SELECT COUNT(*) FROM registration_requests').fetchone()[0] >= 500:
                    self.respond(503, {'error': 'Cadastros temporariamente indisponíveis. Procure a equipe.'})
                    return True
                salt = secrets.token_hex(16)
                conn.execute('INSERT INTO registration_requests VALUES (?,?,?,?)',
                             (username, salt, self.hash_password(password, salt), time.time()))
                audit(conn, username, 'registration_requested', ip)
            self.respond(201, {'message': 'Cadastro enviado! Aguarde a aprovação de um administrador. Depois, entre com seu usuário e senha.'})
            return True
        if route == '/api/login':
            username = data.get('username', '')
            password = data.get('password', '')
            if not isinstance(username, str) or not 1 <= len(username) <= 60 or not isinstance(password, str) or not 1 <= len(password) <= 200:
                raise ValueError('Informe usuário e senha válidos.')
            username = username.strip().lower()
            keys = ['login:ip:' + ip, 'login:user:' + digest(username)]
            with self.database() as conn:
                conn.execute('BEGIN IMMEDIATE')
                permitted = consume_limit(conn, keys[0], 20) and consume_limit(conn, keys[1], 5)
                row = conn.execute('SELECT * FROM users WHERE username=?', (username,)).fetchone()
            if not permitted:
                self.respond(429, {'error': 'Muitas tentativas. Tente novamente em 15 minutos.'})
                return True
            candidate = self.hash_password(password, row['salt'] if row else '0' * 32)
            valid = hmac.compare_digest(candidate, row['password'] if row else '0' * 64)
            with self.database() as conn:
                if not row or not valid or row['disabled']:
                    audit(conn, None, 'login_failed', ip)
                    self.respond(401, {'error': 'Usuário ou senha incorretos.'})
                    return True
                # Recheck inside the session transaction: password reset or disable may race login.
                conn.execute('BEGIN IMMEDIATE')
                current = conn.execute('SELECT * FROM users WHERE id=?', (row['id'],)).fetchone()
                if current['disabled'] or current['password'] != row['password']:
                    self.respond(401, {'error': 'Usuário ou senha incorretos.'})
                    return True
                conn.execute('DELETE FROM security_limits WHERE key=?', (keys[1],))
                token = self.create_session(conn, current['id'])
                audit(conn, current['username'], 'login_success', ip)
                user = {k: current[k] for k in ('id', 'username', 'role', 'must_change_password')}
                user['must_change_password'] = 0
            self.respond(200, {'user': user}, self.session_cookie(token))
            return True
        if route == '/api/forgot-password':
            # Delivery is asynchronous; status and response do not disclose whether a user exists.
            if not mail_ready():
                self.respond(503, {'error': 'A recuperação por e-mail ainda não foi configurada. Procure o responsável pelo painel.'})
                return True
            email = email_address(data.get('email', ''))
            with self.database() as conn:
                conn.execute('BEGIN IMMEDIATE')
                allowed = consume_limit(conn, 'reset:ip:' + ip, 5) and consume_limit(conn, 'reset:email:' + digest(email), 3)
                row = conn.execute('SELECT id FROM users WHERE email=? AND email_verified=1 AND disabled=0', (email,)).fetchone()
                token = None
                if row and allowed:
                    token = issue_token(conn, row['id'], 'reset')
                if allowed:
                    audit(conn, None, 'recovery_requested', ip)
            if token:
                try:
                    mail_queue.put_nowait((email, token, 'reset'))
                except queue.Full:
                    logging.error('Fila de e-mails de segurança cheia.')
            self.respond(200, {'message': GENERIC_RECOVERY})
            return True
        if route in {'/api/reset-password', '/api/verify-email'}:
            token = data.get('token', '')
            if not isinstance(token, str) or not 30 <= len(token) <= 200:
                raise ValueError('Link inválido ou expirado. Solicite um novo link.')
            purpose = 'reset' if route.endswith('reset-password') else 'verify_email'
            password = new_password(data.get('password')) if purpose == 'reset' else None
            with self.database() as conn:
                conn.execute('BEGIN IMMEDIATE')
                if not consume_limit(conn, 'token:ip:' + ip, 15):
                    self.respond(429, {'error': 'Muitas tentativas. Aguarde 15 minutos.'})
                    return True
                row = conn.execute('SELECT t.*, u.username, u.disabled FROM security_tokens t JOIN users u ON u.id=t.user_id WHERE digest=? AND purpose=? AND expires>?', (digest(token), purpose, time.time())).fetchone()
                if not row or row['disabled']:
                    self.respond(400, {'error': 'Link inválido ou expirado. Solicite um novo link.'})
                    return True
                if purpose == 'reset':
                    salt = secrets.token_hex(16)
                    conn.execute('UPDATE users SET salt=?,password=?,must_change_password=0 WHERE id=?', (salt, self.hash_password(password, salt), row['user_id']))
                    conn.execute('DELETE FROM sessions WHERE user_id=?', (row['user_id'],))
                    conn.execute('DELETE FROM security_tokens WHERE user_id=?', (row['user_id'],))
                    conn.execute('DELETE FROM security_limits WHERE key=?', ('login:user:' + digest(row['username']),))
                else:
                    conn.execute('UPDATE users SET email=?,email_verified=1 WHERE id=?', (row['target'], row['user_id']))
                    conn.execute('DELETE FROM security_tokens WHERE user_id=?', (row['user_id'],))
                audit(conn, row['username'], 'password_reset' if purpose == 'reset' else 'email_verified', ip)
            self.respond(200, {'ok': True}, self.session_cookie('', 0) if purpose == 'reset' else None)
            return True
        user = self.user()
        if not user:
            self.respond(401, {'error': 'Sua sessão terminou. Entre novamente.'})
            return True
        password = data.get('currentPassword', '')
        if not isinstance(password, str) or not 1 <= len(password) <= 200:
            raise ValueError('Confirme sua senha atual.')
        with self.database() as conn:
            conn.execute('BEGIN IMMEDIATE')
            if not consume_limit(conn, 'reauth:' + user['id'], 5):
                self.respond(429, {'error': 'Muitas tentativas. Aguarde 15 minutos.'})
                return True
            row = conn.execute('SELECT * FROM users WHERE id=? AND disabled=0', (user['id'],)).fetchone()
            if not row or not hmac.compare_digest(self.hash_password(password, row['salt']), row['password']):
                self.respond(403, {'error': 'Senha atual incorreta.'})
                return True
            if route == '/api/admin/security/email':
                if not mail_ready():
                    self.respond(503, {'error': 'O envio de e-mails ainda não foi configurado pelo responsável.'})
                    return True
                email = email_address(data.get('email'))
                if conn.execute('SELECT 1 FROM users WHERE email=? AND id<>?', (email, user['id'])).fetchone():
                    raise ValueError('Não foi possível usar este e-mail.')
                if not consume_limit(conn, 'verify:' + user['id'], 3):
                    self.respond(429, {'error': 'Aguarde 15 minutos antes de solicitar outro e-mail.'})
                    return True
                token = issue_token(conn, user['id'], 'verify_email', email)
                # Existing verified email remains valid until the new address is confirmed.
                audit(conn, user['username'], 'email_verification_requested', ip)
            elif route == '/api/admin/security/username':
                username = data.get('username')
                if not isinstance(username, str) or not re.fullmatch(r'[a-z0-9._-]{3,60}', username.strip().lower()):
                    raise ValueError('Use de 3 a 60 letras, números, ponto, hífen ou sublinhado no usuário.')
                username = username.strip().lower()
                if username == row['username']:
                    raise ValueError('Escolha um nome de usuário diferente do atual.')
                if (conn.execute('SELECT 1 FROM users WHERE username=?', (username,)).fetchone()
                        or conn.execute('SELECT 1 FROM registration_requests WHERE username=?', (username,)).fetchone()):
                    self.respond(409, {'error': 'Este nome de usuário já está em uso ou aguardando aprovação.'})
                    return True
                conn.execute('UPDATE users SET username=? WHERE id=?', (username, user['id']))
                conn.execute('DELETE FROM sessions WHERE user_id=?', (user['id'],))
                conn.execute('DELETE FROM security_tokens WHERE user_id=?', (user['id'],))
                conn.execute('DELETE FROM security_limits WHERE key IN (?,?)', ('login:user:' + digest(row['username']), 'login:user:' + digest(username)))
                audit(conn, row['username'], 'username_changed:' + username, ip)
            elif route == '/api/admin/security/password':
                value = new_password(data.get('password'))
                if hmac.compare_digest(value, password):
                    raise ValueError('Escolha uma senha diferente da atual.')
                salt = secrets.token_hex(16)
                conn.execute('UPDATE users SET salt=?,password=?,must_change_password=0 WHERE id=?', (salt, self.hash_password(value, salt), user['id']))
                conn.execute('DELETE FROM sessions WHERE user_id=?', (user['id'],))
                conn.execute('DELETE FROM security_tokens WHERE user_id=?', (user['id'],))
                audit(conn, user['username'], 'password_changed', ip)
            elif route == '/api/admin/security/revoke-sessions':
                conn.execute('DELETE FROM sessions WHERE user_id=?', (user['id'],))
                audit(conn, user['username'], 'sessions_revoked', ip)
            elif route in {'/api/admin/registrations/approve', '/api/admin/registrations/reject'}:
                if row['role'] != 'owner':
                    self.respond(403, {'error': 'Apenas o administrador gerencia cadastros.'})
                    return True
                username = data.get('username')
                if not isinstance(username, str) or not 3 <= len(username) <= 60:
                    raise ValueError('Escolha um cadastro válido.')
                request = conn.execute('SELECT * FROM registration_requests WHERE username=?', (username,)).fetchone()
                if not request:
                    self.respond(409, {'error': 'Este cadastro já foi analisado. Atualize a lista.'})
                    return True
                if route.endswith('/approve'):
                    if conn.execute('SELECT 1 FROM users WHERE username=?', (username,)).fetchone():
                        self.respond(409, {'error': 'Este usuário já possui acesso. Recuse o cadastro duplicado.'})
                        return True
                    conn.execute('INSERT INTO users(id,username,salt,password,role,must_change_password) VALUES (?,?,?,?,?,0)',
                                 (str(uuid.uuid4()), username, request['salt'], request['password'], 'editor'))
                conn.execute('DELETE FROM registration_requests WHERE username=?', (username,))
                audit(conn, user['username'], ('registration_approved:' if route.endswith('/approve') else 'registration_rejected:') + username, ip)
            elif route == '/api/admin/users/reset-password':
                if row['role'] != 'owner':
                    self.respond(403, {'error': 'Apenas o administrador redefine senhas da equipe.'})
                    return True
                username = data.get('username')
                if not isinstance(username, str) or not 3 <= len(username) <= 60:
                    raise ValueError('Escolha um acesso válido.')
                target = conn.execute('SELECT * FROM users WHERE username=?', (username,)).fetchone()
                if not target or target['id'] == user['id']:
                    raise ValueError('Para sua própria conta, use Trocar senha em Segurança da conta.')
                value = new_password(data.get('password'))
                salt = secrets.token_hex(16)
                conn.execute('UPDATE users SET salt=?,password=?,must_change_password=0 WHERE id=?',
                             (salt, self.hash_password(value, salt), target['id']))
                conn.execute('DELETE FROM sessions WHERE user_id=?', (target['id'],))
                conn.execute('DELETE FROM security_tokens WHERE user_id=?', (target['id'],))
                conn.execute('DELETE FROM security_limits WHERE key=?', ('login:user:' + digest(username),))
                audit(conn, user['username'], 'team_password_reset:' + username, ip)
            elif route in {'/api/admin/users/disable', '/api/admin/users/enable', '/api/admin/users/role'}:
                # Check permissions again under the write lock: another admin can revoke access.
                if row['role'] != 'owner':
                    self.respond(403, {'error': 'Apenas o administrador gerencia acessos.'})
                    return True
                username = data.get('username')
                if not isinstance(username, str) or not 1 <= len(username) <= 60:
                    raise ValueError('Escolha um acesso válido.')
                target = conn.execute('SELECT * FROM users WHERE username=?', (username,)).fetchone()
                if not target:
                    raise ValueError('Acesso não encontrado.')
                next_role = data.get('role') if route.endswith('/role') else target['role']
                if next_role not in {'owner', 'editor'}:
                    raise ValueError('Escolha Administrador ou Equipe para o perfil de acesso.')
                disabled = 1 if route.endswith('/disable') else 0 if route.endswith('/enable') else target['disabled']
                if target['role'] == 'owner' and not target['disabled'] and (next_role != 'owner' or disabled):
                    count = conn.execute("SELECT COUNT(*) FROM users WHERE role='owner' AND disabled=0").fetchone()[0]
                    if count <= 1:
                        raise ValueError('Mantenha pelo menos um administrador ativo na empresa.')
                if target['id'] == row['id']:
                    raise ValueError('Peça a outro administrador para alterar seu perfil ou seu acesso.')
                conn.execute('UPDATE users SET role=?,disabled=? WHERE id=?', (next_role, disabled, target['id']))
                # Any permission/status change requires a fresh login and revokes recovery links.
                conn.execute('DELETE FROM sessions WHERE user_id=?', (target['id'],))
                conn.execute('DELETE FROM security_tokens WHERE user_id=?', (target['id'],))
                action = 'team_access_role_changed' if route.endswith('/role') else 'team_access_disabled' if disabled else 'team_access_enabled'
                audit(conn, user['username'], action + ':' + target['username'] + ':' + next_role, ip)
            conn.execute('DELETE FROM security_limits WHERE key=?', ('reauth:' + user['id'],))
        if route == '/api/admin/security/email':
            try:
                mail_queue.put_nowait((email, token, 'verify_email'))
            except queue.Full:
                self.respond(503, {'error': 'Envio indisponível agora. Tente novamente mais tarde.'})
                return True
        self.respond(200, {'ok': True}, self.session_cookie('', 0) if route.endswith(('/password', '/username', '/revoke-sessions')) else None)
        return True
