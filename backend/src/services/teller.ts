import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { assertSafePaymentNetwork } from "./paymentNetworkSafety.js";

export interface TellerConfig {
  apiBaseUrl: string;
  checkoutBaseUrl: string;
  merchantId: string;
  apiUsername: string;
  apiKey: string;
  /** The float account's passcode; payouts are refused without it. */
  payoutPasscode: string | null;
}

export interface TellerCheckoutResponse {
  status?: string;
  code?: string | number;
  reason?: unknown;
  token?: string;
  checkout_url?: string;
}

export interface TellerStatusResponse {
  code?: string | number;
  status?: string;
  reason?: unknown;
  description?: string;
  transaction_id?: string;
  amount?: string | number;
}

export type Verdict = "approved" | "declined" | null;

export class TellerConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TellerConfigurationError";
  }
}

/** A TheTeller call that failed. `declined` is true only for a clear "no"; anything else may still have moved money. */
export class TellerRequestError extends Error {
  constructor(message: string, readonly declined: boolean) {
    super(message);
    this.name = "TellerRequestError";
  }
}

// Hosted checkout runs on its own host, not under the API host.
export function checkoutBaseFor(apiBaseUrl: string): string {
  return /\/\/test\./.test(apiBaseUrl) ? "https://checkout-test.theteller.net" : "https://checkout.theteller.net";
}

// Credentials pasted from chat often keep markup: *bold*, `code`, quotes. None of these can be part of a real value.
export function cleanCredential(raw: string | undefined): string | undefined {
  return raw?.trim().replace(/^[*`"'\s]+|[*`"'\s]+$/g, "");
}

/** Safe-to-publish hints about the configured credentials; never the values themselves. */
export function credentialHints(env: NodeJS.ProcessEnv) {
  const raw = env.TELLER_MERCHANT_ID ?? "";
  const merchantId = cleanCredential(raw) ?? "";
  return {
    merchantIdLooksValid: /^TTM-\d{8}$/.test(merchantId),
    credentialsHadStrayChars: ["TELLER_MERCHANT_ID", "TELLER_API_USERNAME", "TELLER_API_KEY"]
      .some((name) => (env[name] ?? "").trim() !== (cleanCredential(env[name]) ?? "")),
  };
}

export function loadTellerConfig(env: NodeJS.ProcessEnv): TellerConfig {
  const mode = env.TELLER_MODE?.trim().toLowerCase();
  const apiBaseUrl = (
    mode === "test" ? "https://test.theteller.net"
    : mode ? "https://prod.theteller.net"
    : env.TELLER_BASE_URL ?? "https://test.theteller.net"
  ).replace(/\/+$/, "");
  const checkoutBaseUrl = (env.TELLER_CHECKOUT_URL ?? checkoutBaseFor(apiBaseUrl)).replace(/\/+$/, "");
  const merchantId = cleanCredential(env.TELLER_MERCHANT_ID);
  const apiUsername = cleanCredential(env.TELLER_API_USER ?? env.TELLER_API_USERNAME);
  const apiKey = cleanCredential(env.TELLER_API_KEY);

  const missing = [
    ["TELLER_MERCHANT_ID", merchantId],
    ["TELLER_API_USERNAME", apiUsername],
    ["TELLER_API_KEY", apiKey],
  ].filter(([, value]) => !value).map(([name]) => name);

  if (missing.length) {
    throw new TellerConfigurationError(
      `Teller payment is disabled; missing environment variables: ${missing.join(", ")}`
    );
  }

  return {
    apiBaseUrl,
    checkoutBaseUrl,
    merchantId: merchantId!,
    apiUsername: apiUsername!,
    apiKey: apiKey!, // used exactly as TheTeller issued it, as in the integration guide
    payoutPasscode: cleanCredential(env.TELLER_PASSCODE) || null,
  };
}

/** Cedis -> TheTeller's 12-digit pesewa string (GH₵25.50 -> "000000002550"). */
export function tellerAmountMajor(amountMajor: number): string {
  if (!Number.isFinite(amountMajor) || amountMajor <= 0) {
    throw new Error("Deposit amount must be positive");
  }
  const minor = Math.round(amountMajor * 100);
  if (!Number.isSafeInteger(minor) || minor <= 0 || minor > 999_999_999_999) {
    throw new Error("Deposit amount is outside Teller's supported range");
  }
  if (Math.abs(amountMajor - minor / 100) > Number.EPSILON * Math.max(1, Math.abs(amountMajor)) * 4) {
    throw new Error("Deposit amount must have at most two decimal places");
  }
  return String(minor).padStart(12, "0");
}

/** TheTeller transaction ids are exactly 12 digits and unique per transaction. Ours always start with 1111 (so TheTeller
 *  can spot WINBCASINO payments) followed by 8 random digits. The leading 1 also keeps the id from losing a zero if
 *  anything reads it as a number. */
export const TX_PREFIX = "1111";
export function newTxId(): string {
  return TX_PREFIX + String(crypto.randomInt(0, 1e8)).padStart(8, "0");
}

/** A valid address for TheTeller's required email field, built from the account id and our own host. */
export function checkoutEmail(accountId: string, host: string): string {
  const local = accountId.replace(/[^A-Za-z0-9._-]/g, "").replace(/^[.]+|[.]+$/g, "").slice(0, 64) || "player";
  return `${local}@${host.includes(".") ? host : "example.com"}`;
}

/** "approved", "declined", or null while TheTeller has not decided. */
export function verdict(data: { code?: unknown; status?: unknown } | null | undefined): Verdict {
  const s = String(data?.status ?? "").toLowerCase();
  if (String(data?.code ?? "") === "000" || s === "approved" || s === "successful") return "approved";
  if (s === "declined" || s === "failed") return "declined";
  return null;
}

/** The amount TheTeller says was paid, in pesewas, or null if it didn't say. Accepts a 12-digit pesewa string or cedis. */
export function paidPesewas(amount: unknown): number | null {
  if (amount === undefined || amount === null || amount === "") return null;
  const raw = String(amount).trim();
  if (/^\d{12}$/.test(raw)) return Number(raw);
  const cedis = Number(raw);
  return Number.isFinite(cedis) ? Math.round(cedis * 100) : null;
}

// TheTeller's reason is a sentence, or an object listing what is wrong with each field.
export function reasonText(r: unknown): string {
  if (r && typeof r === "object") return Object.values(r as Record<string, unknown>).flat().join("; ");
  return String(r ?? "");
}

// Authorization: Basic base64(API_USER:API_KEY), exactly as the integration guide builds it.
const basicAuth = (config: TellerConfig) =>
  "Basic " + Buffer.from(`${config.apiUsername}:${config.apiKey}`).toString("base64");

async function tellerFetch(url: string, init: RequestInit, timeoutMs: number): Promise<{ status: number; body: Record<string, unknown> }> {
  assertSafePaymentNetwork(url);
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const text = await response.text();
  console.log("[teller] %s %s -> %s", init.method ?? "GET", new URL(url).pathname, response.status);
  let body: Record<string, unknown> = {};
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Teller response was not an object");
      }
      body = parsed as Record<string, unknown>;
    } catch {
      throw new TellerRequestError(`Teller returned an invalid response (${response.status})`, false);
    }
  }
  return { status: response.status, body };
}

