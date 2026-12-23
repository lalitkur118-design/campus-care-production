import { logger } from './logger.js';
import { metrics } from './metrics.js';

/**
 * Optional alert hook. Set ALERT_WEBHOOK_URL (a Slack / Discord / Teams style incoming webhook that accepts {"text": "..."}) and
 * serious conditions are pushed there. The same alert key is sent at most once per ALERT_COOLDOWN_MINUTES (default 30) per process,
 * a failing webhook never affects the request that raised the alert, and the text must never contain secrets, OTPs or personal data.
 */
const lastSent = new Map();
export async function sendAlert(key, text, { now = Date.now() } = {}) {
  metrics.inc('campus_care_alerts_total', { key });
  logger.error('alert', { key, text });
  const url = process.env.ALERT_WEBHOOK_URL; if (!url) return false;
  const every = Number(process.env.ALERT_COOLDOWN_MINUTES || 30) * 60000;
  if (now - (lastSent.get(key) || 0) < every) return false;
  lastSent.set(key, now);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `[Campus Care] ${text}` }), signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch (error) { logger.warn('alert webhook failed', { message: String(error.message || error).slice(0, 120) }); return false; }
}
export const __resetAlertsForTests = () => lastSent.clear();
