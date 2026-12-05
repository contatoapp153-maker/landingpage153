"""Check email setup without reading the database or saving credentials.

No email is sent unless the operator explicitly supplies --send-test ADDRESS.
"""
import argparse
from email.message import EmailMessage
from email.utils import parseaddr
import os
from urllib.parse import urlsplit

import security


def configuration_issues():
    issues = []
    for key in ['CATALOG_PUBLIC_URL', 'CATALOG_SMTP_HOST', 'CATALOG_MAIL_FROM']:
        if not os.environ.get(key):
            issues.append('Configure ' + key + '.')
    try:
        origin = security.public_url()
        if os.environ.get('CATALOG_PUBLIC_URL'):
            if not origin or urlsplit(origin).port == 0:
                issues.append('CATALOG_PUBLIC_URL deve ser a origem HTTPS real do site, sem caminho.')
    except ValueError:
        issues.append('Confira o endereço HTTPS em CATALOG_PUBLIC_URL.')
    host = os.environ.get('CATALOG_SMTP_HOST', '')
    if host and (len(host) > 253 or any(c.isspace() for c in host) or any(c in host for c in '/@?#')):
        issues.append('CATALOG_SMTP_HOST deve conter somente o nome do servidor SMTP.')
    mode = os.environ.get('CATALOG_SMTP_TLS', 'starttls')
    if mode not in {'ssl', 'starttls'}:
        issues.append('CATALOG_SMTP_TLS deve ser starttls ou ssl.')
    try:
        port = int(os.environ.get('CATALOG_SMTP_PORT', '465' if mode == 'ssl' else '587'))
        if not 1 <= port <= 65535:
            raise ValueError
    except ValueError:
        issues.append('CATALOG_SMTP_PORT deve ser uma porta válida, como 587 ou 465.')
    sender = os.environ.get('CATALOG_MAIL_FROM', '')
    if sender:
        try:
            if '\r' in sender or '\n' in sender:
                raise ValueError
            security.email_address(parseaddr(sender)[1])
        except ValueError:
            issues.append('CATALOG_MAIL_FROM deve conter um endereço de e-mail válido.')
    if bool(os.environ.get('CATALOG_SMTP_USER')) != bool(os.environ.get('CATALOG_SMTP_PASSWORD')):
        issues.append('Configure CATALOG_SMTP_USER e CATALOG_SMTP_PASSWORD juntos.')
    return issues


def main(argv=None):
    parser = argparse.ArgumentParser(description='Verifica o envio de e-mail do site 153. Não salva nem mostra credenciais.')
    parser.add_argument('--send-test', metavar='DESTINATARIO', help='Envia uma mensagem de teste ao endereço informado explicitamente.')
    args = parser.parse_args(argv)
    issues = configuration_issues()
    if issues:
        print('E-mail ainda não configurado:')
        for issue in issues:
            print('- ' + issue)
        print('O responsável pela conta deve definir as variáveis no ambiente do servidor. Consulte README.md e .env.example.')
        return 2
    if not args.send_test:
        print('Configuração preenchida e válida. Nenhuma conexão SMTP foi feita e nenhum e-mail foi enviado.')
        print('Para testar a entrega, execute: python check_email.py --send-test ENDERECO_AUTORIZADO')
        return 0
    try:
        recipient = security.email_address(args.send_test)
    except ValueError:
        print('Informe um endereço válido em --send-test.')
        return 2
    message = EmailMessage()
    message['From'] = os.environ['CATALOG_MAIL_FROM']
    message['To'] = recipient
    message['Subject'] = '153 · Teste de configuração de e-mail'
    message.set_content('Este teste foi solicitado pelo responsável pela instalação do site 153.\n\n'
                        'Se esta mensagem chegou, o envio para este endereço funcionou.\n'
                        'Ela não contém senha, código de acesso ou link de recuperação.\n\n'
                        'Depois, confirme seu e-mail em Segurança da conta e teste Esqueci minha senha no site publicado.')
    try:
        security.deliver_message(message)
    except Exception:
        # SMTP replies can contain addresses, credentials or provider diagnostics.
        print('Falha no envio. Confira a credencial da aplicação, o remetente autorizado, a porta e o acesso SMTP na hospedagem.')
        print('Nenhum detalhe de credencial foi exibido. Consulte o painel do provedor para investigar.')
        return 1
    print('O servidor SMTP aceitou a mensagem. Confirme a chegada na caixa de entrada ou no spam do destinatário.')
    print('A aceitação pelo SMTP não confirma, sozinha, a entrega na caixa de entrada.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