const jsonHeaders = (config: TellerConfig) => ({
  "Content-Type": "application/json",
  Authorization: basicAuth(config),
  "Cache-Control": "no-cache",
});

/** 1. Hosted checkout -> TheTeller's payment page URL. */
export async function initiateTellerCheckout(
  config: TellerConfig,
  args: { transactionId: string; amountMajor: number; redirectUrl: string; email: string; desc: string }
): Promise<{ checkoutUrl: string }> {
  requireTransactionId(args.transactionId);
  const payload = JSON.stringify({
    merchant_id: config.merchantId,
    transaction_id: args.transactionId,
    desc: args.desc,
    amount: tellerAmountMajor(args.amountMajor),
    redirect_url: args.redirectUrl,
    email: args.email,
  });
  const { status, body } = await tellerFetch(
    `${config.checkoutBaseUrl}/initiate`, { method: "POST", headers: jsonHeaders(config), body: payload }, 15000);
  if (status < 200 || status >= 300 || body.status !== "success" || typeof body.checkout_url !== "string") {
    throw new TellerRequestError(reasonText(body.reason) || `TheTeller checkout failed (${status})`, true);
  }
  return { checkoutUrl: body.checkout_url };
}

export type MomoNetwork = "MTN" | "VDF" | "ATL" | "TGO";

