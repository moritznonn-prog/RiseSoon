// Gemeinsame Sicherheits-Helfer für alle RiseSoon-Functions.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SENDER = { name: 'RiseSoon', email: 'newsletter@risesoon.de' };
export const LIST_ID = 2;

const PROD_ORIGIN = 'https://risesoon.de';

// Erlaubte Hosts für Links in E-Mails (Produktion + Netlify-Vorschauen dieses Projekts).
const ALLOWED_HOST = /^(risesoon\.de|www\.risesoon\.de|risesoon\.netlify\.app|[a-z0-9-]+--risesoon\.netlify\.app)$/;

export function env(name) {
  return (globalThis.Netlify?.env?.get(name)) ?? process.env[name];
}

// Basis-URL für Links: nur bekannte Hosts, sonst immer die Produktions-Domain.
export function siteOrigin(req) {
  try {
    const host = new URL(req.url).host.toLowerCase();
    if (ALLOWED_HOST.test(host)) return `https://${host}`;
  } catch (e) {}
  return PROD_ORIGIN;
}

// Schlüssel für signierte Links. Wird aus NL_SECRET abgeleitet, damit kein neuer
// Schlüssel nötig ist. Fehlt NL_SECRET oder ist es zu kurz, wird nichts signiert.
function signingKey(purpose) {
  const base = env('SIGNING_SECRET') || env('NL_SECRET');
  if (!base || base.length < 24) throw new Error('signing secret missing or too short');
  return createHmac('sha256', base).update(`risesoon:${purpose}:v1`).digest();
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

export function sign(purpose, data) {
  return b64url(createHmac('sha256', signingKey(purpose)).update(data).digest());
}

export function verify(purpose, data, signature) {
  if (typeof signature !== 'string' || !signature) return false;
  const expected = Buffer.from(sign(purpose, data));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// Konstante Laufzeit beim Vergleich von Geheimnissen.
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = createHmac('sha256', 'cmp').update(a).digest();
  const hb = createHmac('sha256', 'cmp').update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

export function isValidEmail(email) {
  return typeof email === 'string'
    && email.length <= 254
    && /^[^\s@<>()"',;:\\]+@[^\s@<>()"',;:\\]+\.[a-z]{2,}$/i.test(email);
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

// Name säubern: Steuerzeichen und spitze Klammern raus, max. 50 Zeichen.
export function cleanName(name) {
  return String(name || '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50);
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

export async function brevo(path, { method = 'GET', body } = {}) {
  const key = env('BREVO_KEY');
  if (!key) throw new Error('BREVO_KEY missing');
  const res = await fetch(`https://api.brevo.com/v3${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', accept: 'application/json', 'api-key': key },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) {
    // Keine E-Mail-Adressen oder Antworttexte ins Log schreiben (DSGVO).
    console.error(`Brevo ${method} ${path.split('?')[0].replace(/\/contacts\/[^/]+$/, '/contacts/:id')} -> ${res.status}`);
  }
  return res;
}

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });

// Einfache, eigenständige HTML-Seite für Bestätigung/Abmeldung.
export function page(title, bodyHtml, status = 200) {
  const html = `<!DOCTYPE html><html lang="de"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(title)} – RiseSoon</title>
<style>body{margin:0;background:#050505;color:#ddd;font-family:'Segoe UI',Arial,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}
.box{max-width:440px;background:#111;border:1px solid #222;border-radius:16px;padding:32px;text-align:center}
h1{font-size:1.3rem;color:#fff;margin:0 0 12px}p{color:#999;line-height:1.6;font-size:.95rem}
a,button{display:inline-block;margin-top:18px;background:#00ff88;color:#000;border:0;border-radius:8px;padding:12px 28px;font-weight:700;text-decoration:none;font-size:.95rem;cursor:pointer}</style>
</head><body><div class="box"><h1>${escapeHtml(title)}</h1>${bodyHtml}</div></body></html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"
    }
  });
}

// Signierter Abmeldelink für eine E-Mail-Adresse.
export function unsubscribeUrl(origin, email) {
  const e = normalizeEmail(email);
  return `${origin}/api/unsubscribe?e=${encodeURIComponent(e)}&s=${sign('unsub', e)}`;
}
