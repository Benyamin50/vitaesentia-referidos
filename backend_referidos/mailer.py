import os
import smtplib
import ssl
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr, formatdate, make_msgid, parseaddr
from html import escape
from urllib.parse import urlsplit


SMTP_HOST = 'cp7182.webempresa.eu'
SMTP_PORT = 465
SMTP_USER = 'vitaesentiaref@vitaesentia.com'
SMTP_TIMEOUT = 10


def enviar_correo_bienvenida(email_destino, nombre_referido, url_videos):
    """Envía el enlace personal por SMTP SSL; propaga los errores al llamador."""
    password = os.environ.get('SMTP_PASSWORD')
    if not password:
        raise RuntimeError('Falta configurar SMTP_PASSWORD')

    destino = email_destino.strip()
    if (
        '\r' in destino or '\n' in destino
        or parseaddr(destino)[1] != destino
        or destino.count('@') != 1
        or not all(destino.split('@'))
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

    mensaje = MIMEMultipart('alternative')
    mensaje['Subject'] = 'Tu acceso a los videos de Vitaesentia'
    mensaje['From'] = formataddr(('Vitaesentia', SMTP_USER))
    mensaje['To'] = destino
    mensaje['Date'] = formatdate(usegmt=True)
    mensaje['Message-ID'] = make_msgid(domain='vitaesentia.com')
    mensaje.attach(MIMEText(texto, 'plain', 'utf-8'))
    mensaje.attach(MIMEText(html, 'html', 'utf-8'))

    with smtplib.SMTP_SSL(
        host=SMTP_HOST,
        port=SMTP_PORT,
        context=ssl.create_default_context(),
        timeout=SMTP_TIMEOUT,
    ) as smtp:
        smtp.login(SMTP_USER, password)
        rechazados = smtp.send_message(mensaje, from_addr=SMTP_USER, to_addrs=[destino])
        if rechazados:
            raise smtplib.SMTPRecipientsRefused(rechazados)
