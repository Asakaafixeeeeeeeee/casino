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
  if (!response.ok) throw new MoolreError(response.status);
  return await response.json() as Reply;
}

function destination(receiver: string) {
  const network = networkForPhone(receiver);
  if (!network) throw Error('Unsupported phone');
  return { receiver, currency: 'GHS', channel: network === 'VDF' ? 'TELECEL' : network === 'MTN' ? 'MTN' : 'AT' };
}

class MoolreError extends Error {
  constructor(readonly status: number) { super("Moolre unavailable"); }
}

export async function verifyReceiver(config: Config, phone: string, name: string|null) {
  if (!name?.trim()) return {error:"missing_name",message:"Your account has no registered full name. Contact support to verify your identity."};
  if (!networkForPhone(phone)) return {error:"invalid_number",message:"Check your registered Mobile Money number with support."};
  const target=destination(phone);
  let who: Reply;
  try {
    who=await request(config,"validate",target);
  } catch (error) {
    if(error instanceof MoolreError && error.status===400)
      return {error:"wallet_not_found",message:"Moolre could not find this wallet on the registered network. Check your number and network with support."};
    if(error instanceof MoolreError && [401,403].includes(error.status))
      return {error:"provider_access",message:"The payment provider denied wallet verification. Contact support."};
    return {error:"verification_unavailable",message:"Wallet verification is temporarily unavailable. Please retry."};
  }
  if(String(who.status)!=="1" || typeof who.data!=="string" || !who.data.trim())
    return {error:"unconfirmed",message:"Moolre did not confirm a wallet name. Please contact support."};
  const normalize=(s:string)=>s.normalize("NFC").trim().replace(/\s+/g," ").toUpperCase();
  if(normalize(who.data)!==normalize(name))
    return {error:"name_mismatch",message:"Unable to confirm the registered wallet. The MoMo name does not match your account name. Contact support to verify ownership."};
  return {name:who.data.trim()};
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
