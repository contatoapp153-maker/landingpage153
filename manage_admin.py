"""Recovery restricted to people with terminal/database access; never exposed by HTTP."""
import argparse
import getpass
import secrets
import uuid
import re
import server
import security


def main():
    parser = argparse.ArgumentParser(description='Gerenciamento local de acesso 153. Não recebe senhas por argumentos.')
    parser.add_argument('action', choices=['create-owner', 'reset-password'])
    parser.add_argument('--data-dir', type=server.Path, default=server.DATA)
    args = parser.parse_args()
    server.DATA = args.data_dir.resolve()
    server.initialize()
    username = input('Usuário: ').strip().lower()
    if not re.fullmatch(r'[a-z0-9._-]{3,60}', username):
        parser.error('Usuário inválido: use de 3 a 60 letras, números, ponto, hífen ou sublinhado.')
    try:
        password = security.new_password(getpass.getpass('Nova senha (mínimo de 6 caracteres): '))
        if password != getpass.getpass('Confirme a nova senha: '):
            parser.error('As senhas não conferem.')
        with server.db() as conn:
            conn.execute('BEGIN IMMEDIATE')
            salt = secrets.token_hex(16)
            hashed = server.password_hash(password, salt)
            if args.action == 'create-owner':
                if conn.execute('SELECT 1 FROM users LIMIT 1').fetchone():
                    parser.error('A instalação já possui acessos. Use reset-password se necessário.')
                conn.execute('INSERT INTO users(id,username,salt,password,role,must_change_password) VALUES (?,?,?,?,?,0)', (str(uuid.uuid4()), username, salt, hashed, 'owner'))
            else:
                row = conn.execute('SELECT id FROM users WHERE username=?', (username,)).fetchone()
                if not row:
                    parser.error('Usuário não encontrado.')
                conn.execute('UPDATE users SET salt=?,password=?,must_change_password=0 WHERE id=?', (salt, hashed, row['id']))
                conn.execute('DELETE FROM sessions WHERE user_id=?', (row['id'],))
                conn.execute('DELETE FROM security_tokens WHERE user_id=?', (row['id'],))
                conn.execute('DELETE FROM security_limits WHERE key IN (?,?)', ('login:user:' + security.digest(username), 'reauth:' + row['id']))
            security.audit(conn, username, 'local_' + args.action, 'terminal')
        print('Acesso atualizado. Nenhuma senha foi exibida ou salva em arquivo de configuração.')
    except ValueError as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
