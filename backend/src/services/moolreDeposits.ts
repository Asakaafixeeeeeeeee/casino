import { assertSafePaymentNetwork } from "./paymentNetworkSafety.js";
import { PaytellerRequestError, paytellerPaidPesewas } from "./payteller.js";

export function collectionConfig(env = process.env) {
  const user = env.MOOLRE_USER?.trim();
  const accountnumber = env.MOOLRE_ACCOUNT?.trim();
  const key = env.MOOLRE_PUBLIC_KEY?.trim();
  return user && accountnumber && key ? { user, accountnumber, key } : null;
}

async function request(path: string, fields: Record<string, unknown>) {
  const config = collectionConfig();
  if (!config) throw new Error("Moolre collections unavailable");
  const url = "https://" + (process.env.NODE_TEST_CONTEXT ? "moolre.test" : "api.moolre.com") + path;
  assertSafePaymentNetwork(url);
  const response = await fetch(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json", "X-API-USER": config.user, "X-API-PUBKEY": config.key },
    body: JSON.stringify({ type: 1, accountnumber: config.accountnumber, ...fields })
  });
  if (!response.ok) throw new Error("Moolre HTTP " + response.status);
  return await response.json() as { status: number|string; data?: Record<string, unknown> };
}

export async function createMoolreLink(amount: number, externalref: string, email: string) {
  try {
    const { status, data } = await request("/embed/link", {
      amount: amount.toFixed(2), currency: "GHS", externalref, reusable: "0", email
    });
    const url = new URL(String(data?.authorization_url));
    if (String(status) === "1" && url.origin === "https://pos.moolre.com" &&
        !url.username && !url.password && url.pathname !== "/") return { checkoutUrl: url.href };
  } catch {
    // A timeout does not establish that the provider rejected the request.
  }
  throw new PaytellerRequestError("Moolre checkout could not be confirmed. Check deposit history.", false);
}

export async function checkMoolreCollection(reference: string) {
  const { status, data } = await request("/open/transact/status", { idtype: 1, id: reference });
  const pending = { status: "pending", amount: null, error: "" };
  if (String(status) !== "1" || !data || data.externalref !== reference ||
      String(data.accountnumber) !== collectionConfig()?.accountnumber ||
      (data.currency != null && data.currency !== "GHS")) return pending;
  if (String(data.txstatus) === "2") return { ...pending, status: "failed", error: "Payment failed" };
  const amount = String(data.amount);
  const minor = paytellerPaidPesewas(amount);
  if (String(data.txstatus) !== "1" || !data.transactionid || !minor || !Number.isSafeInteger(minor)) return pending;
  return { status: "successful", amount, error: "" };
}
