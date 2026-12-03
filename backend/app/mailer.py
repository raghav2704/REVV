"""Transactional email (password resets now; notifications later).

REVV_EMAIL_PROVIDER:
  outbox   (development default) writes each email to backend/.outbox/ as a file.
  resend   https://resend.com, key in RESEND_API_KEY.
  postmark https://postmarkapp.com, server token in POSTMARK_SERVER_TOKEN.
REVV_EMAIL_FROM is the sender, e.g. "REVV <no-reply@your-domain>".

Production refuses to start with the outbox provider, so reset links can never
end up in a file or log on a server. Email bodies and addresses are never logged.
"""

import json
import logging
import os
import time
import urllib.request
from pathlib import Path

from app.security import PRODUCTION

log = logging.getLogger("revv.mailer")
PROVIDER = os.getenv("REVV_EMAIL_PROVIDER", "outbox").strip().lower()
SENDER = os.getenv("REVV_EMAIL_FROM", "REVV <no-reply@revv.local>")
OUTBOX = Path(__file__).resolve().parents[1] / ".outbox"

if PROVIDER not in {"outbox", "resend", "postmark"}:
    raise RuntimeError("REVV_EMAIL_PROVIDER must be outbox, resend or postmark")
if PRODUCTION and PROVIDER == "outbox":
    raise RuntimeError("Production requires a real email provider (REVV_EMAIL_PROVIDER=resend or postmark)")


class EmailError(Exception):
    pass


def _post(url: str, headers: dict, payload: dict):
    request = urllib.request.Request(url, data=json.dumps(payload).encode(), method="POST")
    for key, value in {"Content-Type": "application/json", "Accept": "application/json", **headers}.items():
        request.add_header(key, value)
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            if response.status >= 300:
                raise EmailError(f"provider returned {response.status}")
    except OSError as error:
        raise EmailError(type(error).__name__) from None


def send(to: str, subject: str, text: str, html: str) -> None:
    if PROVIDER == "outbox":
        OUTBOX.mkdir(mode=0o700, exist_ok=True)
        path = OUTBOX / f"{int(time.time() * 1000)}.txt"
        path.write_text(f"To: {to}\nSubject: {subject}\n\n{text}\n")
        path.chmod(0o600)
    elif PROVIDER == "resend":
        _post(
            "https://api.resend.com/emails",
            {"Authorization": f"Bearer {os.environ['RESEND_API_KEY']}"},
            {"from": SENDER, "to": [to], "subject": subject, "text": text, "html": html},
        )
    else:
        _post(
            "https://api.postmarkapp.com/email",
            {"X-Postmark-Server-Token": os.environ["POSTMARK_SERVER_TOKEN"]},
            {"From": SENDER, "To": to, "Subject": subject, "TextBody": text, "HtmlBody": html, "MessageStream": "outbound"},
        )
    log.info("event=email_sent provider=%s subject=%s", PROVIDER, subject)
