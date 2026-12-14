// Server-Proxy für Finnhub: Der API-Key bleibt in Netlify (Variable FINNHUB_KEY)
// und landet nie mehr im Browser. Antworten werden 60 s im Netlify-CDN gecacht,
// damit nicht jeder Besucher eigene API-Aufrufe auslöst.
import { env, json } from '../lib/security.mjs';

const SYMBOL = /^[A-Z0-9.^=:-]{1,20}$/;
const RESOLUTIONS = new Set(['1', '5', '15', '30', '60', 'D', 'W', 'M']);

export default async (req) => {
  const key = env('FINNHUB_KEY');
  if (!key) return json({ error: 'market data not configured' }, 503);

  const url = new URL(req.url);
  const fn = url.searchParams.get('fn');
  const symbol = (url.searchParams.get('symbol') || '').toUpperCase();
  if (!SYMBOL.test(symbol)) return json({ error: 'invalid symbol' }, 400);

  let upstream;
  if (fn === 'quote') {
    upstream = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}`;
  } else if (fn === 'candle') {
    const res = url.searchParams.get('res') || 'D';
    const from = parseInt(url.searchParams.get('from'), 10);
    const to = parseInt(url.searchParams.get('to'), 10);
    if (!RESOLUTIONS.has(res) || !Number.isFinite(from) || !Number.isFinite(to) || from >= to) {
      return json({ error: 'invalid parameters' }, 400);
    }
    upstream = `https://finnhub.io/api/v1/stock/candle?symbol=${encodeURIComponent(symbol)}&resolution=${res}&from=${from}&to=${to}`;
  } else {
    return json({ error: 'unknown fn' }, 400);
  }

  try {
    const r = await fetch(upstream, { headers: { 'X-Finnhub-Token': key } });
    const body = await r.text();
    return new Response(body, {
      status: r.ok ? 200 : 502,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=30',
        'Netlify-CDN-Cache-Control': r.ok ? 'public, s-maxage=60, stale-while-revalidate=120' : 'no-store',
        'Netlify-Vary': 'query'
      }
    });
  } catch (e) {
    return json({ error: 'upstream error' }, 502);
  }
};

export const config = {
  path: '/api/market',
  method: ['GET'],
  rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
