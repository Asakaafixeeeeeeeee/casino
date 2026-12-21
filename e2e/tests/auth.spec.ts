/* Sessions and access: sign-up, log-out, log-in, password reset, and what the services refuse. */
import { expect, test } from "@playwright/test";
import { ACCOUNTS, API, PASSWORD, login, newPhone, register, sessionToken, settle } from "./helpers";

const me = (request: import("@playwright/test").APIRequestContext, token: string) =>
  request.get(`${ACCOUNTS}/api/me`, { headers: { Authorization: `Bearer ${token}` } });
const balances = (request: import("@playwright/test").APIRequestContext, token?: string) =>
  request.get(`${API}/api/user/balances`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

test("sign-up asks for the player's full name and keeps it", async ({ page, request }) => {
  await page.goto("/register.html");
  await page.locator("#country").selectOption("GH");
  await page.locator("#phone").fill(newPhone());
  await page.locator("#pw").fill(PASSWORD);
  await page.locator("#age").fill("1990-05-17");
  await page.locator("#terms").check();
  await page.locator("#regBtn").click();
  await expect(page.locator("#fullNameErr")).toHaveText("Enter your full name.");
  await expect(page.locator("#fullName")).toBeFocused();
  await page.locator("#fullName").fill("Kwame");
  await page.locator("#regBtn").click();
  await expect(page.locator("#fullNameErr")).toHaveText("Enter your first and last name.");
  await page.locator("#fullName").fill("  Kwame   Asante-Boateng ");
  await page.locator("#depositTerms").check();
  await page.locator("#regBtn").click();
  const consent = page.locator('#moneyConsent');
  await expect(consent).toContainText('READ ALL OUR TERMS AND CONDITIONS');
  await expect(consent).toContainText('GHS 5.00');
  await expect(consent).toContainText('3 separate successful deposits');
  await expect(consent.locator('#consentAccept')).toBeDisabled();
  await consent.getByRole('button',{name:'Go back'}).click();
  expect(await sessionToken(page)).toBeNull();
  await page.locator("#regBtn").click();
  await consent.locator('#consentRead').check();
  await expect(consent.locator('#consentAccept')).toBeDisabled();
  await consent.locator('#consentAgree').check();
  await consent.getByRole('button',{name:'I accept these terms'}).click();
  await page.waitForURL(/index\.html$/);
  const token = await sessionToken(page);
  const rules = await request.get(`${API}/api/payments/rules`,{headers:{Authorization:`Bearer ${token}`}});
  expect((await rules.json()).accepted).toBe(true);
  expect((await (await me(request, token as string)).json()).user.full_name).toBe("Kwame Asante-Boateng");
  /* and the server says the same to anything that skips the form */
  const bare = await request.post(`${ACCOUNTS}/api/register`, { data: { phone: newPhone(), password: PASSWORD, dob: "1990-05-17", country: "GH", currency: "GHS", full_name: "Kwame 4ever" } });
  expect(bare.status()).toBe(400);
  expect((await bare.json()).field).toBe("fullName");
});

test('signup can retry consent without creating another account', async ({page,request}) => {
  let registrations = 0;
  page.on('request', r => { if (r.method()==='POST' && r.url().endsWith('/api/register')) registrations++; });
  await page.route('**/api/payments/accept-rules', r => r.abort(), { times: 1 });
  await page.goto('/register.html');
  await page.fill('#fullName','Ama Mensah');
  await page.selectOption('#country','GH');
  await page.fill('#phone',newPhone());
  await page.fill('#pw',PASSWORD);
  await page.fill('#age','1990-05-17');
  await page.check('#terms');
  await page.check('#depositTerms');
  await page.click('#regBtn');
  await expect(page.locator('#moneyConsent')).toBeVisible();
  await page.check('#consentRead');
  await page.check('#consentAgree');
  await page.click('#moneyConsent [value=accept]');
  await page.click('#retryConsent');
  await expect(page.locator('#moneyConsent')).toBeVisible();
  await page.check('#consentRead');
  await page.check('#consentAgree');
  await page.click('#moneyConsent [value=accept]');
  await page.waitForURL(/index\.html$/);
  expect(registrations).toBe(1);
  const token = await sessionToken(page);
  const rules = await request.get(`${API}/api/payments/rules`,{headers:{Authorization:`Bearer ${token}`}});
  expect((await rules.json()).accepted).toBe(true);
  await page.goto('/terms.html#money-rules');
  await expect(page.locator('#money-rules [data-rule="min-deposit"]').first()).toHaveText('5');
  await expect(page.locator('#money-rules [data-rule="withdraw-deposits-on"]')).toContainText('3 qualifying deposits');
});

test("log-out revokes the session on both services, and log-in issues a fresh one", async ({ page, request }) => {
  const { phone, token } = await register(page);
  expect((await me(request, token)).status()).toBe(200);
  expect((await balances(request, token)).status()).toBe(200);

  await page.goto("/index.html");
  await settle(page);
  await page.locator("[data-logout]").first().click();
  await expect.poll(() => sessionToken(page)).toBeNull();
  /* the old token is dead everywhere, not just forgotten by this browser */
  await expect.poll(async () => (await me(request, token)).status()).toBe(401);
  expect((await balances(request, token)).status()).toBe(401);

  await login(page, phone);
  await page.waitForURL(/index\.html$/);
  const fresh = await sessionToken(page);
  expect(fresh).toBeTruthy();
  expect(fresh).not.toBe(token);
  expect((await balances(request, fresh as string)).status()).toBe(200);
});

test("a wrong password is refused and leaves the player signed out", async ({ page }) => {
  const { phone } = await register(page);
  await page.goto("/index.html");
  await settle(page);
  await page.locator("[data-logout]").first().click();
  await expect.poll(() => sessionToken(page)).toBeNull();

  await login(page, phone, PASSWORD + "-wrong");
  await expect(page.locator("#lpwErr, #formMsg").filter({ hasText: /./ }).first()).toBeVisible();
  expect(await sessionToken(page)).toBeNull();
  await expect(page).toHaveURL(/register\.html/);
});

test("a password reset from another device signs every device out", async ({ page, request, browser }) => {
  const { phone, token } = await register(page);
  const other = await browser.newContext({ baseURL: "http://localhost:8808", viewport: { width: 420, height: 900 } });
  const device = await other.newPage();
  await device.goto("/register.html#forgot");
  await device.locator("#fphone").fill(phone);
  await device.locator("#fdob").fill("1990-05-17");
  await device.locator("#fpw").fill("An0ther-secret!");
  await device.locator("#forgotBtn").click();
  await expect.poll(async () => (await me(request, token)).status()).toBe(401);
  await login(device, phone, "An0ther-secret!");
  await device.waitForURL(/index\.html$/);
  expect(await sessionToken(device)).toBeTruthy();
  await other.close();
});

test("the balance service refuses anonymous, forged and non-admin access", async ({ page, request }) => {
  expect((await balances(request)).status()).toBe(401);
  expect((await balances(request, "not-a-real-token-0123456789")).status()).toBe(401);
  const anonymousWithdraw = await request.post(`${API}/api/user/withdraw`, { data: { amount: 20, idempotency_key: "anon-withdraw-1" } });
  expect(anonymousWithdraw.status()).toBe(401);

  const { token } = await register(page);
  const asPlayer = { headers: { Authorization: `Bearer ${token}` } };
  for (const path of ["/api/admin/overview", "/api/admin/users", "/api/admin/withdrawals", "/api/admin/mines/signals"]) {
    const r = await request.get(API + path, asPlayer);
    expect(r.status(), `${path} is admin-only`).toBe(403);
  }
});
