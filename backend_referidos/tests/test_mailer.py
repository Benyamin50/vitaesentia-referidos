import os
import smtplib
import ssl
import sys
import unittest
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import mailer


class Enlaces(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.urls = []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.urls.append(dict(attrs).get('href'))


class MailerTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {'SMTP_PASSWORD': 'test-smtp-password'}))
        self.ssl_client = self.enterContext(patch.object(mailer.smtplib, 'SMTP_SSL'))
        self.smtp = self.ssl_client.return_value.__enter__.return_value
        self.smtp.send_message.return_value = {}
        self.url = 'https://www.vitaesentia.com/vitaesentiaref/videos-referidos?token=test-token&origen=correo'

    def mensaje(self):
        return self.smtp.send_message.call_args.args[0]

    def cuerpo(self, tipo):
        return next(
            parte.get_payload(decode=True).decode('utf-8')
            for parte in self.mensaje().walk()
            if parte.get_content_type() == tipo
        )

    def test_uses_authenticated_smtp_ssl_with_certificate_validation(self):
        mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        self.ssl_client.assert_called_once()
        kwargs = self.ssl_client.call_args.kwargs
        self.assertEqual(kwargs['host'], 'cp7182.webempresa.eu')
        self.assertEqual(kwargs['port'], 465)
        self.assertEqual(kwargs['timeout'], 10)
        self.assertIsInstance(kwargs['context'], ssl.SSLContext)
        self.assertEqual(kwargs['context'].verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(kwargs['context'].check_hostname)
        self.smtp.login.assert_called_once_with('vitaesentiaref@vitaesentia.com', 'test-smtp-password')
        self.assertEqual(self.smtp.send_message.call_args.kwargs, {
            'from_addr': 'vitaesentiaref@vitaesentia.com',
            'to_addrs': ['ana@example.invalid'],
        })
        self.ssl_client.return_value.__exit__.assert_called_once()

    def test_html_and_plain_text_contain_same_personal_link(self):
        mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        message = self.mensaje()
        self.assertEqual(message.get_content_type(), 'multipart/alternative')
        self.assertEqual(message['To'], 'ana@example.invalid')
        self.assertEqual(message['From'], 'Vitaesentia <vitaesentiaref@vitaesentia.com>')
        self.assertIn('Vitaesentia', message['Subject'])
        self.assertTrue(message['Date'])
        self.assertTrue(message['Message-ID'])
        html = self.cuerpo('text/html')
        plain = self.cuerpo('text/plain')
        self.assertIn('Hola, Ana', html)
        self.assertIn('Hola, Ana', plain)
        self.assertIn(self.url, plain)
        self.assertIn('Ver mis videos', html)
        self.assertIn('#0056B3', html)
        self.assertIn(escape(self.url, quote=True), html)
        self.assertEqual(Enlaces(html).urls, [self.url, self.url])
        self.assertNotIn('test-smtp-password', message.as_string())

    def test_name_is_escaped_in_html_without_modifying_plain_text(self):
        name = '<script>alert("x")</script> & Ana'
        mailer.enviar_correo_bienvenida('ana@example.invalid', name, self.url)
        self.assertIn(escape(name), self.cuerpo('text/html'))
        self.assertNotIn('<script>', self.cuerpo('text/html'))
        self.assertIn(name, self.cuerpo('text/plain'))

    def test_missing_password_never_opens_smtp_connection(self):
        os.environ.pop('SMTP_PASSWORD', None)
        with self.assertRaisesRegex(RuntimeError, 'SMTP_PASSWORD'):
            mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        self.ssl_client.assert_not_called()

    def test_header_injection_and_invalid_addresses_never_open_smtp(self):
        for address in ['', 'sin-arroba', '@dominio.invalid', 'ana@', 'ana@example.invalid\r\nBcc: otro@example.invalid']:
            with self.subTest(address=address), self.assertRaises(ValueError):
                mailer.enviar_correo_bienvenida(address, 'Ana', self.url)
        self.ssl_client.assert_not_called()

    def test_invalid_urls_are_rejected_before_smtp(self):
        for url in ['javascript:alert(1)', '/videos-referidos', 'https:///sin-dominio']:
            with self.subTest(url=url), self.assertRaises(ValueError):
                mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', url)
        self.ssl_client.assert_not_called()

    def test_smtp_failures_propagate_without_retrying(self):
        self.smtp.login.side_effect = smtplib.SMTPAuthenticationError(535, b'Clave incorrecta')
        with self.assertRaises(smtplib.SMTPAuthenticationError):
            mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        self.smtp.login.assert_called_once()
        self.smtp.send_message.assert_not_called()

    def test_sending_failure_is_not_reported_as_success(self):
        self.smtp.send_message.side_effect = smtplib.SMTPServerDisconnected('Desconectado')
        with self.assertRaises(smtplib.SMTPServerDisconnected):
            mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        self.smtp.send_message.assert_called_once()

    def test_refused_recipient_is_reported_as_failure(self):
        self.smtp.send_message.return_value = {'ana@example.invalid': (550, b'Rechazado')}
        with self.assertRaises(smtplib.SMTPRecipientsRefused):
            mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
