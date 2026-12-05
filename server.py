"""Servidor local 153: catálogo compartilhado, SQLite e administração autenticada."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from http.cookies import SimpleCookie, CookieError
from pathlib import Path
from urllib.parse import urlsplit, unquote
from contextlib import contextmanager
import argparse
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import socket
import sqlite3
import time
import uuid
import unicodedata
import security
import content as site_content

ROOT = Path(__file__).resolve().parent
DEFAULT_CATEGORIES = {'computadores': 'Computadores', 'leitores': 'Leitores', 'monitores': 'Monitores', 'impressoras': 'Impressoras', 'suprimentos': 'Suprimentos'}
AVAILABILITY = {'consultar', 'disponivel', 'sob_encomenda', 'indisponivel'}
DATA = ROOT / '.data'
MAX_IMAGE = 5 * 1024 * 1024
MAX_VIDEO = 100 * 1024 * 1024
WEB_ROOT = ROOT / 'dist'
APP_ROUTES = {'/', '/index.html', '/admin', '/admin.html', '/equipamentos', '/equipamentos.html',
              '/sistemas', '/sistemas.html', '/boraaqui', '/boraaqui.html'}


class LocalHTTPServer(ThreadingHTTPServer):
    # Windows permits duplicate listeners with SO_REUSEADDR, leaving requests
    # with the old process even after a new server reports it has started.
    allow_reuse_address = os.name != 'nt'

    def server_bind(self):
        if os.name == 'nt':
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


@contextmanager
def db():
    conn = sqlite3.connect(DATA / 'catalog.sqlite3', timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def bootstrap_owner(conn):
    """Install the private delivery credential once; never restore it after edits."""
    if conn.execute("SELECT 1 FROM metadata WHERE key='initial_owner_installed'").fetchone():
        return
    if conn.execute('SELECT 1 FROM users LIMIT 1').fetchone():
        conn.execute("INSERT INTO metadata VALUES ('initial_owner_installed','existing-installation')")
        return
    config_file = ROOT / 'initial-admin.json'
    if not config_file.is_file():
        return
    config = json.loads(config_file.read_text(encoding='utf-8'))
    username = config.get('username', '')
    salt = config.get('salt', '')
    hashed = config.get('passwordHash', '')
    if (not isinstance(username, str) or not re.fullmatch(r'[a-z0-9._-]{3,60}', username)
            or not isinstance(salt, str) or not re.fullmatch(r'[a-f0-9]{32}', salt)
            or not isinstance(hashed, str) or not re.fullmatch(r'[a-f0-9]{64}', hashed)):
        raise ValueError('Configuração inicial do administrador inválida.')
    identifier = str(uuid.uuid4())
    conn.execute('INSERT INTO users(id,username,salt,password,role,must_change_password) VALUES (?,?,?,?,?,0)',
                 (identifier, username, salt, hashed, 'owner'))
    conn.execute("INSERT INTO metadata VALUES ('initial_owner_installed',?)", (identifier,))
    security.audit(conn, username, 'initial_admin_created', 'installation')


def initialize(bootstrap=False):
    DATA.mkdir(parents=True, exist_ok=True)
    (DATA / 'media').mkdir(exist_ok=True)
    with db() as conn:
        conn.executescript('''
          CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL,
            salt TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires REAL NOT NULL);
          CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT);
          CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT PRIMARY KEY, failures INTEGER, started REAL);
          CREATE TABLE IF NOT EXISTS categories (id TEXT PRIMARY KEY, name TEXT NOT NULL,
            normalized TEXT UNIQUE NOT NULL, position INTEGER NOT NULL);
        ''')
        security.migrate(conn)
        conn.executemany('INSERT OR IGNORE INTO categories VALUES (?,?,?,?)',
                         [(key, name, category_key(name), i) for i, (key, name) in enumerate(DEFAULT_CATEGORIES.items())])
        if not conn.execute("SELECT 1 FROM metadata WHERE key='seeded'").fetchone():
            products = json.loads((ROOT / 'catalogo-inicial.json').read_text(encoding='utf-8'))
            conn.executemany('INSERT INTO products VALUES (?,?)', [(p['id'], json.dumps(p, ensure_ascii=False)) for p in products])
            conn.execute("INSERT INTO metadata VALUES ('seeded','1')")
        if bootstrap:
            bootstrap_owner(conn)


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac('sha256', password.encode(), bytes.fromhex(salt), 600_000).hex()


def clean_text(value, label, limit, required=False):
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise ValueError(f'Confira o campo {label} (máximo de {limit} caracteres).')
    return value.strip()


def clean_password(value):
    if not isinstance(value, str) or not 1 <= len(value) <= 200:
        raise ValueError('Informe uma senha válida de até 200 caracteres.')
    return value


def category_key(name):
    return ''.join(c for c in unicodedata.normalize('NFKD', name.casefold()) if not unicodedata.combining(c))


def category_map(conn):
    return {row['id']: row['name'] for row in conn.execute('SELECT id,name FROM categories ORDER BY position,id')}


def validate_product(data):
    result = {k: clean_text(data.get(k, ''), label, limit, required) for k, label, limit, required in [
        ('name', 'nome', 150, True), ('description', 'descrição', 1500, True),
        ('image', 'foto', 2000, False), ('imageAlt', 'descrição da foto', 200, False)]}
    category = data.get('category')
    if not isinstance(category, str):
        raise ValueError('Escolha uma categoria válida.')
    with db() as conn:
        category_exists = conn.execute('SELECT 1 FROM categories WHERE id=?', (category,)).fetchone()
    if not category_exists or data.get('availability') not in AVAILABILITY:
        raise ValueError('Escolha uma categoria e uma disponibilidade válidas.')
    if type(data.get('published')) is not bool:
        raise ValueError('Informe se o equipamento será publicado.')
    image = result['image']
    if image and not (urlsplit(image).scheme == 'https' and urlsplit(image).netloc or re.fullmatch(r'/media/[a-f0-9]{32}\.(png|jpg|webp)', image)):
        raise ValueError('Envie uma imagem ou use um endereço HTTPS de imagem.')
    specs = data.get('specs', [])
    if not isinstance(specs, list) or len(specs) > 60:
        raise ValueError('Use até 60 especificações.')
    if any(not isinstance(s, dict) for s in specs):
        raise ValueError('Confira as características do equipamento.')
    result['specs'] = [{'label': clean_text(s.get('label'), 'característica', 100, True),
                        'value': clean_text(s.get('value'), 'valor', 300, True)} for s in specs]
    result.update(category=data['category'], availability=data['availability'], published=data['published'])
    return result


class Handler(security.SecurityRoutes, SimpleHTTPRequestHandler):
    database = staticmethod(db)
    hash_password = staticmethod(password_hash)

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, format, *args):
        # Request bodies, query strings and fragment tokens never enter access logs.
        route = urlsplit(self.path).path if hasattr(self, "path") else "-"
        safe = re.sub(r"[^a-zA-Z0-9/_.-]", "_", route)[:150]
        super().log_message("%s %s", getattr(self, "command", "-"), safe)

    server_version = 'Catalog153'

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB_ROOT), **kwargs)

    def end_headers(self):
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: blob: data:; media-src 'self' https:; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; connect-src 'self' https://servicodados.ibge.gov.br https://*.tile.openstreetmap.org; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        if os.environ.get('CATALOG_SECURE_COOKIE') == '1':
            self.send_header('Strict-Transport-Security', 'max-age=31536000')
        if self.path.startswith('/admin'):
            self.send_header('X-Robots-Tag', 'noindex, nofollow')
        if self.path.startswith(('/api/', '/admin')):
            self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def host_ok(self):
        if len(self.headers.get_all('Host', [])) != 1:
            return False
        value = self.headers.get('Host', '')
        if not value or any(c.isspace() for c in value):
            return False
        try:
            parts = urlsplit('http://' + value)
            if parts.username or parts.password or parts.path or parts.query or parts.fragment or parts.port == 0:
                return False
            host = parts.hostname
        except ValueError:
            return False
        allowed = {'localhost', '127.0.0.1', '::1'}
        if os.environ.get('CATALOG_HOST'):
            allowed.add(os.environ['CATALOG_HOST'].lower())
        return host in allowed

    def respond(self, status, value, cookie=None):
        body = json.dumps(value, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        if cookie:
            self.send_header('Set-Cookie', cookie)
        self.end_headers()
        self.wfile.write(body)

    def user(self):
        try:
            cookie = SimpleCookie(self.headers.get('Cookie', ''))
            token = cookie['catalog_session'].value
            if not 30 <= len(token) <= 200:
                return None
        except (KeyError, ValueError, CookieError):
            return None
        now = time.time()
        with db() as conn:
            row = conn.execute('SELECT users.id,username,role,0 AS must_change_password FROM users JOIN sessions ON users.id=sessions.user_id WHERE token=? AND expires>? AND last_seen>? AND disabled=0', (security.digest(token), now, now - security.SESSION_IDLE)).fetchone()
            if row:
                conn.execute('UPDATE sessions SET last_seen=? WHERE token=?', (now, security.digest(token)))
        return dict(row) if row else None

    def session_cookie(self, token, age=security.SESSION_MAX_AGE):
        secure = '; Secure' if os.environ.get('CATALOG_SECURE_COOKIE') == '1' else ''
        return f'catalog_session={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={age}{secure}'

    def create_session(self, conn, user_id):
        token = secrets.token_urlsafe(40)
        now = time.time()
        conn.execute('DELETE FROM sessions WHERE expires<? OR last_seen<?', (now, now - security.SESSION_IDLE))
        # Cap simultaneous sessions per user; newest sign-ins take precedence.
        conn.execute('DELETE FROM sessions WHERE user_id=? AND token NOT IN (SELECT token FROM sessions WHERE user_id=? ORDER BY last_seen DESC LIMIT 4)', (user_id, user_id))
        conn.execute('INSERT INTO sessions(token,user_id,expires,last_seen) VALUES (?,?,?,?)', (security.digest(token), user_id, now + security.SESSION_MAX_AGE, now))
        return token

    def read_body(self, maximum):
        if self.headers.get('Transfer-Encoding') or len(self.headers.get_all('Content-Length', [])) != 1:
            raise ValueError('Tamanho de formulário inválido.')
        length = int(self.headers.get('Content-Length', '0'))
        if not 0 < length <= maximum:
            raise ValueError('Tamanho de formulário inválido.')
        content = self.rfile.read(length)
        if len(content) != length:
            raise ValueError('O envio não foi concluído. Tente novamente.')
        return content

    def read_json(self, maximum=100_000):
        if self.headers.get('Content-Type', '').split(';')[0] != 'application/json':
            raise ValueError('Envie dados em JSON.')
        body = self.read_body(maximum)
        def reject_constant(value):
            raise ValueError('Non-finite JSON number')
        try:
            data = json.loads(body, parse_constant=reject_constant)
        except (ValueError, RecursionError):
            raise ValueError('Formulário inválido.') from None
        if not isinstance(data, dict):
            raise ValueError('Formulário inválido.')
        return data

    def do_HEAD(self):
        if not self.host_ok():
            return self.send_error(400)
        if urlsplit(self.path).path in APP_ROUTES:
            return self.serve_app(head=True)
        if not self.static_path():
            return self.send_error(404)
        super().do_HEAD()

    def serve_app(self, head=False):
        entry = WEB_ROOT / 'index.html'
        if not entry.is_file():
            return self.send_error(503, 'Compile o React com npm run build antes de iniciar.')
        body = entry.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def static_path(self):
        raw = unquote(urlsplit(self.path).path)
        target = (WEB_ROOT / raw.lstrip('/')).resolve()
        if raw == '/':
            return True
        return (target.is_relative_to(WEB_ROOT)
                and not any(p.startswith('.') for p in Path(raw).parts)
                and target.suffix.lower() in {'.html', '.css', '.js', '.png', '.jpg', '.jpeg', '.webp', '.svg', '.ico', '.woff2', '.mp4', '.webm'}
                and not target.is_dir())

    def list_directory(self, path):
        self.send_error(404)

    def do_GET(self):
        if not self.host_ok():
            return self.send_error(400)
        route = urlsplit(self.path).path
        if route in APP_ROUTES:
            return self.serve_app()
        if route == '/api/session':
            with db() as conn:
                setup = not conn.execute('SELECT 1 FROM users LIMIT 1').fetchone()
            return self.respond(200, {'user': self.user(), 'setupRequired': setup, 'recoveryAvailable': security.mail_ready()})
        if self.security_get(route):
            return
        if route in {'/api/content', '/api/admin/content'}:
            if route.startswith('/api/admin'):
                user = self.user()
                if not user:
                    return self.respond(401, {'error': 'Entre para gerenciar o conteúdo.'})
                if user['role'] != 'owner':
                    return self.respond(403, {'error': 'Apenas administradores gerenciam o conteúdo do site.'})
            with db() as conn:
                saved = site_content.state(conn)
            return self.respond(200, saved if route.startswith('/api/admin') else {'content': site_content.public_content(saved)})
        if route == '/api/categories':
            with db() as conn:
                return self.respond(200, {'categories': category_map(conn)})
        if route in {'/api/products', '/api/admin/products'}:
            if route.startswith('/api/admin'):
                user = self.user()
                if not user:
                    return self.respond(401, {'error': 'Entre para acessar o painel.'})
            with db() as conn:
                products = [json.loads(row['data']) for row in conn.execute('SELECT data FROM products')]
                categories = category_map(conn)
            if route == '/api/products':
                products = [p for p in products if p['published']]
            return self.respond(200, {'products': sorted(products, key=lambda p: p['position']), 'categories': categories})
        if route == '/api/admin/users':
            user = self.user()
            if not user or user['role'] != 'owner':
                return self.respond(403, {'error': 'Apenas o administrador gerencia acessos.'})
            with db() as conn:
                users = [dict(r) for r in conn.execute('SELECT username,role,disabled FROM users ORDER BY username')]
            return self.respond(200, {'users': users})
        if route.startswith('/api/'):
            return self.respond(404, {'error': 'Recurso não encontrado.'})
        if re.fullmatch(r'/media/[a-f0-9]{32}\.(png|jpg|webp|mp4|webm)', route):
            file = DATA / 'media' / route.rsplit('/', 1)[-1]
            if not file.is_file():
                return self.send_error(404)
            body = file.read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', mimetypes.guess_type(file)[0])
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if not self.static_path():
            return self.send_error(404)
        super().do_GET()

    def mutation(self, method):
        if not self.host_ok():
            return self.respond(400, {'error': 'Endereço não permitido.'})
        origin = self.headers.get('Origin')
        expected = security.public_url()
        try:
            origin_bad = origin != expected if os.environ.get('CATALOG_PRODUCTION') == '1' else bool(origin and (urlsplit(origin).scheme not in {'http', 'https'} or urlsplit(origin).netloc != self.headers.get('Host')))
        except ValueError:
            origin_bad = True
        if self.headers.get('X-Catalog-Request') != '1' or origin_bad or self.headers.get('Sec-Fetch-Site') == 'cross-site':
            return self.respond(403, {'error': 'Requisição não permitida.'})
        route = urlsplit(self.path).path
        try:
            if self.security_post(route, method):
                return
            user = self.user()
            if not user:
                return self.respond(401, {'error': 'Sua sessão terminou. Entre novamente.'})
            if route == '/api/admin/content' and method == 'PUT':
                if user['role'] != 'owner':
                    return self.respond(403, {'error': 'Apenas administradores gerenciam o conteúdo do site.'})
                data = self.read_json(1_000_000)
                if data.get('action') not in {'save', 'publish'}:
                    raise ValueError('Escolha salvar rascunho ou publicar.')
                draft = site_content.validate(data.get('content'))
                with db() as conn:
                    conn.execute('BEGIN IMMEDIATE')
                    current_user = conn.execute('SELECT role,disabled FROM users WHERE id=?', (user['id'],)).fetchone()
                    if not current_user or current_user['disabled'] or current_user['role'] != 'owner':
                        return self.respond(403, {'error': 'Seu acesso à edição do site foi alterado.'})
                    saved = site_content.state(conn)
                    if type(data.get('version')) is not int or data['version'] != saved['version']:
                        return self.respond(409, {'error': 'Outra pessoa alterou o conteúdo. Recarregue antes de editar novamente.'})
                    saved.update(draft=draft, version=saved['version'] + 1)
                    if data['action'] == 'publish':
                        saved.update(published=draft, publishedAt=time.time())
                    conn.execute("INSERT OR REPLACE INTO metadata(key,value) VALUES ('site_content',?)", (json.dumps(saved, ensure_ascii=False),))
                    security.audit(conn, user['username'], 'site_content_' + data['action'], self.client_address[0])
                return self.respond(200, saved)
            if route == '/api/admin/categories' and method == 'POST':
                data = self.read_json()
                name = ' '.join(clean_text(data.get('name'), 'nome da categoria', 60, True).split())
                if len(name) < 2 or any(unicodedata.category(c).startswith('C') for c in name):
                    raise ValueError('Use um nome de categoria com 2 a 60 caracteres, sem caracteres de controle.')
                normalized = category_key(name)
                slug = re.sub(r'[^a-z0-9]+', '-', normalized).strip('-')[:60]
                if slug in {'todos', 'all', 'constructor', 'prototype', 'proto'} or not slug:
                    slug = 'categoria-' + secrets.token_hex(6)
                with db() as conn:
                    conn.execute('BEGIN IMMEDIATE')
                    if conn.execute('SELECT 1 FROM categories WHERE normalized=?', (normalized,)).fetchone():
                        return self.respond(409, {'error': 'Essa categoria já existe. Escolha a opção na lista.'})
                    if conn.execute('SELECT 1 FROM categories WHERE id=?', (slug,)).fetchone():
                        slug += '-' + secrets.token_hex(6)
                    position = conn.execute('SELECT COALESCE(MAX(position),-1)+1 FROM categories').fetchone()[0]
                    conn.execute('INSERT INTO categories VALUES (?,?,?,?)', (slug, name, normalized, position))
                    security.audit(conn, user['username'], 'category_created:' + slug, self.client_address[0])
                    categories = category_map(conn)
                return self.respond(201, {'category': {'id': slug, 'name': name}, 'categories': categories})
            if route == '/api/logout' and method == 'POST':
                cookie = SimpleCookie(self.headers.get('Cookie', ''))
                with db() as conn:
                    conn.execute('DELETE FROM sessions WHERE token=?', (hashlib.sha256(cookie['catalog_session'].value.encode()).hexdigest(),))
                    security.audit(conn, user['username'], 'logout', self.client_address[0])
                return self.respond(200, {'ok': True}, self.session_cookie('', 0))
            if route == '/api/admin/uploads' and method == 'POST':
                content = self.read_body(MAX_IMAGE)
                ext = 'png' if content.startswith(b'\x89PNG\r\n\x1a\n') else 'jpg' if content.startswith(b'\xff\xd8\xff') else 'webp' if content[:4] == b'RIFF' and content[8:12] == b'WEBP' else None
                if not ext:
                    raise ValueError('Envie uma imagem PNG, JPG ou WebP.')
                filename = secrets.token_hex(16) + '.' + ext
                (DATA / 'media' / filename).write_bytes(content)
                return self.respond(201, {'url': '/media/' + filename})
            if route == '/api/admin/video-upload' and method == 'POST':
                content = self.read_body(MAX_VIDEO)
                ext = 'mp4' if len(content) >= 12 and content[4:8] == b'ftyp' else 'webm' if content.startswith(b'\x1a\x45\xdf\xa3') else None
                if not ext:
                    raise ValueError('Envie um arquivo MP4 ou WebM válido.')
                filename = secrets.token_hex(16) + '.' + ext
                (DATA / 'media' / filename).write_bytes(content)
                return self.respond(201, {'url': '/media/' + filename})
            if route == '/api/admin/users' and method == 'POST':
                if user['role'] != 'owner':
                    return self.respond(403, {'error': 'Apenas o administrador pode criar acessos.'})
                data = self.read_json()
                username = clean_text(data.get('username'), 'usuário', 60, True).lower()
                password = security.new_password(data.get('password'))
                role = data.get('role', 'editor')
                if role not in {'owner', 'editor'}:
                    raise ValueError('Escolha Administrador ou Equipe para o perfil de acesso.')
                if not re.fullmatch(r'[a-z0-9._-]{3,60}', username):
                    raise ValueError('Use um usuário válido com pelo menos 3 caracteres.')
                salt = secrets.token_hex(16)
                with db() as conn:
                    conn.execute('BEGIN IMMEDIATE')
                    if not security.consume_limit(conn, 'reauth:' + user['id'], 5):
                        return self.respond(429, {'error': 'Muitas tentativas. Aguarde 15 minutos.'})
                    current = conn.execute('SELECT * FROM users WHERE id=? AND disabled=0', (user['id'],)).fetchone()
                    if not current or current['role'] != 'owner':
                        return self.respond(403, {'error': 'Somente administradores podem gerenciar acessos.'})
                    current_password = clean_password(data.get('currentPassword'))
                    if not current or not hmac.compare_digest(password_hash(current_password, current['salt']), current['password']):
                        return self.respond(403, {'error': 'Senha atual incorreta.'})
                    conn.execute('INSERT INTO users(id,username,salt,password,role,must_change_password) VALUES (?,?,?,?,?,0)', (str(uuid.uuid4()), username, salt, password_hash(password, salt), role))
                    security.audit(conn, user['username'], 'team_access_created:' + username + ':' + role, self.client_address[0])
                    conn.execute('DELETE FROM security_limits WHERE key=?', ('reauth:' + user['id'],))
                return self.respond(201, {'ok': True})
            if route == '/api/admin/products' and method == 'POST':
                product = validate_product(self.read_json())
                with db() as conn:
                    rows = [json.loads(r['data']) for r in conn.execute('SELECT data FROM products')]
                    product.update(id=str(uuid.uuid4()), version=1, position=max((p['position'] for p in rows), default=-1) + 1)
                    conn.execute('INSERT INTO products VALUES (?,?)', (product['id'], json.dumps(product, ensure_ascii=False)))
                    security.audit(conn, user['username'], 'product_created:' + product['id'], self.client_address[0])
                return self.respond(201, {'product': product})
            match = re.fullmatch(r'/api/admin/products/([a-f0-9-]{36})', route)
            if match and method in {'PUT', 'DELETE'}:
                data = self.read_json()
                if type(data.get('version')) is not int or data['version'] < 1:
                    raise ValueError('Informe uma versão válida do equipamento.')
                product = validate_product(data) if method == 'PUT' else None
                with db() as conn:
                    conn.execute('BEGIN IMMEDIATE')
                    row = conn.execute('SELECT data FROM products WHERE id=?', (match[1],)).fetchone()
                    if not row:
                        return self.respond(404, {'error': 'Equipamento não encontrado.'})
                    current = json.loads(row['data'])
                    if data.get('version') != current['version']:
                        return self.respond(409, {'error': 'Outra pessoa atualizou este equipamento. Recarregue a lista antes de editar.'})
                    if method == 'DELETE':
                        conn.execute('DELETE FROM products WHERE id=?', (match[1],))
                    else:
                        product.update(id=current['id'], position=current['position'], version=current['version'] + 1)
                        conn.execute('UPDATE products SET data=? WHERE id=?', (json.dumps(product, ensure_ascii=False), match[1]))
                    security.audit(conn, user['username'], ('product_deleted:' if method == 'DELETE' else 'product_updated:') + match[1], self.client_address[0])
                return self.respond(200, {'product': product, 'ok': True})
            self.respond(404, {'error': 'Recurso não encontrado.'})
        except json.JSONDecodeError:
            self.respond(400, {'error': 'Formulário inválido.'})
        except ValueError as error:
            self.respond(400, {'error': str(error)})
        except (TypeError, AttributeError):
            self.respond(400, {'error': 'Confira os dados enviados.'})
        except sqlite3.IntegrityError:
            self.respond(409, {'error': 'Esse usuário já existe. Escolha outro nome.'})
        except (sqlite3.Error, OSError):
            self.respond(503, {'error': 'Não foi possível salvar agora. Tente novamente.'})

    def do_POST(self):
        self.mutation('POST')

    def do_PUT(self):
        self.mutation('PUT')

    def do_DELETE(self):
        self.mutation('DELETE')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--data-dir', type=Path, default=DATA)
    args = parser.parse_args()
    DATA = args.data_dir.resolve()
    if os.environ.get('CATALOG_PRODUCTION') == '1':
        if os.environ.get('CATALOG_SECURE_COOKIE') != '1' or not security.public_url() or urlsplit(security.public_url()).hostname != os.environ.get('CATALOG_HOST'):
            parser.error('Produção exige CATALOG_SECURE_COOKIE=1, CATALOG_HOST e CATALOG_PUBLIC_URL HTTPS correspondente.')
    try:
        httpd = LocalHTTPServer(('127.0.0.1', args.port), Handler)
    except OSError as error:
        parser.exit(1, f'Não foi possível abrir a porta {args.port}. Encerre o servidor anterior antes de iniciar novamente. ({error})\n')
    with httpd:
        initialize(bootstrap=True)
        security.start_mail_worker()
        print(f'153 rodando em http://localhost:{args.port} | Painel: http://localhost:{args.port}/admin', flush=True)
        httpd.serve_forever()
