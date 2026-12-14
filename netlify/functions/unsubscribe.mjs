// Abmeldung nur mit signiertem Link aus der E-Mail.
// GET zeigt eine Bestätigungsseite (damit Link-Scanner von Mailprogrammen niemanden abmelden),
// POST meldet ab (auch für "One-Click"-Abmeldung in Gmail/Outlook).
import { verify, isValidEmail, normalizeEmail, escapeHtml, brevo, page, siteOrigin } from '../lib/security.mjs';

export default async (req) => {
  const url = new URL(req.url);
  const origin = siteOrigin(req);
  const email = normalizeEmail(url.searchParams.get('e'));
  const s = url.searchParams.get('s') || '';

  let ok = false;
  try { ok = isValidEmail(email) && verify('unsub', email, s); } catch { ok = false; }
  if (!ok) {
    return page('Link ungültig', `<p>Dieser Abmeldelink ist ungültig. Nutze bitte den Link aus einer unserer E-Mails oder schreib uns.</p><a href="${origin}/">Zur Startseite</a>`, 400);
  }

  if (req.method === 'GET') {
    const action = `/api/unsubscribe?e=${encodeURIComponent(email)}&s=${encodeURIComponent(s)}`;
    return page('Newsletter abbestellen?', `<p>Möchtest du den RiseSoon-Newsletter für <strong>${escapeHtml(email)}</strong> abbestellen?</p>
<form method="POST" action="${escapeHtml(action)}"><button type="submit">Ja, abbestellen</button></form>`);
  }

  if (req.method !== 'POST') return page('Nicht erlaubt', '<p>Diese Aktion ist nicht erlaubt.</p>', 405);

  try {
    const res = await brevo(`/contacts/${encodeURIComponent(email)}`, {
      method: 'PUT',
      body: { emailBlacklisted: true }
    });
    // 404 = Kontakt existiert nicht (mehr) -> für den Nutzer trotzdem "abgemeldet".
    if (!res.ok && res.status !== 404) {
      return page('Das hat nicht geklappt', '<p>Bitte versuche es in ein paar Minuten noch einmal.</p>', 502);
    }
  } catch (e) {
    console.error('unsubscribe failed:', e.message);
    return page('Das hat nicht geklappt', '<p>Bitte versuche es in ein paar Minuten noch einmal.</p>', 500);
  }

  return page('Du bist abgemeldet', `<p>Du bekommst keine Newsletter mehr von uns.</p><a href="${origin}/">Zur Startseite</a>`);
};

export const config = {
  path: '/api/unsubscribe',
  method: ['GET', 'POST'],
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
