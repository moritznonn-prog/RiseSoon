// Schritt 2 des Double-Opt-In: signierten Link prüfen, Kontakt in Brevo eintragen,
// Willkommensmail senden und zurück auf die Seite leiten.
import {
  SENDER, LIST_ID, siteOrigin, verify, isValidEmail, cleanName, escapeHtml,
  brevo, page, unsubscribeUrl
} from '../lib/security.mjs';

export default async (req) => {
  const url = new URL(req.url);
  const p = url.searchParams.get('p') || '';
  const s = url.searchParams.get('s') || '';
  const origin = siteOrigin(req);

  const invalid = () => page(
    'Link ungültig oder abgelaufen',
    `<p>Dieser Bestätigungslink ist ungültig oder älter als 48 Stunden. Melde dich einfach noch einmal an.</p><a href="${origin}/">Zur Startseite</a>`,
    400
  );

  let data;
  try {
    if (!verify('confirm', p, s)) return invalid();
    data = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  } catch {
    return invalid();
  }
  if (!data || !isValidEmail(data.e) || typeof data.x !== 'number' || Date.now() > data.x) return invalid();

  const email = data.e;
  const name = cleanName(data.n);

  try {
    const res = await brevo('/contacts', {
      method: 'POST',
      body: {
        email,
        attributes: { FIRSTNAME: name },
        listIds: [LIST_ID],
        updateEnabled: true,
        emailBlacklisted: false
      }
    });
    if (!res.ok && res.status !== 204) {
      return page('Das hat nicht geklappt', `<p>Bitte versuche es in ein paar Minuten noch einmal.</p><a href="${origin}/">Zur Startseite</a>`, 502);
    }

    const firstName = escapeHtml(name.split(' ')[0] || '');
    const unsub = unsubscribeUrl(origin, email);
    await brevo('/smtp/email', {
      method: 'POST',
      body: {
        sender: SENDER,
        to: [{ email, name }],
        subject: 'Willkommen bei RiseSoon 🚀',
        headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        htmlContent: `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#050505;font-family:'Segoe UI',Arial,sans-serif;color:#fff;">
<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#050505"><tr><td align="center" style="padding:32px 16px;">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#111;border:1px solid #222;border-radius:16px;">
<tr><td style="padding:28px 32px;">
  <span style="font-size:1.3rem;font-weight:800;color:#fff;">Rise<span style="color:#00ff88;">Soon</span></span>
  <h2 style="margin:20px 0 12px;color:#fff;font-size:1.2rem;">Willkommen${firstName ? ', ' + firstName : ''}!</h2>
  <p style="color:#999;font-size:0.92rem;line-height:1.7;">Deine Anmeldung ist bestätigt. Du bekommst ab jetzt unseren kostenlosen Markt-Newsletter.</p>
  <p style="text-align:center;margin:24px 0;"><a href="${origin}/" style="display:inline-block;background:#00ff88;color:#000;text-decoration:none;padding:13px 36px;border-radius:8px;font-weight:800;">Dashboard öffnen &rarr;</a></p>
  <p style="color:#555;font-size:0.72rem;line-height:1.6;">Keine Anlageberatung. Alle Angaben ohne Gewähr. <a href="${unsub}" style="color:#777;">Newsletter abbestellen</a></p>
</td></tr></table></td></tr></table></body></html>`
      }
    });
  } catch (e) {
    console.error('confirm failed:', e.message);
    return page('Das hat nicht geklappt', `<p>Bitte versuche es in ein paar Minuten noch einmal.</p><a href="${origin}/">Zur Startseite</a>`, 500);
  }

  return Response.redirect(`${origin}/?confirmed=1`, 302);
};

export const config = {
  path: '/api/confirm',
  method: ['GET'],
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
