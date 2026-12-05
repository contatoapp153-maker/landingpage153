"""Temporary backend for the browser smoke test; never uses the company's database."""
import json
import sys
import tempfile
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
import security

config = json.loads(sys.stdin.readline())
with tempfile.TemporaryDirectory(prefix='153-browser-fixture-') as directory:
    server.DATA = Path(directory)
    server.initialize()
    salt = __import__('secrets').token_hex(16)
    with server.db() as conn:
        conn.execute('INSERT INTO users(id,username,salt,password,role,email,email_verified,must_change_password) VALUES (?,?,?,?,?,?,1,1)', ('browser-owner', 'browser.owner', salt, server.password_hash(config['password'], salt), 'owner', 'owner@example.com'))
    class QuietHandler(server.Handler):
        def log_message(self, *args):
            pass
    httpd = server.ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    print(json.dumps({'url': f'http://127.0.0.1:{httpd.server_port}'}), flush=True)
    try:
        for line in sys.stdin:
            command = json.loads(line)
            if command['action'] == 'stop':
                break
            with server.db() as conn:
                token = security.issue_token(conn, 'browser-owner', command['action'], 'new@example.com' if command['action'] == 'verify_email' else None)
            print(json.dumps({'token': token}), flush=True)
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join()
