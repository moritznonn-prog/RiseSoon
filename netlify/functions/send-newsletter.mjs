// Newsletter an alle bestätigten Abonnenten senden.
// Nur mit gültigem NL_SECRET im Header "x-nl-secret". Fehlt NL_SECRET in Netlify
// oder ist es zu kurz, wird grundsätzlich NICHTS gesendet.
// Im HTML-Template wird {{params.UNSUB}} pro Empfänger durch den signierten Abmeldelink ersetzt.
import { SENDER, LIST_ID, env, safeEqual, siteOrigin, unsubscribeUrl, brevo, json } from '../lib/security.mjs';

const PAGE_SIZE = 500;   // Brevo: max. 500 Kontakte pro Abruf
const BATCH_SIZE = 500;  // Empfänger pro Versand-Aufruf (messageVersions)

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const secret = env('NL_SECRET');
  if (!secret || secret.length < 24) return json({ error: 'newsletter disabled' }, 503);
  if (!safeEqual(req.headers.get('x-nl-secret') || '', secret)) return json({ error: 'unauthorized' }, 401);

  let body;
  try { body = await req.json(); } catch { return json({ error: 'invalid body' }, 400); }
  const subject = String(body?.subject || '').slice(0, 200);
  const htmlTemplate = String(body?.htmlTemplate || '');
  if (!subject || !htmlTemplate) return json({ error: 'subject and htmlTemplate required' }, 400);
  if (!htmlTemplate.includes('{{params.UNSUB}}')) return json({ error: 'template needs {{params.UNSUB}} unsubscribe link' }, 400);

  // Alle Kontakte der Liste seitenweise holen, abgemeldete herausfiltern.
  const contacts = [];
  for (let offset = 0; offset < 50000; offset += PAGE_SIZE) {
    const res = await brevo(`/contacts/lists/${LIST_ID}/contacts?limit=${PAGE_SIZE}&offset=${offset}`);
    if (!res.ok) return json({ error: 'failed to fetch contacts' }, 502);
    const data = await res.json();
    const page = data.contacts || [];
    contacts.push(...page.filter((c) => !c.emailBlacklisted));
    if (page.length < PAGE_SIZE) break;
  }
  if (!contacts.length) return json({ sent: 0, total: 0 });

  const origin = siteOrigin(req);
  let sent = 0;
  for (let i = 0; i < contacts.length; i += BATCH_SIZE) {
    const batch = contacts.slice(i, i + BATCH_SIZE);
    const res = await brevo('/smtp/email', {
      method: 'POST',
      body: {
        sender: SENDER,
        subject,
        htmlContent: htmlTemplate,
        messageVersions: batch.map((c) => ({
          to: [{ email: c.email, name: c.attributes?.FIRSTNAME || '' }],
          params: { UNSUB: unsubscribeUrl(origin, c.email) }
        }))
      }
    });
    if (res.ok) sent += batch.length;
  }

  return json({ sent, total: contacts.length });
};

export const config = {
  path: '/api/send-newsletter',
  method: ['POST'],
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