/** 2. Direct mobile money prompt. Resolves only after the customer answers, which can take minutes. */
export async function requestMomoPayment(
  config: TellerConfig,
  args: { transactionId: string; amountMajor: number; subscriberNumber: string; network: MomoNetwork; desc: string }
): Promise<TellerStatusResponse> {
  requireTransactionId(args.transactionId);
  if (canonicalTellerSubscriberNumber(args.subscriberNumber) !== args.subscriberNumber) {
    throw new TellerRequestError("Enter a valid Ghanaian mobile money number", true);
  }
  if (!["MTN", "VDF", "ATL", "TGO"].includes(args.network)) {
    throw new TellerRequestError("Choose a supported TheTeller mobile money network", true);
  }
  let result: { status: number; body: Record<string, unknown> };
  try {
    const payload = JSON.stringify({
      amount: tellerAmountMajor(args.amountMajor),
      processing_code: "000200",
      transaction_id: args.transactionId,
      desc: args.desc,
      merchant_id: config.merchantId,
      subscriber_number: args.subscriberNumber,
      "r-switch": args.network,
    });
    result = await tellerFetch(
      `${config.apiBaseUrl}/v1.1/transaction/process`, { method: "POST", headers: jsonHeaders(config), body: payload }, 180000);
  } catch (err) {
    if (err instanceof TellerRequestError) throw err;
    throw new TellerRequestError((err as Error).message || "TheTeller did not answer", false); // timeout: may still be paid
  }
  if (result.status < 200 || result.status >= 300) {
    const message = reasonText(result.body.reason ?? result.body.description) || `TheTeller payment failed (${result.status})`;
    throw new TellerRequestError(message, result.status >= 400 && result.status < 500);
  }
  const v = verdict(result.body);
  if (v === "approved") return result.body as TellerStatusResponse;
  const message = reasonText(result.body.reason ?? result.body.description) || `TheTeller payment failed (${result.status})`;
  throw new TellerRequestError(message, v === "declined" || (result.status >= 400 && result.status < 500));
}

/** 4. Status of a transaction we started. Uses the Merchant-Id header, not Basic auth. */
export async function checkTellerStatus(config: TellerConfig, transactionId: string): Promise<TellerStatusResponse> {
  const { status, body } = await tellerFetch(
    `${config.apiBaseUrl}/v1.1/users/transactions/${encodeURIComponent(transactionId)}/status`,
    { headers: { "Content-Type": "application/json", "Cache-Control": "no-cache", "Merchant-Id": config.merchantId } },
    15000
  );
  /* any non-2xx answer is "no answer" (TheTeller guide: a failed check is never a decline); before, a 4xx body
     reading {"status":"failed"} declined a deposit or refunded a payout that may have been paid */
  if (status < 200 || status >= 300) throw new TellerRequestError(`TheTeller status failed (${status})`, false);
  return body as TellerStatusResponse;
}

/** A deposit's reference: "DES" + its 12-digit TheTeller transaction id (TheTeller only takes digits there). The same
 *  reference is sent as the payment's description, so TheTeller's page, the prompt and its dashboard show it too. */
export const depositReference = (transactionId: string) => "DES" + transactionId;

const GHANA_MOMO_PREFIXES = ["020", "024", "025", "026", "027", "050", "053", "054", "055", "056", "057", "059"];

/** Normalize a supported Ghanaian mobile number into the digits-only value TheTeller expects. */
export function canonicalTellerSubscriberNumber(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const formatted = raw.trim();
  if (!/^\+?[\d\s().-]+$/.test(formatted)) return null;
  let digits = formatted.replace(/[\s().-]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("00")) digits = digits.slice(2);
  const national = digits.startsWith("233") ? digits.slice(3) : digits.startsWith("0") ? digits.slice(1) : "";
  if (!/^(?:20|24|25|26|27|50|53|54|55|56|57|59)\d{7}$/.test(national)) return null;
  return "233" + national;
}

function requireTransactionId(transactionId: string): void {
  if (!/^\d{12}$/.test(transactionId)) {
    throw new TellerRequestError("TheTeller transaction ID must contain exactly 12 digits", true);
  }
}

/** TheTeller's network code for a Ghanaian mobile number (0XXXXXXXXX), or null if it isn't a mobile money network. */
export function networkForPhone(phone: string): MomoNetwork | null {
  if (!/^0\d{9}$/.test(phone) || !GHANA_MOMO_PREFIXES.includes(phone.slice(0, 3))) return null;
  const prefix = phone.slice(0, 3);
  if (["024", "025", "053", "054", "055", "059"].includes(prefix)) return "MTN";
  if (["020", "050"].includes(prefix)) return "VDF";
  if (["026", "027", "056", "057"].includes(prefix)) return "ATL";
  return null;
}

