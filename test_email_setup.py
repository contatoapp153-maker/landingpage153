"""Email handoff checks. SMTP is mocked; no real email is sent."""
from contextlib import redirect_stdout
from io import StringIO
import os
import smtplib
import unittest
from unittest.mock import patch

import check_email


class EmailSetupTests(unittest.TestCase):
    config = {'CATALOG_PUBLIC_URL': 'https://catalog.example', 'CATALOG_SMTP_HOST': 'smtp.example',
              'CATALOG_MAIL_FROM': '153 <site@example.com>', 'CATALOG_SMTP_PORT': '587',
              'CATALOG_SMTP_TLS': 'starttls', 'CATALOG_SMTP_USER': 'application-user',
              'CATALOG_SMTP_PASSWORD': 'private-test-credential'}

    def run_check(self, args, environment=None):
        output = StringIO()
        with patch.dict(os.environ, self.config if environment is None else environment, clear=True), redirect_stdout(output):
            result = check_email.main(args)
        self.assertNotIn('private-test-credential', output.getvalue())
        return result, output.getvalue()

    def test_missing_configuration_does_not_send(self):
        with patch('security.deliver_message') as deliver:
            result, output = self.run_check([], {})
            self.assertEqual(result, 2)
            self.assertIn('CATALOG_SMTP_HOST', output)
            deliver.assert_not_called()

    def test_valid_configuration_does_not_connect_without_explicit_send(self):
        with patch('security.deliver_message') as deliver:
            self.assertEqual(self.run_check([])[0], 0)
            deliver.assert_not_called()

    def test_invalid_configuration_and_recipient_do_not_send(self):
        for patch_config in [{'CATALOG_PUBLIC_URL': 'http://catalog.example'}, {'CATALOG_PUBLIC_URL': 'https://['},
                             {'CATALOG_SMTP_TLS': 'plain'}, {'CATALOG_SMTP_PORT': 'invalid'},
                             {'CATALOG_SMTP_PASSWORD': ''}, {'CATALOG_MAIL_FROM': 'not-an-email'}]:
            with self.subTest(config=patch_config), patch('security.deliver_message') as deliver:
                self.assertEqual(self.run_check(['--send-test', 'owner@example.com'], {**self.config, **patch_config})[0], 2)
                deliver.assert_not_called()
        with patch('security.deliver_message') as deliver:
            self.assertEqual(self.run_check(['--send-test', 'invalid'])[0], 2)
            deliver.assert_not_called()

    def test_explicit_send_uses_the_real_transport_with_tls(self):
        with patch('security.smtplib.SMTP') as smtp:
            result, output = self.run_check(['--send-test', 'owner@example.com'])
            self.assertEqual(result, 0)
            client = smtp.return_value
            client.starttls.assert_called_once()
            self.assertTrue(client.starttls.call_args.kwargs['context'].check_hostname)
            client.login.assert_called_once_with('application-user', 'private-test-credential')
            message = client.send_message.call_args.args[0]
            self.assertEqual(message['To'], 'owner@example.com')
            self.assertNotIn('#reset=', message.get_content())
            self.assertNotIn('private-test-credential', message.as_string())
            self.assertIn('Confirme a chegada', output)

    def test_provider_failure_is_reported_without_exposing_its_details(self):
        with patch('security.deliver_message', side_effect=smtplib.SMTPAuthenticationError(535, b'private-test-credential')):
            result, output = self.run_check(['--send-test', 'owner@example.com'])
            self.assertEqual(result, 1)
            self.assertIn('Falha no envio', output)


if __name__ == '__main__':
    unittest.main()
