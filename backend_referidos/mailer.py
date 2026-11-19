import os
from email.utils import formataddr, parseaddr
from html import escape
from urllib.parse import urlsplit

import requests


RESEND_API_URL = 'https://api.resend.com/emails'
RESEND_TIMEOUT = 10


def enviar_correo_bienvenida(email_destino, nombre_referido, url_videos):
    """Envía el enlace personal por HTTPS con Resend; propaga los errores al llamador."""
    api_key = os.environ.get('RESEND_API_KEY', '').strip()
    remitente = os.environ.get('RESEND_FROM', '').strip()
    if not api_key:
        raise RuntimeError('Falta configurar RESEND_API_KEY')
    if not remitente:
        raise RuntimeError('Falta configurar RESEND_FROM con el remitente verificado')

    destino = email_destino.strip()
    if '\r' in remitente or '\n' in remitente:
        raise ValueError('Remitente inválido')
    nombre_remitente, email_remitente = parseaddr(remitente)
    for direccion in (destino, email_remitente):
        if (
            '\r' in direccion or '\n' in direccion
            or parseaddr(direccion)[1] != direccion
            or direccion.count('@') != 1
            or not all(direccion.split('@'))
        ):
            raise ValueError('Dirección de correo inválida')
    url = urlsplit(url_videos)
    if url.scheme not in ('https', 'http') or not url.netloc:
        raise ValueError('La URL de los videos debe ser absoluta')

    nombre = nombre_referido.strip()
    nombre_html = escape(nombre)
    enlace_html = escape(url_videos, quote=True)
    texto = (
        f'Hola, {nombre}:\n\n'
        'Gracias por registrarte en Vitaesentia.\n'
        'Este es tu enlace personal para ver los videos:\n\n'
        f'{url_videos}\n\n'
        'Guarda este correo para volver a tus videos cuando quieras.\n'
        'Este enlace es personal; evita compartirlo.\n\n'
        'El equipo de Vitaesentia'
    )
    html = f"""<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#F8FAFC;font-family:Arial,Helvetica,sans-serif;color:#152B46;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">Tu enlace personal a los videos de Vitaesentia está aquí.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F8FAFC;">
    <tr><td align="center" style="padding:36px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:20px;">
        <tr><td style="padding:32px 32px 20px;border-top:4px solid #0056B3;border-radius:20px 20px 0 0;">
          <p style="margin:0;color:#0056B3;font-size:18px;font-weight:bold;letter-spacing:2px;">VITAESENTIA</p>
        </td></tr>
        <tr><td style="padding:8px 32px 32px;">
          <p style="margin:0 0 16px;font-size:16px;line-height:1.7;">Hola, {nombre_html}:</p>
          <h1 style="margin:0 0 18px;font-size:27px;font-weight:bold;line-height:1.3;color:#152B46;">Tus videos, siempre a mano.</h1>
          <p style="margin:0 0 26px;font-size:15px;line-height:1.8;color:#52657B;">Gracias por registrarte en Vitaesentia. Ya puedes descubrir nuestros videos desde tu enlace personal.</p>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
            <tr><td align="center" bgcolor="#0056B3" style="border-radius:12px;">
              <a href="{enlace_html}" style="display:inline-block;padding:17px 32px;border:1px solid #0056B3;border-radius:12px;background-color:#0056B3;color:#FFFFFF;font-size:17px;font-weight:bold;line-height:1.4;text-decoration:none;">Ver mis videos</a>
            </td></tr>
          </table>
          <p style="margin:24px 0 0;font-size:14px;line-height:1.8;color:#52657B;">Guarda este correo para volver a tus videos cuando quieras.</p>
          <p style="margin:26px 0 8px;font-size:12px;line-height:1.7;color:#64748B;">Si el botón no funciona, abre este enlace o cópialo en tu navegador:</p>
          <p style="margin:0;font-size:12px;line-height:1.8;overflow-wrap:anywhere;word-break:break-all;"><a href="{enlace_html}" style="color:#0056B3;text-decoration:underline;">{enlace_html}</a></p>
        </td></tr>
        <tr><td style="padding:20px 32px;background-color:#F1F6FC;border-radius:0 0 20px 20px;">
          <p style="margin:0;font-size:12px;line-height:1.7;color:#64748B;">Este enlace es personal; evita compartirlo.<br>El equipo de Vitaesentia</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"""

    response = requests.post(
        RESEND_API_URL,
        headers={
            'Authorization': f'Bearer {api_key}',
            'accept': 'application/json',
            'content-type': 'application/json',
        },
        json={
            'from': formataddr((nombre_remitente or 'Vitaesentia', email_remitente)),
            'to': [destino],
            'subject': 'Tu acceso a los videos de Vitaesentia',
            'html': html,
            'text': texto,
        },
        timeout=RESEND_TIMEOUT,
        allow_redirects=False,
    )
    response.raise_for_status()
    if not 200 <= response.status_code < 300:
        raise ValueError('Resend no confirmó la aceptación del correo')
    resultado = response.json()
    if (
        not isinstance(resultado, dict)
        or not isinstance(resultado.get('id'), str)
        or not resultado['id'].strip()
    ):
        raise ValueError('Resend no devolvió un identificador de mensaje')
