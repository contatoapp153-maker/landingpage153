"""Integração HTTP usando banco temporário; não altera o catálogo da empresa."""
import base64
import http.cookiejar
import json
import re
import secrets
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.request import build_opener, HTTPCookieProcessor, Request
from urllib.error import HTTPError
import server
import security


class CatalogTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='153-test-')
        cls.previous_data = server.DATA
        server.DATA = Path(cls.temp.name)
        server.initialize()
        class QuietHandler(server.Handler):
            def log_message(self, *args):
                pass
        cls.httpd = server.ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler)
        cls.base = f'http://127.0.0.1:{cls.httpd.server_port}'
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()
        cls.owner = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
        cls.password = secrets.token_hex(12)
        salt = secrets.token_hex(16)
        with server.db() as conn:
            conn.execute('INSERT INTO users(id,username,salt,password,role,must_change_password) VALUES (?,?,?,?,?,0)', ('owner-id', 'admin_test', salt, server.password_hash(cls.password, salt), 'owner'))
        status, _ = cls.request('/api/login', 'POST', {'username': 'admin_test', 'password': cls.password}, cls.owner)
        assert status == 200

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join()
        server.DATA = cls.previous_data
        cls.temp.cleanup()

    @classmethod
    def request(cls, path, method='GET', data=None, client=None, headers=None):
        request_headers = {'X-Catalog-Request': '1', 'Origin': cls.base}
        body = None
        if data is not None:
            body = data if isinstance(data, bytes) else json.dumps(data).encode()
            request_headers['Content-Type'] = 'image/png' if isinstance(data, bytes) else 'application/json'
        request_headers.update(headers or {})
        req = Request(cls.base + path, data=body, headers=request_headers, method=method)
        try:
            response = (client or build_opener()).open(req)
        except HTTPError as error:
            response = error
        raw = response.read()
        result = json.loads(raw) if response.headers.get('Content-Type', '').startswith('application/json') else raw
        return response.status, result

    def test_product_lifecycle_and_conflicts(self):
        status, result = self.request('/api/products')
        self.assertEqual(status, 200)
        self.assertEqual(len(result['products']), 13)
        sample = dict(result['products'][0])
        sample.update(name='Produto teste <script>', published=False)
        status, result = self.request('/api/admin/products', 'POST', sample, self.owner)
        self.assertEqual(status, 201)
        item = result['product']
        route = '/api/admin/products/' + item['id']
        public = self.request('/api/products')[1]['products']
        self.assertNotIn(item['id'], [p['id'] for p in public])
        status, result = self.request(route, 'PUT', {**item, 'published': True}, self.owner)
        self.assertEqual(status, 200)
        updated = result['product']
        self.assertIn(item['id'], [p['id'] for p in self.request('/api/products')[1]['products']])
        self.assertEqual(self.request(route, 'PUT', item, self.owner)[0], 409)
        self.assertEqual(self.request(route, 'DELETE', {'version': item['version']}, self.owner)[0], 409)
        with server.db() as conn:
            saved = json.loads(conn.execute('SELECT data FROM products WHERE id=?', (item['id'],)).fetchone()['data'])
        self.assertEqual(saved['name'], sample['name'])
        self.assertEqual(self.request(route, 'DELETE', {'version': updated['version']}, self.owner)[0], 200)

    def test_access_control_and_team_accounts(self):
        self.assertEqual(self.request('/api/admin/products')[0], 401)
        self.assertEqual(self.request('/api/admin/products', 'POST', {}, headers={'Origin': 'https://untrusted.example'})[0], 403)
        self.assertEqual(self.request('/api/admin/products', 'POST', {}, self.owner, {'X-Catalog-Request': ''})[0], 403)
        self.assertEqual(self.request('/api/setup', 'POST', {'username': 'second', 'password': self.password})[0], 403)
        self.assertEqual(self.request('/api/admin/users', 'POST', {'username': 'too_short', 'password': 'Ab1!x'}, self.owner)[0], 400)
        editor_password = secrets.token_hex(12)
        self.assertEqual(self.request('/api/admin/users', 'POST', {'username': 'editor_test', 'password': editor_password, 'currentPassword': self.password}, self.owner)[0], 201)
        editor = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.assertEqual(self.request('/api/login', 'POST', {'username': 'editor_test', 'password': editor_password}, editor)[0], 200)
        self.assertEqual(self.request('/api/admin/products', client=editor)[0], 200)
        next_password = secrets.token_hex(12)
        self.assertEqual(self.request('/api/admin/security/password', 'POST', {'currentPassword': editor_password, 'password': next_password}, editor)[0], 200)
        editor_password = next_password
        self.assertEqual(self.request('/api/login', 'POST', {'username': 'editor_test', 'password': editor_password}, editor)[0], 200)
        self.assertEqual(self.request('/api/admin/products', client=editor)[0], 200)
        self.assertEqual(self.request('/api/admin/users', client=editor)[0], 403)
        self.assertEqual(self.request('/api/admin/users', 'POST', {'username': 'other', 'password': editor_password}, editor)[0], 403)
        self.assertEqual(self.request('/api/logout', 'POST', {}, editor)[0], 200)
        self.assertEqual(self.request('/api/admin/products', client=editor)[0], 401)
        self.assertEqual(self.request('/api/login', 'POST', {'username': 'editor_test', 'password': 'incorrect'})[0], 401)
        with server.db() as conn:
            owner = conn.execute("SELECT salt,password FROM users WHERE username='admin_test'").fetchone()
            editor_row = conn.execute("SELECT salt,password FROM users WHERE username='editor_test'").fetchone()
        self.assertNotEqual(editor_row['password'], editor_password)
        self.assertNotEqual(owner['salt'], editor_row['salt'])
        self.assertEqual(editor_row['password'], server.password_hash(editor_password, editor_row['salt']))

    def test_z_repeated_login_attempts_are_limited(self):
        # Um login válido limpa o contador anterior, sem mudar dados reais.
        client = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.assertEqual(self.request('/api/login', 'POST', {'username': 'admin_test', 'password': self.password}, client)[0], 200)
        with server.db() as conn:
            conn.execute('DELETE FROM security_limits')
        for _ in range(5):
            self.assertEqual(self.request('/api/login', 'POST', {'username': 'unknown', 'password': 'wrong!'}, client)[0], 401)
        self.assertEqual(self.request('/api/login', 'POST', {'username': 'unknown', 'password': 'wrong!'}, client)[0], 429)

    def test_images_validation_and_private_files(self):
        image = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7l8AAAAASUVORK5CYII=')
        status, result = self.request('/api/admin/uploads', 'POST', image, self.owner)
        self.assertEqual(status, 201)
        self.assertEqual(self.request(result['url'])[1], image)
        self.assertEqual(self.request('/api/admin/uploads', 'POST', b'<svg onload="alert(1)">', self.owner)[0], 400)
        self.assertEqual(self.request('/api/admin/uploads', 'POST', image)[0], 401)
        for path in ['/.data/catalog.sqlite3', '/.data/media/test.png', '/server.py', '/catalogo-inicial.json', '/assets/', '/%2e%2e/server.py']:
            self.assertEqual(self.request(path)[0], 404, path)
        sample = self.request('/api/products')[1]['products'][0]
        self.assertEqual(self.request('/api/admin/products', 'POST', {**sample, 'image': 'javascript:alert(1)'}, self.owner)[0], 400)
        self.assertEqual(self.request('/api/admin/products', 'POST', {**sample, 'name': ''}, self.owner)[0], 400)

    def test_react_routes_and_build_assets(self):
        if not (server.WEB_ROOT / 'index.html').is_file():
            self.skipTest('Execute npm run build para validar o frontend compilado.')
        for route in ['/', '/index.html', '/admin', '/admin.html', '/equipamentos', '/equipamentos.html', '/sistemas?sistema=food', '/sistemas.html?sistema=pdv', '/boraaqui', '/boraaqui.html']:
            status, body = self.request(route)
            self.assertEqual(status, 200, route)
            self.assertIn(b'<div id="root"></div>', body)
        _, body = self.request('/')
        assets = re.findall(r'(?:src|href)="(/assets/[^\"]+)"', body.decode())
        self.assertTrue(any(asset.endswith('.js') for asset in assets))
        for asset in assets:
            self.assertEqual(self.request(asset)[0], 200, asset)
        for private in ['/src/main.jsx', '/legacy/index.html', '/README.md', '/package.json']:
            self.assertEqual(self.request(private)[0], 404, private)

    def test_categories_are_persistent_and_used_by_products(self):
        self.assertEqual(self.request('/api/admin/categories', 'POST', {'name': 'Redes e conexão'})[0], 401)
        self.assertEqual(self.request('/api/admin/categories', 'POST', {'name': 'Redes e conexão'}, self.owner, {'Origin': 'https://evil.example'})[0], 403)
        status, result = self.request('/api/admin/categories', 'POST', {'name': '  Redes   e conexão  '}, self.owner)
        self.assertEqual(status, 201)
        category = result['category']
        self.assertEqual(category['name'], 'Redes e conexão')
        self.assertEqual(self.request('/api/categories')[1]['categories'][category['id']], category['name'])
        self.assertEqual(self.request('/api/admin/categories', 'POST', {'name': 'REDES E CONEXAO'}, self.owner)[0], 409)
        sample = self.request('/api/products')[1]['products'][0]
        status, result = self.request('/api/admin/products', 'POST', {**sample, 'category': category['id']}, self.owner)
        self.assertEqual(status, 201)
        item = result['product']
        public = self.request('/api/products')[1]
        self.assertEqual(public['categories'][category['id']], category['name'])
        self.assertEqual(next(p for p in public['products'] if p['id'] == item['id'])['category'], category['id'])
        server.initialize()
        self.assertEqual(self.request('/api/categories')[1]['categories'][category['id']], category['name'])
        self.assertEqual(self.request('/api/admin/products/' + item['id'], 'DELETE', {'version': item['version']}, self.owner)[0], 200)

    def test_category_validation_and_concurrent_duplicates(self):
        for name in ['', 'x', 'a' * 61, None, {'name': 'test'}, 'ab\x00cd']:
            self.assertEqual(self.request('/api/admin/categories', 'POST', {'name': name}, self.owner)[0], 400)
        sample = self.request('/api/products')[1]['products'][0]
        self.assertEqual(self.request('/api/admin/products', 'POST', {**sample, 'category': 'not-registered'}, self.owner)[0], 400)
        self.assertEqual(self.request('/api/admin/products', 'POST', {**sample, 'category': {'id': 'leitores'}}, self.owner)[0], 400)
        from concurrent.futures import ThreadPoolExecutor
        # Each request sends the same session cookie; no mutations to the client's cookie jar.
        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(lambda name: self.request('/api/admin/categories', 'POST', {'name': name}, self.owner)[0], ['Automação especial', 'AUTOMACAO ESPECIAL']))
        self.assertEqual(sorted(statuses), [201, 409])


if __name__ == '__main__':
    unittest.main()
