"""Real process restarts with a temporary SQLite database and temporary accounts."""
import base64
import copy
import http.cookiejar
import json
import os
from pathlib import Path
import queue
import secrets
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPCookieProcessor, Request

import content
import server

FIXTURE = '''
import json, sys
from pathlib import Path
import server
config = json.loads(sys.stdin.readline())
server.DATA = Path(config['directory'])
server.initialize()
class QuietHandler(server.Handler):
    def log_message(self, *args): pass
with server.LocalHTTPServer(('127.0.0.1', 0), QuietHandler) as httpd:
    print(json.dumps({'port': httpd.server_port}), flush=True)
    httpd.serve_forever()
'''


class PersistenceTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='153-persistence-')
        self.directory = Path(self.temporary.name)
        self.password = secrets.token_hex(18)
        self.process = None
        previous = server.DATA
        try:
            server.DATA = self.directory
            server.initialize()
            salt = secrets.token_hex(16)
            with server.db() as conn:
                conn.execute('INSERT INTO users(id,username,salt,password,role) VALUES (?,?,?,?,?)',
                             ('persistence-owner', 'persistence.owner', salt, server.password_hash(self.password, salt), 'owner'))
        finally:
            server.DATA = previous
        self.start()

    def tearDown(self):
        self.stop()
        self.temporary.cleanup()

    def start(self):
        environment = {**os.environ, 'CATALOG_PRODUCTION': '0', 'CATALOG_SECURE_COOKIE': '0',
                       'CATALOG_SMTP_HOST': '', 'CATALOG_PUBLIC_URL': ''}
        self.process = subprocess.Popen([sys.executable, '-u', '-c', FIXTURE], cwd=server.ROOT,
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                        text=True, encoding='utf-8', env=environment,
                                        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        self.process.stdin.write(json.dumps({'directory': str(self.directory)}) + '\n')
        self.process.stdin.flush()
        lines = queue.Queue()
        threading.Thread(target=lambda: lines.put(self.process.stdout.readline()), daemon=True).start()
        line = lines.get(timeout=15)
        self.assertTrue(line, 'O servidor de teste não iniciou.')
        self.base = 'http://127.0.0.1:' + str(json.loads(line)['port'])
        self.owner = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.assertEqual(self.request('/api/login', {'username': 'persistence.owner', 'password': self.password}, self.owner)[0], 200)

    def stop(self):
        if self.process:
            self.process.terminate()
            self.process.wait(timeout=10)
            self.process.stdin.close()
            self.process.stdout.close()
            self.process.stderr.close()
            self.process = None

    def restart(self):
        self.stop()
        # Check the actual file after the old process has exited, before reopening.
        with sqlite3.connect(self.directory / 'catalog.sqlite3') as conn:
            self.assertEqual(conn.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
        self.start()

    def request(self, route, data=None, client=None, method=None):
        body = data if isinstance(data, bytes) else json.dumps(data).encode('utf-8') if data is not None else None
        headers = {'X-Catalog-Request': '1', 'Origin': self.base,
                   'Content-Type': 'image/png' if isinstance(data, bytes) else 'application/json'}
        request = Request(self.base + route, data=body, headers=headers, method=method or ('POST' if data is not None else 'GET'))
        try:
            response = (client or build_opener()).open(request, timeout=15)
        except HTTPError as error:
            response = error
        with response:
            raw = response.read()
            result = json.loads(raw) if response.headers.get('Content-Type', '').startswith('application/json') else raw
            return response.status, result

    def test_catalog_accounts_media_and_editorial_content_survive_process_restarts(self):
        status, result = self.request('/api/admin/categories', {'name': 'Categoria persistente'}, self.owner)
        self.assertEqual(status, 201)
        category = result['category']['id']
        photo = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7l8AAAAASUVORK5CYII=')
        status, result = self.request('/api/admin/uploads', photo, self.owner)
        self.assertEqual(status, 201)
        image = result['url']
        draft_product = {'name': 'Equipamento persistente', 'description': 'Texto gravado no SQLite.', 'category': category,
                         'image': image, 'imageAlt': 'Foto de teste', 'availability': 'consultar', 'published': False,
                         'specs': [{'label': 'Modelo', 'value': 'Persistente'}]}
        status, result = self.request('/api/admin/products', draft_product, self.owner)
        self.assertEqual(status, 201)
        product = result['product']
        self.assertEqual(self.request('/api/admin/users', {'username': 'persistence.staff', 'password': self.password,
                                                        'currentPassword': self.password}, self.owner)[0], 201)
        self.assertEqual(self.request('/api/register', {'username': 'persistence.pending', 'password': self.password})[0], 201)
        draft = copy.deepcopy(content.DEFAULTS)
        draft['landing']['hero']['line1'] = 'Título persistente'
        draft['landing']['team']['visible'] = False
        draft['landing']['order'].reverse()
        draft['videos'] = [{'id': 'video-persistente', 'title': 'Tutorial persistente', 'description': 'Vídeo salvo.',
                            'url': 'https://vimeo.com/12345678', 'system': 'food', 'published': True}]
        draft['faqs'] = [{'id': 'faq-persistente', 'question': 'A resposta continua salva?', 'answer': 'Sim, após reiniciar.', 'system': 'all', 'published': True},
                         {'id': 'faq-privada', 'question': 'Rascunho privado', 'answer': 'Não publicar.', 'system': 'all', 'published': False}]
        draft['blocks'] = [{'id': 'bloco-persistente', 'title': 'Seção persistente', 'description': 'Imagem e texto salvos.',
                           'image': image, 'imageAlt': 'Imagem persistente', 'published': True}]
        self.assertEqual(self.request('/api/admin/content', {'version': 0, 'action': 'save', 'content': draft}, self.owner, 'PUT')[0], 200)

        self.restart()
        saved = self.request('/api/admin/content', client=self.owner)[1]
        self.assertEqual(saved['version'], 1)
        self.assertEqual(saved['draft']['landing'], draft['landing'])
        self.assertEqual(saved['draft']['faqs'], draft['faqs'])
        self.assertEqual(saved['draft']['blocks'], draft['blocks'])
        self.assertEqual(saved['draft']['videos'][0]['title'], 'Tutorial persistente')
        self.assertEqual(self.request('/api/content')[1]['content'], content.DEFAULTS)
        self.assertIn(category, self.request('/api/categories')[1]['categories'])
        self.assertEqual(self.request(image)[1], photo)
        self.assertIn(product, self.request('/api/admin/products', client=self.owner)[1]['products'])
        self.assertNotIn(product['id'], [p['id'] for p in self.request('/api/products')[1]['products']])
        self.assertEqual(self.request('/api/admin/registrations', client=self.owner)[1]['requests'][0]['username'], 'persistence.pending')
        self.assertEqual(self.request('/api/admin/content', {'version': 1, 'action': 'publish', 'content': draft}, self.owner, 'PUT')[0], 200)
        status, result = self.request('/api/admin/products/' + product['id'], {**product, 'published': True, 'name': 'Nome atualizado'}, self.owner, 'PUT')
        self.assertEqual(status, 200)
        product = result['product']

        self.restart()
        public = self.request('/api/content')[1]['content']
        self.assertEqual(public['landing'], draft['landing'])
        self.assertEqual(public['blocks'], draft['blocks'])
        self.assertEqual(len(public['faqs']), 1)
        self.assertEqual(public['videos'][0]['embedUrl'], 'https://player.vimeo.com/video/12345678')
        self.assertIn(product, self.request('/api/products')[1]['products'])
        self.assertEqual(self.request(image)[1], photo)
        staff = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.assertEqual(self.request('/api/login', {'username': 'persistence.staff', 'password': self.password}, staff)[0], 200)
        self.assertEqual(self.request('/api/admin/content', client=staff)[0], 403)
        self.assertEqual(self.request('/api/admin/products/' + product['id'], {'version': product['version']}, self.owner, 'DELETE')[0], 200)
        self.assertEqual(self.request('/api/admin/users/disable', {'username': 'persistence.staff', 'currentPassword': self.password}, self.owner)[0], 200)
        for key in ['videos', 'faqs', 'blocks']:
            draft[key] = []
        self.assertEqual(self.request('/api/admin/content', {'version': 2, 'action': 'publish', 'content': draft}, self.owner, 'PUT')[0], 200)

        self.restart()
        self.assertNotIn(product['id'], [p['id'] for p in self.request('/api/products')[1]['products']])
        public = self.request('/api/content')[1]['content']
        for key in ['videos', 'faqs', 'blocks']:
            self.assertEqual(public[key], [])
        self.assertEqual(self.request('/api/login', {'username': 'persistence.staff', 'password': self.password})[0], 401)
        events = self.request('/api/admin/security/events', client=self.owner)[1]['events']
        self.assertTrue(any(e['action'] == 'site_content_publish' for e in events))
        self.assertNotIn(self.password, json.dumps(events))


if __name__ == '__main__':
    unittest.main()
