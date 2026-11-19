import os
import sys
import unittest
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from unittest.mock import patch

from requests import ConnectionError, HTTPError, Timeout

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
        self.enterContext(patch.dict(os.environ, {
            'RESEND_API_KEY': 're_test_api_key',
            'RESEND_FROM': 'Vitaesentia <verificado@example.invalid>',
        }))
        self.post = self.enterContext(patch.object(mailer.requests, 'post'))
        self.response = self.post.return_value
        self.response.status_code = 200
        self.response.json.return_value = {'id': 'correo-aceptado-resend'}
        self.url = 'https://www.vitaesentia.com/vitaesentiaref/videos-referidos?token=test-token&origen=correo'

    def payload(self):
        return self.post.call_args.kwargs['json']

    def test_sends_json_to_resend_over_https_with_bearer_key_in_header_only(self):
        mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        self.post.assert_called_once()
        self.assertEqual(self.post.call_args.args, ('https://api.resend.com/emails',))
        kwargs = self.post.call_args.kwargs
        self.assertEqual(kwargs['headers'], {
            'Authorization': 'Bearer re_test_api_key',
            'accept': 'application/json',
            'content-type': 'application/json',
        })
        self.assertEqual(kwargs['timeout'], 10)
        self.assertFalse(kwargs['allow_redirects'])
        self.assertNotIn('verify', kwargs)
        self.assertEqual(self.payload()['from'], 'Vitaesentia <verificado@example.invalid>')
        self.assertEqual(self.payload()['to'], ['ana@example.invalid'])
        self.assertNotIn('re_test_api_key', str(self.payload()))
        self.response.raise_for_status.assert_called_once()

    def test_preserves_html_design_and_plain_text_personal_link(self):
        mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        payload = self.payload()
        self.assertEqual(payload['subject'], 'Tu acceso a los videos de Vitaesentia')
        html, plain = payload['html'], payload['text']
        self.assertIn('Hola, Ana', html)
        self.assertIn('Hola, Ana', plain)
        self.assertIn(self.url, plain)
        self.assertIn('Ver mis videos', html)
        self.assertIn('#0056B3', html)
        self.assertIn(escape(self.url, quote=True), html)
        self.assertEqual(Enlaces(html).urls, [self.url, self.url])

    def test_name_is_escaped_in_html_without_modifying_plain_text(self):
        name = '<script>alert("x")</script> & Ana'
        mailer.enviar_correo_bienvenida('ana@example.invalid', name, self.url)
        self.assertIn(escape(name), self.payload()['html'])
        self.assertNotIn('<script>', self.payload()['html'])
        self.assertIn(name, self.payload()['text'])

    def test_missing_api_key_never_sends_http_request(self):
        os.environ.pop('RESEND_API_KEY', None)
        with self.assertRaisesRegex(RuntimeError, 'RESEND_API_KEY'):
            mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        self.post.assert_not_called()

    def test_missing_or_blank_sender_uses_default(self):
        for sender in (None, '', '   '):
            with self.subTest(sender=sender):
                if sender is None:
                    os.environ.pop('RESEND_FROM', None)
                else:
                    os.environ['RESEND_FROM'] = sender
                mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
                self.assertEqual(
                    self.payload()['from'], 'Vitaesentia <onboarding@resend.dev>'
                )

    def test_invalid_recipients_and_header_injection_never_send_http_request(self):
        for address in ['', 'sin-arroba', '@dominio.invalid', 'ana@', 'ana@example.invalid\r\nBcc: otro@example.invalid']:
            with self.subTest(address=address), self.assertRaises(ValueError):
                mailer.enviar_correo_bienvenida(address, 'Ana', self.url)
        self.post.assert_not_called()

    def test_invalid_sender_never_sends_http_request(self):
        for sender in ['no-es-un-correo', 'Vitaesentia <invalido>', 'Vitaesentia <ana@example.invalid>\r\nBcc: otro@example.invalid']:
            os.environ['RESEND_FROM'] = sender
            with self.subTest(sender=sender), self.assertRaises(ValueError):
                mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        self.post.assert_not_called()

    def test_sender_accepts_address_only_or_configured_display_name(self):
        for configured, expected in [
            ('verificado@example.invalid', 'Vitaesentia <verificado@example.invalid>'),
            ('Equipo Vitaesentia <verificado@example.invalid>', 'Equipo Vitaesentia <verificado@example.invalid>'),
        ]:
            os.environ['RESEND_FROM'] = configured
            mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
            self.assertEqual(self.payload()['from'], expected)

    def test_invalid_urls_never_send_http_request(self):
        for url in ['javascript:alert(1)', '/videos-referidos', 'https:///sin-dominio']:
            with self.subTest(url=url), self.assertRaises(ValueError):
                mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', url)
        self.post.assert_not_called()

    def test_http_errors_propagate_without_retrying_or_reading_json(self):
        for status in [400, 401, 403, 429, 500]:
            self.post.reset_mock()
            self.response.raise_for_status.side_effect = HTTPError(f'HTTP {status}')
            with self.subTest(status=status), self.assertRaises(HTTPError):
                mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
            self.post.assert_called_once()
            self.response.json.assert_not_called()

    def test_network_errors_propagate_without_retrying(self):
        for error in [Timeout('Tiempo agotado'), ConnectionError('Sin conexión')]:
            self.post.reset_mock()
            self.post.side_effect = error
            with self.subTest(error=type(error).__name__), self.assertRaises(type(error)):
                mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
            self.post.assert_called_once()

    def test_redirects_are_not_treated_as_success(self):
        for status in [301, 302, 307]:
            self.response.status_code = status
            with self.subTest(status=status), self.assertRaises(ValueError):
                mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        self.response.json.assert_not_called()

    def test_invalid_or_unconfirmed_responses_are_rejected(self):
        for body in [None, [], {}, {'id': ''}, {'id': 123}, {'error': 'No aceptado'}]:
            self.response.json.return_value = body
            with self.subTest(body=body), self.assertRaises(ValueError):
                mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
        self.response.json.side_effect = ValueError('JSON inválido')
        with self.assertRaises(ValueError):
            mailer.enviar_correo_bienvenida('ana@example.invalid', 'Ana', self.url)
