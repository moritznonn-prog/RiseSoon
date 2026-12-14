// Schritt 1 des Double-Opt-In: Bestätigungsmail mit signiertem Link verschicken.
// Die Adresse kommt erst nach dem Klick auf den Link (Function "confirm") auf die Liste.
import {
  SENDER, siteOrigin, sign, isValidEmail, normalizeEmail, cleanName, brevo, json
} from '../lib/security.mjs';

const LINK_VALID_HOURS = 48;

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  let body;
  try { body = await req.json(); } catch { return json({ error: 'invalid body' }, 400); }

  const email = normalizeEmail(body?.email);
  const name = cleanName(body?.name);
  if (!isValidEmail(email)) return json({ error: 'invalid email' }, 400);

  try {
    const payload = Buffer.from(JSON.stringify({
      e: email,
      n: name,
      x: Date.now() + LINK_VALID_HOURS * 3600 * 1000
    })).toString('base64url');
    const link = `${siteOrigin(req)}/api/confirm?p=${payload}&s=${sign('confirm', payload)}`;

    // Der Name kommt bewusst NICHT in diese Mail: So kann niemand über das
    // Formular eigene Inhalte an fremde Adressen verschicken.
    await brevo('/smtp/email', {
      method: 'POST',
      body: {
        sender: SENDER,
        to: [{ email }],
        subject: 'Bitte bestätige deine Anmeldung bei RiseSoon',
        htmlContent: `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#050505;font-family:'Segoe UI',Arial,sans-serif;color:#fff;">
<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#050505"><tr><td align="center" style="padding:32px 16px;">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#111;border:1px solid #222;border-radius:16px;">
<tr><td style="padding:28px 32px;">
  <span style="font-size:1.3rem;font-weight:800;color:#fff;">Rise<span style="color:#00ff88;">Soon</span></span>
  <h2 style="margin:20px 0 12px;color:#fff;font-size:1.2rem;">Bitte bestätige deine E-Mail-Adresse</h2>
  <p style="color:#999;font-size:0.92rem;line-height:1.7;">Jemand (hoffentlich du) hat diese Adresse bei RiseSoon für die Registrierung und den kostenlosen Newsletter angegeben. Klicke auf den Button, um das zu bestätigen. Der Link ist ${LINK_VALID_HOURS} Stunden gültig.</p>
  <p style="text-align:center;margin:28px 0;"><a href="${link}" style="display:inline-block;background:#00ff88;color:#000;text-decoration:none;padding:13px 36px;border-radius:8px;font-weight:800;">Anmeldung bestätigen</a></p>
  <p style="color:#666;font-size:0.8rem;line-height:1.6;">Warst du das nicht? Dann ignoriere diese E-Mail einfach. Ohne Bestätigung wirst du nicht eingetragen und bekommst keine weiteren E-Mails.</p>
</td></tr></table></td></tr></table></body></html>`
      }
    });
  } catch (e) {
    console.error('subscribe failed:', e.message);
    return json({ error: 'internal error' }, 500);
  }

  // Immer dieselbe Antwort, damit niemand abfragen kann, ob eine Adresse schon eingetragen ist.
  return json({ ok: true });
};

export const config = {
  path: '/api/subscribe',
  method: ['POST'],
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
