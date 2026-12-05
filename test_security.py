"""Adversarial HTTP regression tests. All accounts, tokens and data are temporary."""
import concurrent.futures
import copy
import http.client
import http.cookiejar
import json
import os
import secrets
import sqlite3
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.request import build_opener, HTTPCookieProcessor, Request
from urllib.error import HTTPError
import server
import security
import content


class SecurityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='153-security-')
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

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join()
        server.DATA = cls.previous_data
        cls.temp.cleanup()

    def setUp(self):
        with server.db() as conn:
            for table in ['sessions', 'users', 'security_tokens', 'security_limits', 'security_events', 'registration_requests']:
                conn.execute(f'DELETE FROM {table}')
            conn.execute("DELETE FROM metadata WHERE key='site_content'")
        while not security.mail_queue.empty():
            security.mail_queue.get_nowait()
            security.mail_queue.task_done()
        self.password = secrets.token_hex(16)
        self.add_user('owner', 'owner', 'owner@example.com')
        self.owner = self.client()
        self.assertEqual(self.request('/api/login', {'username': 'owner', 'password': self.password}, self.owner)[0], 200)

    def add_user(self, username, role='editor', email=None, disabled=0, upgrade=0):
        salt = secrets.token_hex(16)
        with server.db() as conn:
            conn.execute('INSERT INTO users(id,username,salt,password,role,email,email_verified,disabled,must_change_password) VALUES (?,?,?,?,?,?,1,?,?)', (username, username, salt, server.password_hash(self.password, salt), role, email, disabled, upgrade))

    def client(self):
        return build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def request(self, route, data=None, client=None, headers=None, method=None):
        body = json.dumps(data).encode() if data is not None else None
        request = Request(self.base + route, data=body, method=method or ('POST' if data is not None else 'GET'), headers={
            'X-Catalog-Request': '1', 'Content-Type': 'application/json', 'Origin': self.base, **(headers or {})})
        try:
            response = (client or build_opener()).open(request)
        except HTTPError as error:
            response = error
        raw = response.read()
        result = json.loads(raw) if response.headers.get('Content-Type', '').startswith('application/json') else raw
        return response.status, result, response.headers

    def token(self, purpose='reset', user='owner', target=None, expires=None):
        with server.db() as conn:
            token = security.issue_token(conn, user, purpose, target)
            if expires is not None:
                conn.execute('UPDATE security_tokens SET expires=? WHERE digest=?', (expires, security.digest(token)))
        return token

    def test_initial_registration_is_closed(self):
        self.assertEqual(self.request('/api/setup', {'username': 'attacker', 'password': self.password})[0], 403)
        with server.db() as conn:
            conn.execute('DELETE FROM users')
        self.assertEqual(self.request('/api/setup', {'username': 'attacker', 'password': self.password})[0], 403)

    def test_content_permissions_and_draft_publication(self):
        with server.db() as conn:
            conn.execute("DELETE FROM metadata WHERE key='site_content'")
        public = self.request('/api/content')[1]['content']
        self.assertEqual(public, content.DEFAULTS)
        self.assertEqual(self.request('/api/admin/content')[0], 401)
        self.add_user('staff')
        staff = self.client()
        self.request('/api/login', {'username': 'staff', 'password': self.password}, staff)
        self.assertEqual(self.request('/api/admin/content', client=staff)[0], 403)
        draft = copy.deepcopy(public)
        draft['landing']['hero']['line1'] = 'Novo texto da empresa'
        draft['faqs'] = [{'id': 'faq-public', 'published': True, 'system': 'all', 'question': 'Como falar com a equipe?', 'answer': 'Use o WhatsApp.'},
                         {'id': 'faq-hidden', 'published': False, 'system': 'food', 'question': 'Pergunta privada', 'answer': 'Texto de rascunho.'}]
        draft['videos'] = [{'id': 'video-1', 'published': True, 'system': 'food', 'title': 'Aprenda o sistema', 'url': 'https://youtu.be/dQw4w9WgXcQ', 'description': ''}]
        payload = {'version': 0, 'action': 'save', 'content': draft}
        self.assertEqual(self.request('/api/admin/content', payload, staff, method='PUT')[0], 403)
        self.assertEqual(self.request('/api/admin/content', payload, self.owner, headers={'X-Catalog-Request': ''}, method='PUT')[0], 403)
        status, saved, _ = self.request('/api/admin/content', payload, self.owner, method='PUT')
        self.assertEqual(status, 200)
        self.assertEqual(saved['version'], 1)
        self.assertEqual(self.request('/api/content')[1]['content'], public)
        server.initialize()
        self.assertEqual(self.request('/api/admin/content', client=self.owner)[1]['draft']['landing']['hero']['line1'], 'Novo texto da empresa')
        self.assertEqual(self.request('/api/admin/content', {**payload, 'action': 'publish'}, self.owner, method='PUT')[0], 409)
        self.assertEqual(self.request('/api/admin/content', {**payload, 'version': 1, 'action': 'publish'}, self.owner, method='PUT')[0], 200)
        published = self.request('/api/content')[1]['content']
        self.assertEqual(published['landing']['hero']['line1'], 'Novo texto da empresa')
        self.assertEqual(len(published['faqs']), 1)
        self.assertEqual(published['videos'][0]['embedUrl'], 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
        self.assertNotIn('Pergunta privada', json.dumps(published))
        with server.db() as conn:
            self.assertTrue(conn.execute("SELECT 1 FROM security_events WHERE action='site_content_publish'").fetchone())

    def test_content_rejects_invalid_video_links_and_shapes(self):
        for url in ['javascript:alert(1)', 'http://youtu.be/dQw4w9WgXcQ', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
                    'https://attacker.example/embed/123', 'https://user:password@vimeo.com/12345678', 'https://vimeo.com:444/12345678']:
            with self.subTest(url=url), self.assertRaises(ValueError):
                content.video_url(url)
        self.assertEqual(content.video_url('https://www.youtube.com/shorts/dQw4w9WgXcQ')[2], 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
        self.assertEqual(content.video_url('https://vimeo.com/12345678')[2], 'https://player.vimeo.com/video/12345678')
        self.assertEqual(content.video_url('https://cdn.example/tutorial.mp4')[1], 'file')
        self.assertEqual(content.video_url('/media/0123456789abcdef0123456789abcdef.mp4')[1], 'file')
        for patch in [{'blocks': {}}, {'faqs': [None]}, {'videos': [True]}]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                content.validate({**copy.deepcopy(content.DEFAULTS), **patch})
        invalid = copy.deepcopy(content.DEFAULTS)
        invalid['landing']['order'] = ['team'] * 8
        with self.assertRaises(ValueError):
            content.validate(invalid)
        invalid = copy.deepcopy(content.DEFAULTS)
        invalid['landing']['about']['visible'] = 'false'
        with self.assertRaises(ValueError):
            content.validate(invalid)

    def test_malformed_origin_is_rejected_without_dropping_connection(self):
        self.assertEqual(self.request('/api/login', {'username': 'owner', 'password': self.password}, headers={'Origin': 'http://['})[0], 403)
        self.assertEqual(self.request('/api/products')[0], 200)

    def test_host_header_rejects_duplicates_and_invalid_authority(self):
        for host in ['user@localhost', 'localhost/path', 'localhost?query', 'localhost#fragment', 'localhost:invalid']:
            with self.subTest(host=host):
                self.assertEqual(self.request('/api/content', headers={'Host': host})[0], 400)
        conn = http.client.HTTPConnection('127.0.0.1', self.httpd.server_port, timeout=5)
        try:
            conn.putrequest('GET', '/api/content', skip_host=True)
            conn.putheader('Host', 'localhost')
            conn.putheader('Host', 'evil.example')
            conn.endheaders()
            response = conn.getresponse()
            self.assertEqual(response.status, 400)
            response.read()
        finally:
            conn.close()

    def test_json_rejects_excessive_nesting_and_nonfinite_numbers(self):
        for body in [b'{"nested":' * 1100 + b'0' + b'}' * 1100,
                     b'{"version": NaN}', b'{"version": Infinity}', b'{"version": -Infinity}']:
            request = Request(self.base + '/api/admin/content', data=body, method='PUT', headers={
                'Content-Type': 'application/json', 'Origin': self.base, 'X-Catalog-Request': '1'})
            try:
                response = self.owner.open(request, timeout=5)
            except HTTPError as error:
                response = error
            with response:
                self.assertEqual(response.status, 400)
                self.assertEqual(json.loads(response.read())['error'], 'Formulário inválido.')
        self.assertEqual(self.request('/api/products')[0], 200)

    def test_content_concurrent_saves_never_overwrite_the_winning_version(self):
        drafts = [copy.deepcopy(content.DEFAULTS) for _ in range(2)]
        for index, draft in enumerate(drafts):
            draft['landing']['hero']['line1'] = 'Edição ' + str(index)
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda draft: self.request('/api/admin/content', {
                'version': 0, 'action': 'save', 'content': draft}, self.owner, method='PUT'), drafts))
        self.assertEqual(sorted(r[0] for r in responses), [200, 409])
        winner = next(r[1] for r in responses if r[0] == 200)
        saved = self.request('/api/admin/content', client=self.owner)[1]
        self.assertEqual(saved, winner)
        self.assertEqual(saved['version'], 1)
        self.assertEqual(self.request('/api/content')[1]['content'], content.DEFAULTS)

    def test_failed_content_transaction_rolls_back_without_a_success_response(self):
        before = self.request('/api/admin/content', client=self.owner)[1]
        draft = copy.deepcopy(content.DEFAULTS)
        draft['landing']['hero']['line1'] = 'Gravação que deve falhar'
        with patch('security.audit', side_effect=sqlite3.OperationalError('Simulated storage failure')):
            self.assertEqual(self.request('/api/admin/content', {'version': 0, 'action': 'publish', 'content': draft}, self.owner, method='PUT')[0], 503)
        self.assertEqual(self.request('/api/admin/content', client=self.owner)[1], before)
        self.assertEqual(self.request('/api/content')[1]['content'], content.DEFAULTS)

    def test_product_version_must_be_an_integer_not_a_boolean_or_float(self):
        product = self.request('/api/admin/products', client=self.owner)[1]['products'][0]
        for version in [True, float(product['version']), str(product['version'])]:
            with self.subTest(version=version):
                self.assertEqual(self.request('/api/admin/products/' + product['id'], {**product, 'version': version}, self.owner, method='PUT')[0], 400)
        after = self.request('/api/admin/products', client=self.owner)[1]['products']
        self.assertIn(product, after)

    def test_new_editor_files_and_credentials_are_not_public(self):
        for path in ['/content.py', '/site-content-defaults.json', '/test_persistence.py', '/.env',
                     '/.data/catalog.sqlite3', '/artifacts/153-entrega.zip', '/scripts/security-browser-fixture.py']:
            with self.subTest(path=path):
                self.assertEqual(self.request(path)[0], 404)

    def test_upload_rejects_ambiguous_body_framing(self):
        # Exercise the actual HTTP parser; urllib cannot send duplicate lengths.
        session = self.request('/api/login', {'username': 'owner', 'password': self.password})[2]['Set-Cookie'].split(';')[0]
        for headers in [[('Content-Length', '12'), ('Content-Length', '12')],
                        [('Content-Length', '12'), ('Transfer-Encoding', 'chunked')]]:
            with self.subTest(headers=headers):
                conn = http.client.HTTPConnection('127.0.0.1', self.httpd.server_port, timeout=5)
                try:
                    conn.putrequest('POST', '/api/admin/uploads')
                    for name, value in [('X-Catalog-Request', '1'), ('Origin', self.base), ('Cookie', session), *headers]:
                        conn.putheader(name, value)
                    conn.endheaders(b'\x89PNG\r\n\x1a\nbody')
                    response = conn.getresponse()
                    self.assertEqual(response.status, 400)
                    response.read()
                finally:
                    conn.close()

    def test_registration_requires_approval_and_cannot_choose_admin_role(self):
        payload = {'username': 'New.Person', 'password': self.password, 'role': 'owner'}
        self.assertEqual(self.request('/api/register', payload)[0], 201)
        self.assertEqual(self.request('/api/login', {'username': 'new.person', 'password': self.password})[0], 401)
        self.assertEqual(self.request('/api/register', {**payload, 'password': 'Abc789!changed'})[0], 409)
        self.assertEqual(self.request('/api/admin/registrations')[0], 401)
        status, body, _ = self.request('/api/admin/registrations', client=self.owner)
        self.assertEqual(status, 200)
        self.assertEqual(set(body['requests'][0]), {'username', 'created'})
        with server.db() as conn:
            pending = conn.execute('SELECT * FROM registration_requests').fetchone()
            self.assertNotEqual(pending['password'], self.password)
        approval = {'username': 'new.person', 'currentPassword': self.password, 'role': 'owner'}
        self.assertEqual(self.request('/api/admin/registrations/approve', approval)[0], 401)
        self.assertEqual(self.request('/api/admin/registrations/approve', {**approval, 'currentPassword': 'wrong'}, self.owner)[0], 403)
        self.assertEqual(self.request('/api/admin/registrations/approve', approval, self.owner)[0], 200)
        client = self.client()
        status, body, _ = self.request('/api/login', {'username': 'new.person', 'password': self.password}, client)
        self.assertEqual(status, 200)
        self.assertEqual(body['user']['role'], 'editor')
        self.assertEqual(body['user']['must_change_password'], 0)
        self.assertEqual(self.request('/api/admin/products', client=client)[0], 200)
        self.assertEqual(self.request('/api/admin/registrations', client=client)[0], 403)
        self.assertEqual(self.request('/api/admin/registrations/approve', approval, client)[0], 403)
        self.assertEqual(self.request('/api/admin/registrations/approve', approval, self.owner)[0], 409)

    def test_registration_rejection_limits_and_validation(self):
        for payload in [{'username': 'bad space', 'password': self.password}, {'username': 'ok.user', 'password': '111111'}]:
            self.assertEqual(self.request('/api/register', payload)[0], 400)
        for index in range(5):
            self.assertEqual(self.request('/api/register', {'username': f'pending{index}', 'password': self.password})[0], 201)
        self.assertEqual(self.request('/api/register', {'username': 'overflow', 'password': self.password})[0], 429)
        data = {'username': 'pending0', 'currentPassword': self.password}
        self.assertEqual(self.request('/api/admin/registrations/reject', data, self.owner)[0], 200)
        self.assertEqual(self.request('/api/login', {'username': 'pending0', 'password': self.password})[0], 401)
        self.assertEqual(len(self.request('/api/admin/registrations', client=self.owner)[1]['requests']), 4)

    def test_admin_can_reset_team_password_and_revoke_sessions(self):
        self.add_user('colleague')
        client = self.client()
        self.request('/api/login', {'username': 'colleague', 'password': self.password}, client)
        self.token(user='colleague')
        data = {'username': 'colleague', 'password': 'New789!temporary', 'currentPassword': self.password}
        self.assertEqual(self.request('/api/admin/users/reset-password', data, client)[0], 403)
        self.assertEqual(self.request('/api/admin/users/reset-password', data, self.owner)[0], 200)
        self.assertEqual(self.request('/api/admin/products', client=client)[0], 401)
        status, body, _ = self.request('/api/login', {'username': 'colleague', 'password': data['password']}, client)
        self.assertEqual(status, 200)
        self.assertEqual(body['user']['must_change_password'], 0)
        self.assertEqual(self.request('/api/admin/products', client=client)[0], 200)
        with server.db() as conn:
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM security_tokens WHERE user_id=?', ('colleague',)).fetchone()[0], 0)
        self.assertEqual(self.request('/api/admin/users/reset-password', {**data, 'username': 'owner'}, self.owner)[0], 400)

    def test_cookie_headers_and_session_token_storage(self):
        status, body, headers = self.request('/api/login', {'username': 'owner', 'password': self.password})
        cookie = headers['Set-Cookie']
        self.assertIn('HttpOnly', cookie)
        self.assertIn('SameSite=Strict', cookie)
        self.assertIn("script-src 'self'", headers['Content-Security-Policy'])
        self.assertIn("frame-ancestors 'none'", headers['Content-Security-Policy'])
        self.assertEqual(headers['Referrer-Policy'], 'no-referrer')
        self.assertEqual(headers['Cache-Control'], 'no-store')
        raw = cookie.split(';')[0].split('=', 1)[1]
        with server.db() as conn:
            self.assertIsNone(conn.execute('SELECT 1 FROM sessions WHERE token=?', (raw,)).fetchone())
            self.assertIsNotNone(conn.execute('SELECT 1 FROM sessions WHERE token=?', (security.digest(raw),)).fetchone())
        with patch.dict(os.environ, {'CATALOG_SECURE_COOKIE': '1'}):
            headers = self.request('/api/login', {'username': 'owner', 'password': self.password})[2]
            self.assertIn('; Secure', headers['Set-Cookie'])
            self.assertIn('max-age=31536000', headers['Strict-Transport-Security'])

    def test_idle_and_absolute_expiration(self):
        with server.db() as conn:
            conn.execute('UPDATE sessions SET last_seen=?', (time.time() - security.SESSION_IDLE - 1,))
        self.assertEqual(self.request('/api/admin/products', client=self.owner)[0], 401)
        self.request('/api/login', {'username': 'owner', 'password': self.password}, self.owner)
        with server.db() as conn:
            conn.execute('UPDATE sessions SET expires=?', (time.time() - 1,))
        self.assertEqual(self.request('/api/admin/products', client=self.owner)[0], 401)

    def test_forged_cookie_csrf_origin_and_host(self):
        self.assertEqual(self.request('/api/admin/products', headers={'Cookie': 'catalog_session=forged'})[0], 401)
        for headers in [{'Origin': 'https://evil.example'}, {'X-Catalog-Request': ''}, {'Sec-Fetch-Site': 'cross-site'}, {'Origin': 'null'}]:
            self.assertEqual(self.request('/api/admin/security/revoke-sessions', {'currentPassword': self.password}, self.owner, headers)[0], 403)
        self.assertEqual(self.request('/api/session', headers={'Host': 'evil.example'})[0], 400)
        with patch.dict(os.environ, {'CATALOG_PRODUCTION': '1', 'CATALOG_PUBLIC_URL': 'https://catalog.example'}):
            self.assertEqual(self.request('/api/login', {'username': 'owner', 'password': self.password})[0], 403)

    def test_recovery_unconfigured_does_not_claim_delivery(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(self.request('/api/forgot-password', {'email': 'owner@example.com'})[0], 503)
            self.assertFalse(self.request('/api/session')[1]['recoveryAvailable'])

    def test_recovery_no_enumeration_and_hashed_token(self):
        with patch.dict(os.environ, {'CATALOG_PUBLIC_URL': 'https://catalog.example', 'CATALOG_SMTP_HOST': 'smtp.example', 'CATALOG_MAIL_FROM': '153 <security@example.com>'}):
            known = self.request('/api/forgot-password', {'email': 'owner@example.com'})
            unknown = self.request('/api/forgot-password', {'email': 'unknown@example.com'})
        self.assertEqual(known[:2], unknown[:2])
        recipient, token, purpose = security.mail_queue.get_nowait()
        security.mail_queue.task_done()
        self.assertEqual((recipient, purpose), ('owner@example.com', 'reset'))
        with server.db() as conn:
            row = conn.execute('SELECT * FROM security_tokens').fetchone()
        self.assertEqual(row['digest'], security.digest(token))
        self.assertNotIn(token, json.dumps(dict(row)))
        self.assertNotIn(token, json.dumps(known[1]))

    def test_reset_expired_invalid_and_single_use(self):
        expired = self.token(expires=time.time() - 1)
        next_password = 'Ax7!q2'  # Exact six-character boundary over HTTP.
        self.assertEqual(self.request('/api/reset-password', {'token': expired, 'password': next_password})[0], 400)
        self.assertEqual(self.request('/api/reset-password', {'token': secrets.token_urlsafe(40), 'password': next_password})[0], 400)
        token = self.token()
        self.assertEqual(self.request('/api/reset-password', {'token': token, 'password': 'short'})[0], 400)
        self.assertEqual(self.request('/api/reset-password', {'token': token, 'password': next_password})[0], 200)
        self.assertEqual(self.request('/api/reset-password', {'token': token, 'password': self.password})[0], 400)
        self.assertEqual(self.request('/api/admin/products', client=self.owner)[0], 401)
        self.assertEqual(self.request('/api/login', {'username': 'owner', 'password': self.password})[0], 401)
        self.assertEqual(self.request('/api/login', {'username': 'owner', 'password': next_password})[0], 200)

    def test_concurrent_reset_consumes_token_only_once(self):
        token = self.token()
        passwords = [secrets.token_hex(16), secrets.token_hex(16)]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(lambda p: self.request('/api/reset-password', {'token': token, 'password': p})[0], passwords))
        self.assertEqual(sorted(statuses), [200, 400])

    def test_verification_requires_password_and_token_and_is_single_use(self):
        with patch.dict(os.environ, {'CATALOG_PUBLIC_URL': 'https://catalog.example', 'CATALOG_SMTP_HOST': 'smtp.example', 'CATALOG_MAIL_FROM': 'security@example.com'}):
            self.assertEqual(self.request('/api/admin/security/email', {'email': 'new@example.com', 'currentPassword': 'wrong'}, self.owner)[0], 403)
            self.assertEqual(self.request('/api/admin/security/email', {'email': 'new@example.com', 'currentPassword': self.password}, self.owner)[0], 200)
        self.assertEqual(self.request('/api/admin/security', client=self.owner)[1]['email'], 'owner@example.com')
        _, token, _ = security.mail_queue.get_nowait()
        security.mail_queue.task_done()
        self.assertEqual(self.request('/api/verify-email', {'token': token})[0], 200)
        self.assertEqual(self.request('/api/verify-email', {'token': token})[0], 400)
        self.assertEqual(self.request('/api/admin/security', client=self.owner)[1]['email'], 'new@example.com')
        self.assertEqual(self.request('/api/admin/security', client=self.owner)[1]['emailVerified'], True)

    def test_reset_does_not_apply_to_unverified_or_disabled_accounts(self):
        with server.db() as conn:
            conn.execute('UPDATE users SET email_verified=0')
        with patch.dict(os.environ, {'CATALOG_PUBLIC_URL': 'https://catalog.example', 'CATALOG_SMTP_HOST': 'smtp.example', 'CATALOG_MAIL_FROM': 'security@example.com'}):
            self.assertEqual(self.request('/api/forgot-password', {'email': 'owner@example.com'})[0], 200)
        self.assertTrue(security.mail_queue.empty())
        token = self.token()
        with server.db() as conn:
            conn.execute('UPDATE users SET disabled=1')
        self.assertEqual(self.request('/api/reset-password', {'token': token, 'password': secrets.token_hex(16)})[0], 400)
        self.assertEqual(self.request('/api/login', {'username': 'owner', 'password': self.password})[0], 401)

    def test_password_change_and_session_revocation_require_reauthentication(self):
        for action in ['password', 'revoke-sessions']:
            self.assertEqual(self.request('/api/admin/security/' + action, {'currentPassword': 'incorrect', 'password': secrets.token_hex(16)}, self.owner)[0], 403)
        self.assertEqual(self.request('/api/admin/security/revoke-sessions', {'currentPassword': self.password}, self.owner)[0], 200)
        self.assertEqual(self.request('/api/admin/products', client=self.owner)[0], 401)

    def test_disabled_staff_loses_existing_sessions_and_cannot_recover(self):
        self.add_user('staff')
        staff = self.client()
        self.request('/api/login', {'username': 'staff', 'password': self.password}, staff)
        self.assertEqual(self.request('/api/admin/products', client=staff)[0], 200)
        token = self.token(user='staff')
        self.assertEqual(self.request('/api/admin/users/disable', {'username': 'staff', 'currentPassword': self.password}, self.owner)[0], 200)
        self.assertEqual(self.request('/api/admin/products', client=staff)[0], 401)
        self.assertEqual(self.request('/api/login', {'username': 'staff', 'password': self.password})[0], 401)
        self.assertEqual(self.request('/api/reset-password', {'token': token, 'password': secrets.token_hex(16)})[0], 400)
        self.assertEqual(self.request('/api/admin/users/disable', {'username': 'owner', 'currentPassword': self.password}, self.owner)[0], 400)

    def test_staff_cannot_manage_accounts_or_read_events(self):
        self.add_user('staff')
        staff = self.client()
        self.request('/api/login', {'username': 'staff', 'password': self.password}, staff)
        self.assertEqual(self.request('/api/admin/security/events', client=staff)[0], 403)
        self.assertEqual(self.request('/api/admin/users/disable', {'username': 'owner', 'currentPassword': self.password}, staff)[0], 403)
        self.assertEqual(self.request('/api/admin/users', {'username': 'attacker', 'password': self.password, 'currentPassword': self.password}, staff)[0], 403)

    def test_short_team_password_and_missing_reauthentication_are_rejected(self):
        for password in ['Ab1!x', '123456', '123456789012345', 'x' * 20]:
            self.assertEqual(self.request('/api/admin/users', {'username': 'new.staff', 'password': password, 'currentPassword': self.password}, self.owner)[0], 400)
        self.assertEqual(self.request('/api/admin/users', {'username': 'new.staff', 'password': secrets.token_hex(16)}, self.owner)[0], 400)
        self.assertEqual(self.request('/api/admin/users', {'username': 'new.staff', 'password': secrets.token_hex(16), 'currentPassword': 'incorrect'}, self.owner)[0], 403)

    def test_create_second_admin_can_use_panel_after_login(self):
        data = {'username': 'second.admin', 'password': 'Ax7!q2', 'role': 'owner', 'currentPassword': 'incorrect'}
        self.assertEqual(self.request('/api/admin/users', data, self.owner)[0], 403)
        self.assertEqual(self.request('/api/admin/users', {**data, 'currentPassword': self.password, 'role': 'superuser'}, self.owner)[0], 400)
        self.assertEqual(self.request('/api/admin/users', {**data, 'currentPassword': self.password}, self.owner)[0], 201)
        client = self.client()
        login = self.request('/api/login', {'username': 'second.admin', 'password': data['password']}, client)
        self.assertEqual(login[1]['user']['role'], 'owner')
        self.assertEqual(login[1]['user']['must_change_password'], 0)
        self.assertEqual(self.request('/api/admin/products', client=client)[0], 200)
        self.assertEqual(self.request('/api/admin/users', client=client)[0], 200)
        next_password = secrets.token_hex(16)
        self.assertEqual(self.request('/api/admin/security/password', {'currentPassword': data['password'], 'password': next_password}, client)[0], 200)
        self.assertEqual(self.request('/api/login', {'username': 'second.admin', 'password': next_password}, client)[0], 200)
        self.assertEqual(self.request('/api/admin/users', client=client)[0], 200)
        self.assertEqual(self.request('/api/admin/security/events', client=client)[0], 200)
        self.assertEqual(self.request('/api/admin/users', {'username': 'third.admin', 'password': 'Bx8!r3', 'role': 'owner', 'currentPassword': next_password}, client)[0], 201)

    def test_role_change_revokes_sessions_and_applies_server_permissions(self):
        self.add_user('staff')
        staff = self.client()
        self.request('/api/login', {'username': 'staff', 'password': self.password}, staff)
        self.assertEqual(self.request('/api/admin/users/role', {'username': 'staff', 'role': 'owner', 'currentPassword': 'incorrect'}, self.owner)[0], 403)
        self.assertEqual(self.request('/api/admin/users/role', {'username': 'staff', 'role': 'owner', 'currentPassword': self.password}, self.owner)[0], 200)
        self.assertEqual(self.request('/api/admin/users', client=staff)[0], 403)
        self.assertEqual(self.request('/api/login', {'username': 'staff', 'password': self.password}, staff)[1]['user']['role'], 'owner')
        self.assertEqual(self.request('/api/admin/users', client=staff)[0], 200)
        self.assertEqual(self.request('/api/admin/users/role', {'username': 'staff', 'role': 'editor', 'currentPassword': self.password}, self.owner)[0], 200)
        self.assertEqual(self.request('/api/login', {'username': 'staff', 'password': self.password}, staff)[1]['user']['role'], 'editor')
        self.assertEqual(self.request('/api/admin/users', client=staff)[0], 403)
        self.assertEqual(self.request('/api/admin/users/role', {'username': 'owner', 'role': 'editor', 'currentPassword': self.password}, staff)[0], 403)

    def test_last_admin_and_self_changes_are_protected(self):
        for action, extra in [('disable', {}), ('role', {'role': 'editor'})]:
            result = self.request('/api/admin/users/' + action, {'username': 'owner', 'currentPassword': self.password, **extra}, self.owner)
            self.assertEqual(result[0], 400)
            self.assertIn('administrador ativo', result[1]['error'])
        self.add_user('another', role='owner')
        self.assertEqual(self.request('/api/admin/users/disable', {'username': 'owner', 'currentPassword': self.password}, self.owner)[0], 400)
        self.assertEqual(self.request('/api/admin/users/disable', {'username': 'another', 'currentPassword': self.password}, self.owner)[0], 200)
        self.assertEqual(self.request('/api/admin/users/enable', {'username': 'another', 'currentPassword': self.password}, self.owner)[0], 200)
        self.assertEqual(self.request('/api/login', {'username': 'another', 'password': self.password})[0], 200)

    def test_concurrent_admin_disabling_preserves_an_active_admin(self):
        self.add_user('another', role='owner')
        another = self.client()
        self.request('/api/login', {'username': 'another', 'password': self.password}, another)
        actions = [('another', self.owner), ('owner', another)]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(lambda args: self.request('/api/admin/users/disable', {'username': args[0], 'currentPassword': self.password}, args[1])[0], actions))
        self.assertEqual(statuses.count(200), 1)
        with server.db() as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM users WHERE role='owner' AND disabled=0").fetchone()[0], 1)

    def test_reset_issuance_is_limited_without_disclosing_the_account(self):
        with patch.dict(os.environ, {'CATALOG_PUBLIC_URL': 'https://catalog.example', 'CATALOG_SMTP_HOST': 'smtp.example', 'CATALOG_MAIL_FROM': 'security@example.com'}):
            for _ in range(8):
                status, body, _ = self.request('/api/forgot-password', {'email': 'owner@example.com'})
                self.assertEqual(status, 200)
                self.assertEqual(body['message'], security.GENERIC_RECOVERY)
        self.assertEqual(security.mail_queue.qsize(), 3)

    def test_mail_uses_fixed_https_origin_and_validated_starttls(self):
        with patch.dict(os.environ, {'CATALOG_PUBLIC_URL': 'https://catalog.example', 'CATALOG_SMTP_HOST': 'smtp.example', 'CATALOG_MAIL_FROM': 'security@example.com', 'CATALOG_SMTP_USER': 'account', 'CATALOG_SMTP_PASSWORD': 'test-only', 'CATALOG_SMTP_TLS': 'starttls', 'CATALOG_SMTP_PORT': '587'}), patch('security.smtplib.SMTP') as smtp:
            security.send_mail('owner@example.com', 'opaque-test-token', 'reset')
            client = smtp.return_value
            client.starttls.assert_called_once()
            context = client.starttls.call_args.kwargs['context']
            self.assertTrue(context.check_hostname)
            message = client.send_message.call_args.args[0]
            self.assertIn('https://catalog.example/admin#reset=opaque-test-token', message.get_content())
            self.assertEqual(message['To'], 'owner@example.com')

    def test_legacy_account_can_use_panel_without_password_change(self):
        self.add_user('legacy', upgrade=1)
        client = self.client()
        result = self.request('/api/login', {'username': 'legacy', 'password': self.password}, client)
        self.assertEqual(result[1]['user']['must_change_password'], 0)
        self.assertEqual(self.request('/api/admin/products', client=client)[0], 200)
        next_password = secrets.token_hex(16)
        self.assertEqual(self.request('/api/admin/security/password', {'currentPassword': self.password, 'password': next_password}, client)[0], 200)
        result = self.request('/api/login', {'username': 'legacy', 'password': next_password}, client)
        self.assertEqual(result[1]['user']['must_change_password'], 0)
        self.assertEqual(self.request('/api/admin/products', client=client)[0], 200)

    def test_category_creation_requires_an_active_account(self):
        self.add_user('category.editor', upgrade=1)
        client = self.client()
        self.request('/api/login', {'username': 'category.editor', 'password': self.password}, client)
        self.assertEqual(self.request('/api/admin/categories', {'name': 'Acessórios'}, client)[0], 201)
        with server.db() as conn:
            conn.execute("UPDATE users SET disabled=1 WHERE username='category.editor'")
        self.assertEqual(self.request('/api/admin/categories', {'name': 'Outra categoria'}, client)[0], 401)

    def test_login_limit_survives_spoofed_forwarded_headers(self):
        for i in range(5):
            self.assertEqual(self.request('/api/login', {'username': 'absent', 'password': 'incorrect'}, headers={'X-Forwarded-For': f'1.1.1.{i}'})[0], 401)
        self.assertEqual(self.request('/api/login', {'username': 'absent', 'password': 'incorrect'}, headers={'X-Forwarded-For': '8.8.8.8'})[0], 429)

    def test_blocked_login_requests_do_not_create_unbounded_account_counters(self):
        with server.db() as conn:
            conn.execute('INSERT OR REPLACE INTO security_limits VALUES (?,?,?)', ('login:ip:127.0.0.1', 20, time.time()))
            before = conn.execute('SELECT COUNT(*) FROM security_limits').fetchone()[0]
        for i in range(8):
            self.assertEqual(self.request('/api/login', {'username': f'other-{i}', 'password': 'incorrect'})[0], 429)
        with server.db() as conn:
            self.assertEqual(before, conn.execute('SELECT COUNT(*) FROM security_limits').fetchone()[0])

    def test_sensitive_actions_and_secrets_not_logged(self):
        token = self.token()
        self.request('/api/reset-password', {'token': token, 'password': secrets.token_hex(16)})
        with server.db() as conn:
            events = [dict(r) for r in conn.execute('SELECT * FROM security_events')]
        text = json.dumps(events)
        self.assertIn('login_success', text)
        self.assertIn('password_reset', text)
        self.assertNotIn(token, text)
        self.assertNotIn(self.password, text)

    def test_migration_preserves_existing_accounts_and_products(self):
        with server.db() as conn:
            before = conn.execute('SELECT COUNT(*) FROM products').fetchone()[0]
            account = dict(conn.execute('SELECT * FROM users').fetchone())
        server.initialize()
        with server.db() as conn:
            self.assertEqual(before, conn.execute('SELECT COUNT(*) FROM products').fetchone()[0])
            self.assertEqual(account, dict(conn.execute('SELECT * FROM users').fetchone()))


if __name__ == '__main__':
    unittest.main()