/** 3. Payout from the float account to a mobile money wallet (guide: processing code 404000, r-switch FLT). */
export async function initiatePayout(
  config: TellerConfig,
  args: { transactionId: string; amountMajor: number; phone: string; network: MomoNetwork; desc: string }
): Promise<TellerStatusResponse> {
  requireTransactionId(args.transactionId);
  if (networkForPhone(args.phone) !== args.network) {
    throw new TellerRequestError("Enter a valid mobile money number and matching network", true);
  }
  /* the float passcode is optional (guide: sent only when set) */
  const payload = JSON.stringify({
    account_number: "+233" + args.phone.replace(/^0/, ""),
    merchant_id: config.merchantId,
    transaction_id: args.transactionId,
    processing_code: "404000",
    amount: tellerAmountMajor(args.amountMajor),
    "r-switch": "FLT",
    desc: args.desc,
    account_issuer: args.network,
    ...(config.payoutPasscode ? { pass_code: config.payoutPasscode } : {}),
  });
  let result: { status: number; body: Record<string, unknown> };
  try {
    result = await tellerFetch(`${config.apiBaseUrl}/v1.1/transaction/process`,
      { method: "POST", headers: jsonHeaders(config), body: payload }, 15000);
  } catch (err) {
    if (err instanceof TellerRequestError) throw err;
    throw new TellerRequestError((err as Error).message || "TheTeller did not answer", false); // may have paid
  }
  if (result.status < 200 || result.status >= 300) {
    const message = reasonText(result.body.reason ?? result.body.description) || `TheTeller payout failed (${result.status})`;
    const refused = (result.status >= 400 && result.status < 500) || /access denied/i.test(message);
    throw new TellerRequestError(message, refused);
  }
  const v = verdict(result.body);
  if (v === "approved") return result.body as TellerStatusResponse;
  const message = reasonText(result.body.reason ?? result.body.description) || `TheTeller payout failed (${result.status})`;
  // a 4xx, an explicit decline, or TheTeller refusing the request itself ("Access Denied") means nothing was paid
  const refused = v === "declined" || (result.status >= 400 && result.status < 500) || /access denied/i.test(message);
  throw new TellerRequestError(message, refused);
}

/** Returns the existing intent for this idempotency key, or creates a new PENDING one. */
export async function createPaymentIntent(
  client: PoolClient,
  userId: string,
  amountMajor: number,
  currency: string,
  idempotencyKey: string,
  redirectUrl: string,
  network: string | null = null,
  gateway: "teller" | "payteller" | "moolre" = "teller"
): Promise<{ id: string; transactionId: string | null; checkoutUrl: string | null; status: string; gateway: "teller" | "payteller" | "moolre" }> {
  const existing = await client.query<{ id: string; user_id: string; amount: string; currency: string; transaction_id: string | null; checkout_url: string | null; status: string; gateway: "teller" | "payteller" | "moolre" }>(
    `SELECT id, user_id, amount, currency, transaction_id, checkout_url, status, gateway FROM payment_intents WHERE idempotency_key = $1`,
    [idempotencyKey]
  );
  if (existing.rowCount) {
    const current = existing.rows[0]!;
    /* another player's key: never hand back their checkout page or transaction */
    if (current.user_id !== userId) throw new TellerRequestError("That payment key was already used", true);
    if (Number(current.amount) !== amountMajor || current.currency !== currency || current.gateway !== gateway) {
      throw new TellerRequestError("That payment key belongs to a different amount, currency or provider", true);
    }
    return {
      id: current.id, transactionId: current.transaction_id, checkoutUrl: current.checkout_url,
      status: current.status, gateway: current.gateway,
    };
  }
  const result = await client.query<{ id: string }>(
    `INSERT INTO payment_intents (user_id, amount, currency, idempotency_key, redirect_url, status, network, gateway)
     VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7) RETURNING id`,
    [userId, amountMajor, currency, idempotencyKey, redirectUrl, network, gateway]
  );
  return { id: result.rows[0]!.id, transactionId: null, checkoutUrl: null, status: "PENDING", gateway };
}
