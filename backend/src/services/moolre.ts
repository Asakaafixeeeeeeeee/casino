import { networkForPhone } from './teller.js';
import { assertSafePaymentNetwork } from './paymentNetworkSafety.js';

export function payoutConfig(forStatusOnly = false) {
  const user = process.env.MOOLRE_USER?.trim(), key = process.env.MOOLRE_KEY?.trim();
  const accountnumber = process.env.MOOLRE_ACCOUNT?.trim();
  return (forStatusOnly || process.env.MOOLRE_PAYOUTS_ENABLED === 'true') && user && key && accountnumber
    ? { user, key, accountnumber } : null;
}

type Config = NonNullable<ReturnType<typeof payoutConfig>>;
type Reply = { status: number | string; code: string; data: string | {
  txstatus?: number | string; externalref?: string; transactionid?: string;
  amount?: string; receiver?: string; payee?: string; currency?: string; accountnumber?: string;
} };

async function request(config: Config, action: string, fields: Record<string, unknown>, ref?: string) {
  const host = process.env.NODE_TEST_CONTEXT ? 'moolre.test' : 'api.moolre.com';
  const url = `https://${host}/open/transact/${action}`;
  assertSafePaymentNetwork(url);
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', 'X-API-USER': config.user, 'X-API-KEY': config.key,
      ...(ref ? { 'Idempotency-Key': ref } : {}) },
    body: JSON.stringify({ type: 1, accountnumber: config.accountnumber, ...fields })
  });
  if (!response.ok) throw Error('Moolre unavailable');
  return await response.json() as Reply;
}

function destination(receiver: string) {
  const network = networkForPhone(receiver);
  if (!network) throw Error('Unsupported phone');
  return { receiver, currency: 'GHS', channel: network === 'VDF' ? 'TELECEL' : network === 'MTN' ? 'MTN' : 'AT' };
}

export async function matchesReceiver(config: Config, phone: string, name: string) {
  if (!name?.trim()) return false;
  const who = await request(config, 'validate', destination(phone));
  const normalize = (s: string) => s.trim().replace(/\s+/g,' ').toUpperCase();
  return String(who.status) === "1" && typeof who.data === 'string' && normalize(who.data) === normalize(name);
}

// Only the request which committed the hold may initiate. Recovery always checks status.
export async function payout(config: Config, ref: string, phone: string, initiate: boolean, amountMajor = 10) {
  const reply = initiate
    ? await request(config, 'transfer', { ...destination(phone), amount: amountMajor.toFixed(2), externalref: ref }, ref)
    : await request(config, 'status', { idtype: 1, id: ref });
  const d = reply.data;
  if (!d || typeof d !== 'object' || (d.externalref && d.externalref !== ref) ||
      (!initiate && d.externalref !== ref) || (d.accountnumber && String(d.accountnumber) !== config.accountnumber)) return null;
  if (reply.code === 'SS09' && String(d.txstatus) === '2') return 'declined';
  if ((d.currency && d.currency !== 'GHS') || (d.amount != null && Math.abs(Number(d.amount) - amountMajor) > 0.001) ||
      [d.receiver,d.payee].some(n => n && String(n).replace(/\D/g,'').slice(-9) !== phone.slice(-9))) return null;
  if (String(d.txstatus) === '2') return 'declined';
  if (String(reply.status) === "1" && String(d.txstatus) === '1' && d.transactionid) return 'paid';
  return null;
}
