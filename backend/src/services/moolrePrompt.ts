import type { Pool } from "pg";
import { collectionConfig } from "./moolreDeposits.js";
import { assertSafePaymentNetwork } from "./paymentNetworkSafety.js";
import { depositReference, type MomoNetwork } from "./teller.js";

const channels: Record<MomoNetwork, string> = { MTN: "13", VDF: "6", ATL: "7", TGO: "7" };
type Order = { txId: string; phone: string; amount: number; network: MomoNetwork };

async function send(order: Order, otpcode?: string, verified = false): Promise<string> {
  const config = collectionConfig();
  if (!config) throw new Error("Missing Moolre collection settings");
  const url = "https://" + (process.env.NODE_TEST_CONTEXT ? "moolre.test" : "api.moolre.com") + "/open/transact/payment";
  assertSafePaymentNetwork(url);
  const externalref = depositReference(order.txId);
  const response = await fetch(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
    headers: {
      "Content-Type": "application/json", "X-API-USER": config.user, "X-API-PUBKEY": config.key,
      ...(verified ? { "Idempotency-Key": externalref } : {})
    },
    body: JSON.stringify({
      type: 1, channel: channels[order.network], currency: "GHS", amount: order.amount.toFixed(2),
      payer: order.phone, externalref, accountnumber: config.accountnumber, otpcode
    })
  });
  if (response.status >= 500) return "unknown";
  const reply = await response.json() as { code?: string; status?: number | string };
  if (["TP14", "TP17", "TR099"].includes(reply.code ?? "") &&
      (!response.ok || String(reply.status) !== "1")) return "unknown";
  return reply.code ?? "unknown";
}

// The code lives only in this request. A conditional update consumes the challenge
// before contacting Moolre so simultaneous submissions cannot send two prompts.
export async function promptMoolre(db: Pool, order: Order, otpcode?: string, attempts = 0) {
  let code: string;
  try {
    code = await send(order, otpcode);
    if (code === "TP17" && otpcode) code = await send(order, undefined, true);
  } catch {
    code = "unknown";
  }
  const base = { transaction_id: order.txId, reference: depositReference(order.txId), status: "pending" };
  if ((code === "TP14" || (otpcode && code === "TP15")) && attempts < 5) {
    const saved = await db.query(
      `UPDATE payment_intents SET moolre_verify_phone = $2
       WHERE transaction_id = $1 AND gateway = 'moolre' AND status = 'PENDING'
         AND dispatch_started_at > now() - interval '5 minutes'`, [order.txId, order.phone]);
    if (saved.rowCount) return { ...base, otp_required: true, invalid_code: !!otpcode };
  }
  if (["TP14", "TP15", "TP16", "OTP429", "TP01", "TP06", "TP09", "TP10", "TP13"].includes(code)) {
    const message = code === "OTP429" ? "Too many verification requests. Try again later."
      : code === "TP15" || code === "TP14" ? "Verification expired. Start a new deposit later."
      : "Moolre could not start this payment. Check the selected network and try again later.";
    await db.query(`UPDATE payment_intents SET status='FAILED', gateway_note=$2, updated_at=now()
      WHERE transaction_id=$1 AND status='PENDING' AND gateway='moolre'`, [order.txId, message]);
    return { error: "verification_failed", message };
  }
  // A timeout or duplicate reference may still result in payment. Never retry here.
  return { ...base, prompt_sent: code === "TR099" };
}
