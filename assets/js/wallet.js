/* Deposit (wallet.html) and Withdraw (withdraw.html) — app-style mobile money flow.
   One file serves both; each section wires up only when its elements are present. */
(function () {
  "use strict";
  const U = window.VBUtil;
  const payments = (window.VB && window.VB.payments) || [];
  const MOMO = payments.filter((m) => m.type === "momo");

  /* Match the page's GHS 255 fallback until the live server rule arrives; a cached value can be stale. */
  let DEPOSIT_MIN = 255;
  let DEPOSIT_MAX = 50000;
  const WITHDRAW_MIN = 0.01;

  const $ = (id) => document.getElementById(id);
  const msg = $("msg");

  U.refreshBalance();

  const session = U.session.get();
  const regPhone = session && session.phone ? session.phone : "";

  function requireSignIn(submit) {
    if (session) return true;
    if (msg) {
      msg.innerHTML = "<div class='alert alert-error'>Please <a href='register.html#login'>sign in</a> to use your wallet.</div>";
    }
    if (submit) submit.disabled = true;
    return false;
  }

  /* ---------------- provider switch (shared) ---------------- */
  /* TheTeller's r-switch codes for each network */
  const NETWORK_CODE = { mtn: "MTN", telecel: "VDF", airteltigo: "ATL" };
  const RETRY_AMOUNT = "vb.deposit.amount.afterLogin";

  /* returns a getter for the chosen network; starts on the one that matches the registered number */
  function initProvider() {
    const btn = $("provBtn");
    const menu = $("provMenu");
    if (!btn || !menu || !MOMO.length) return () => null;

    const local = U.normalizePhone(regPhone);
    let current = MOMO.find((m) => m.prefixes.includes(local.slice(0, 3))) || MOMO[0];

    function paint() {
      $("provLogo").textContent = current.initials;
      $("provLogo").style.background = current.color;
      if (current.ink) $("provLogo").style.color = current.ink;
      $("provName").textContent = current.name;
    }
    menu.innerHTML = MOMO.map((m) =>
      '<button type="button" data-prov="' + m.id + '">' +
      '<span class="prov-logo" style="background:' + m.color + (m.ink ? ";color:" + m.ink : "") + '">' + m.initials + "</span>" +
      '<span class="prov-name">' + m.name + "</span></button>"
    ).join("");

    btn.addEventListener("click", () => {
      const open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
    });
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("[data-prov]");
      if (!b) return;
      current = MOMO.find((m) => m.id === b.dataset.prov) || current;
      paint();
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
    });
    paint();
    const get = () => current;
    /* switches to the network a number usually belongs to (numbers can be ported, so the player can still switch) */
    get.match = (phone) => {
      const local = U.normalizePhone(phone || "");
      const m = MOMO.find((x) => x.prefixes.includes(local.slice(0, 3)));
      if (m && m !== current) {
        current = m;
        paint();
      }
    };
    return get;
  }

  /* increment chips add to the amount; "max" fills the balance */
  function wireIncrements(hostId, input, onChange, maximum = () => U.wallet.balance()) {
    const host = $(hostId);
    if (!host) return;
    host.addEventListener("click", (e) => {
      const b = e.target.closest("[data-add]");
      if (!b) return;
      if (b.dataset.add === "max") {
        const bal = maximum();
        input.value = bal > 0 ? bal.toFixed(2) : "";
      } else {
        const cur = Number(input.value) || 0;
        input.value = String(Math.round((cur + Number(b.dataset.add)) * 100) / 100);
      }
      onChange();
    });
  }

  function showError(errId, message) {
    const el = $(errId);
    if (el) el.textContent = message || "";
    return !message;
  }

  /* =====================================================================
     DEPOSIT
     ===================================================================== */
  function initDeposit() {
    const submit = $("depSubmit");
    if (!submit) return; // not the deposit page

    /* The server checks the registered number before checkout; remind players to use that number on Payteller. */
    const regLocal = U.normalizePhone(regPhone);
    const phoneIn = $("depPhone");
    const pretty = (p) => (/^0\d{9}$/.test(p) ? p.slice(0, 3) + " " + p.slice(3, 6) + " " + p.slice(6) : p);
    const payPhone = () => regLocal;
    phoneIn.value = pretty(regLocal);

    const provider = initProvider();
    provider.match(payPhone());
    function phoneHint() {
      const p = payPhone();
      const net = provider();
      const usual = MOMO.find((m) => m.prefixes.includes(p.slice(0, 3)));
      $("depPhoneHint").textContent = !U.isGhanaMobile(p) ? "Your registered number isn't a Ghanaian mobile money number, so mobile money deposits aren't available. Contact support."
        : usual && net && usual !== net ? "Numbers starting " + p.slice(0, 3) + " are usually " + usual.name + ". Keep " + net.name + " only if your number moved there."
        : "Payment requests go to your registered mobile money number.";
    }
    $("provMenu").addEventListener("click", () => setTimeout(phoneHint, 0));
    phoneHint();

    /* the live minimum deposit on every payment method: the amount fields, the "min." labels and the notes */
    const fixed = (n) => Number(n).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    let accountMinimum = null;
    let publicMinimum = DEPOSIT_MIN;
    function applyMinimum(rules) {
      if (!rules) return;
      publicMinimum = Number(rules.min_deposit) || publicMinimum;
      DEPOSIT_MIN = accountMinimum ?? publicMinimum;
      DEPOSIT_MAX = Number(rules.max_deposit) || DEPOSIT_MAX;
      document.querySelectorAll("[data-dep-min]").forEach((el) => (el.textContent = fixed(DEPOSIT_MIN)));
      ["depAmount", "pbAmount", "cdAmount"].forEach((id) => { if ($(id)) $(id).min = String(DEPOSIT_MIN); });
      showMinUsd();
      if (resync) resync();
    }
    let resync = null; /* the Top Up button's state, once the signed-in form is wired */
    if (U.moneyRules) U.moneyRules().then(applyMinimum);
    if (!requireSignIn(submit)) return;

    const showMsg = (kind, text) => { msg.innerHTML = "<div class='alert alert-" + kind + "'>" + text + "</div>"; };
    const amountError = (amt) =>
      !amt ? "Enter an amount." :
      amt < DEPOSIT_MIN ? "Minimum deposit is GHS " + DEPOSIT_MIN.toFixed(2) + "." :
      amt > DEPOSIT_MAX ? "Maximum deposit is GHS " + DEPOSIT_MAX.toLocaleString() + "." : "";
    const newKey = () => "deposit:" + crypto.randomUUID() + ":" + Date.now();
    function saveAmountForLogin(amt) {
      try { sessionStorage.setItem(RETRY_AMOUNT, JSON.stringify({ amount: amt, savedAt: Date.now() })); } catch (e) { /* storage unavailable */ }
      U.session.clear();
      location.assign("register.html#login");
    }
    function restoreAmountAfterLogin() {
      let saved;
      try {
        saved = JSON.parse(sessionStorage.getItem(RETRY_AMOUNT) || "null");
        sessionStorage.removeItem(RETRY_AMOUNT);
      } catch (e) { return; }
      const amount = Number(saved && saved.amount);
      const savedAt = Number(saved && saved.savedAt);
      if (!saved || !Number.isFinite(savedAt) || Date.now() - savedAt < 0 ||
          Date.now() - savedAt > 15 * 60 * 1000 ||
          !Number.isFinite(amount) || amount < DEPOSIT_MIN || amount > DEPOSIT_MAX) return;
      depAmount.value = String(amount);
      showMsg("info", "Your deposit amount was saved. Review it and tap Top Up Now to continue.");
    }
    function expiredSession(result, amt) {
      if (result.status !== 401) return false;
      saveAmountForLogin(amt);
      return true;
    }

    /* ---------------- registered number lock ---------------- */
    const guard = { confirmed: null, phone: regLocal };
    const depositRestriction = { expiresAt: null, remainingSeconds: 0, shownExpiry: null, timer: null, sync: null };
    let restrictionDialogOpen = false;
    let closeDialog = null;

    function openDialog(title, html, buttons, onClose) {
      if (closeDialog) closeDialog();
      const wrap = document.createElement("div");
      wrap.className = "dep-modal";
      wrap.innerHTML = '<div class="dep-modal-box" role="dialog" aria-modal="true" aria-labelledby="depModalTitle" tabindex="-1">' +
        '<h2 id="depModalTitle"></h2><div class="dep-modal-body"></div><p class="dep-modal-err" role="alert" hidden></p><div class="dep-modal-actions"></div></div>';
      wrap.querySelector("h2").textContent = title;
      wrap.querySelector(".dep-modal-body").innerHTML = html;
      const actions = wrap.querySelector(".dep-modal-actions");
      const els = buttons.map((b) => {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "btn btn-lg btn-block " + (b.primary ? "btn-primary" : "btn-ghost");
        el.textContent = b.label;
        el.addEventListener("click", () => b.onClick(el, wrap));
        actions.appendChild(el);
        return el;
      });
      const previous = document.activeElement;
      const close = () => {
        wrap.remove();
        document.removeEventListener("keydown", onKey);
        if (closeDialog === close) closeDialog = null;
        if (onClose) onClose();
        if (previous && previous.focus) previous.focus();
      };
      const onKey = (e) => { if (e.key === "Escape") close(); };
      document.addEventListener("keydown", onKey);
      closeDialog = close;
      document.body.appendChild(wrap);
      (els[0] || wrap.firstChild).focus();
      return close;
    }

    function showConfirm() {
      const shown = guard.phone || regLocal;
      openDialog("CONFIRM YOUR REGISTERED PHONE NUMBER",
        "<p><b>Is this your correct phone number?</b></p><div class='dep-phone-show'>" + U.esc(pretty(shown)) + "</div>" +
        "<p>This phone number will be used exclusively for all future deposits. Once confirmed, it will be permanently linked to your account and cannot be changed.</p>" +
        "<p>Please verify your number carefully before proceeding.</p>",
        [{
          label: "CONFIRM & LOCK NUMBER", primary: true,
          onClick: async (btn, wrap) => {
            const err = wrap.querySelector(".dep-modal-err");
            wrap.querySelectorAll("button").forEach((b) => (b.disabled = true));
            err.hidden = true;
            const r = await U.paymentApi("/api/payments/confirm-phone", { body: { phone: shown, idempotency_key: "confirm-phone:" + crypto.randomUUID() } });
            if (!r.ok) {
              wrap.querySelectorAll("button").forEach((b) => (b.disabled = false));
              err.textContent = (r.data && r.data.message) || "Couldn't save your confirmation. Try again in a moment.";
              err.hidden = false;
              return;
            }
            guard.confirmed = true;
            closeDialog();
            U.toast("Phone number confirmed and locked", "ok");
          }
        }, { label: "CANCEL", onClick: () => closeDialog() }]);
    }
    async function loadGuard(quiet) {
      const r = await U.paymentApi("/api/payments/deposit-status");
      if (!r.ok || !r.data) return;
      if (accountMinimum !== (r.data.minimum_override ?? null)) {
        accountMinimum = r.data.minimum_override ?? null;
        applyMinimum({});
      }
      guard.confirmed = !!r.data.confirmed;
      if (r.data.phone) guard.phone = U.normalizePhone(r.data.phone);
      const previousExpiry = depositRestriction.expiresAt;
      depositRestriction.expiresAt = r.data.available_at && Date.parse(r.data.available_at) > Date.now()
        ? r.data.available_at : null;
      depositRestriction.remainingSeconds = depositRestriction.expiresAt
        ? Math.max(0, Number(r.data.retry_after_seconds) || 0) : 0;
      if (depositRestriction.expiresAt) {
        if (depositRestriction.expiresAt !== previousExpiry ||
            depositRestriction.shownExpiry !== depositRestriction.expiresAt) showDepositRestriction();
      } else if (depositRestriction.timer) {
        clearInterval(depositRestriction.timer);
        depositRestriction.timer = null;
      }
      if (!depositRestriction.expiresAt && restrictionDialogOpen) closeDialog();
      if (!depositRestriction.expiresAt) depositRestriction.shownExpiry = null;
      if (depositRestriction.sync) depositRestriction.sync();
      if (!guard.confirmed && !quiet) showConfirm();
    }
    function restrictionTimeLeft() {
      const seconds = Math.max(0, depositRestriction.remainingSeconds);
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      const remainder = seconds % 60;
      return hours + "h " + String(minutes).padStart(2, "0") + "m " + String(remainder).padStart(2, "0") + "s";
    }
    function showDepositRestriction() {
      if (!depositRestriction.expiresAt) return;
      const body = "<p>Your previous deposit attempt was unsuccessful.</p>" +
        "<p>For payment security, another deposit attempt will be available after 30 hours.</p>" +
        "<p><strong>Time remaining: <span id='depRestrictionRemaining'>" + restrictionTimeLeft() + "</span></strong></p>" +
        "<p>Please try again when the restriction expires.</p>";
      openDialog("⚠️ DEPOSIT TEMPORARILY RESTRICTED", body,
        [{ label: "OK, UNDERSTOOD", primary: true, onClick: () => closeDialog() }], () => { restrictionDialogOpen = false; });
      restrictionDialogOpen = true;
      depositRestriction.shownExpiry = depositRestriction.expiresAt;
      if (depositRestriction.timer) clearInterval(depositRestriction.timer);
      depositRestriction.timer = setInterval(() => {
        depositRestriction.remainingSeconds = Math.max(0, depositRestriction.remainingSeconds - 1);
        const remaining = document.getElementById("depRestrictionRemaining");
        if (remaining) remaining.textContent = restrictionTimeLeft();
        if (depositRestriction.remainingSeconds <= 0) {
          clearInterval(depositRestriction.timer);
          depositRestriction.timer = null;
          depositRestriction.expiresAt = null;
          if (depositRestriction.sync) depositRestriction.sync();
          loadGuard(true);
        }
      }, 1000);
    }
    /* true when a deposit may be sent now; otherwise the matching notice is shown */
    function guardOk() {
      if (guard.confirmed === false) { showConfirm(); return false; }
      return true;
    }
    /* The server also checks phone confirmation. */
    function guardRefusal(data) {
      if (!data) return false;
      if (data.error === "phone_not_confirmed") { guard.confirmed = false; showConfirm(); return true; }
      if (data.error === "deposit_restricted" && data.available_at) {
        const changed = depositRestriction.expiresAt !== data.available_at;
        depositRestriction.expiresAt = data.available_at;
        depositRestriction.remainingSeconds = Math.max(0, Number(data.retry_after_seconds) || 0);
        if (depositRestriction.sync) depositRestriction.sync();
        if (changed || depositRestriction.shownExpiry !== depositRestriction.expiresAt) showDepositRestriction();
        return true;
      }
      return false;
    }
    loadGuard();
    setInterval(() => loadGuard(true), 30000);

    /* asks our server every 4 s for up to 4 minutes; leaving the page doesn't cancel the payment */
    async function waitForPayment(txId) {
      let last = { status: "pending", reason: null };
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 4000));
        const s = await U.paymentApi("/api/payments/teller/status/" + encodeURIComponent(txId));
        if (s.ok && s.data.status && s.data.status !== "pending") return s.data;
        if (s.ok) last = s.data;
      }
      return last;
    }

    /* result = { status, reason } from the authenticated provider status route */
    async function reportResult(result, fallbackAmount) {
      const status = result && result.status;
      const amount = (result && result.amount) || fallbackAmount || 0;
      const why = result && result.reason ? " The payment provider said: \u201c" + U.esc(result.reason) + "\u201d." : "";
      if (status === "approved") {
        const balance = await U.refreshBalance();
        loadGuard(true);
        showMsg("ok", "Deposit of " + U.money(amount) + " successful. Your balance has been updated.");
        PayFX.success({ amount, balance });
      } else if (status === "declined") {
        await loadGuard(true);
        showMsg("error", "The payment was not approved. No money was taken." + why);
        PayFX.fail({ reason: result && result.reason, onRetry: () => depAmount.focus() });
      } else {
        showMsg("info", "Payment pending verification. Your balance will update as soon as the payment is confirmed." + why);
        PayFX.pending({});
      }
    }

    /* ---------------- recent deposits ---------------- */
    const BADGE = { approved: ["ok", "Successful"], pending: ["wait", "Pending"], declined: ["bad", "Failed"] };
    function renderHistory(list) {
      const wrap = $("depHistoryWrap");
      const host = $("depHistory");
      if (!wrap || !host) return;
      wrap.hidden = !list.length;
      host.innerHTML = list.map((d) => {
        const [cls, label] = BADGE[d.status] || BADGE.pending;
        const when = new Date(d.created_at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });
        return "<div class='tx'><span class='tx-ico' style='background:rgba(52,215,122,.15)'>↓</span>" +
          "<span class='tx-body'><strong>Deposit<span class='tx-badge " + cls + "'>" + label + "</span></strong>" +
          "<span class='dim'>" + when + " · ref " + U.esc(d.reference || d.transaction_id) + "</span>" +
          (d.reason && d.status !== "approved" ? "<span class='tx-note'>" + U.esc(d.reason) + "</span>" : "") +
          "</span><span class='amt in'>+ " + U.money(d.amount) + "</span></div>";
      }).join("");
    }

    /* lists recent deposits; anything pending (or failed in the last 6 h) is asked about again, so a
       payment the provider confirmed late is credited the next time this page opens */
    async function loadHistory(recheck) {
      const r = await U.paymentApi("/api/payments/teller/deposits");
      if (!r.ok || !Array.isArray(r.data.deposits)) return;
      renderHistory(r.data.deposits);
      if (!recheck) return;
      const stuck = r.data.deposits.filter((d) => d.status === "pending" ||
        (d.status === "declined" && Date.now() - new Date(d.created_at).getTime() < 6 * 3600 * 1000));
      if (!stuck.length) return;
      let arrived = 0;
      for (const d of stuck) {
        const s = await U.paymentApi("/api/payments/teller/status/" + encodeURIComponent(d.transaction_id));
        if (s.ok && s.data.status === "approved") arrived += d.amount;
      }
      const balance = await U.refreshBalance();
      await loadHistory(false);
      if (arrived > 0) {
        loadGuard(true);
        showMsg("ok", "Your deposit of " + U.money(arrived) + " has arrived.");
        PayFX.success({ amount: arrived, balance, title: "Your deposit has arrived" });
      }
    }

    /* back from the hosted checkout: wallet.html?transaction_id=… */
    (function handleReturn() {
      const txId = new URLSearchParams(location.search).get("transaction_id");
      history.replaceState({}, "", location.pathname);
      if (!txId) {
        loadHistory(true);
        return;
      }
      showMsg("info", "Checking your payment…");
      PayFX.waiting({ title: "Confirming your payment", text: "This only takes a moment." });
      waitForPayment(txId).then((r) => reportResult(r)).then(() => loadHistory(true));
    })();

    /* Other payment methods: hand over to Payteller's secure checkout */
    async function startCheckout(amt, errId, btn) {
      if (!showError(errId, amountError(amt))) return;
      if (paused) return showPaused();
      if (paymentsOff) return paymentsUnavailable();
      if (!guardOk()) return;
      btn.disabled = true;
      showMsg("info", "Starting secure payment…");
      const result = await U.paymentApi("/api/payments/teller/checkout", {
        body: { amount: amt, currency: "GHS", idempotency_key: newKey() }
      });
      if (expiredSession(result, amt)) return;
      if (isOff(result.data)) {
        btn.disabled = false;
        return paymentsUnavailable();
      }
      if (guardRefusal(result.data)) {
        btn.disabled = false;
        msg.innerHTML = "";
        return;
      }
      if (result.data.transaction_id && !result.data.checkout_url) {
        showMsg("info", "Payment pending verification. We’re checking the transaction status; please check your deposit history before trying again.");
        const outcome = await waitForPayment(result.data.transaction_id);
        await reportResult(outcome, amt);
        btn.disabled = false;
        return;
      }
      if (!result.ok || !result.data.checkout_url) {
        btn.disabled = false;
        showMsg("error", "Payment could not start. " + U.esc(result.data.message || result.data.error || "Try again in a moment."));
        return;
      }
      location.assign(result.data.checkout_url);
    }

    function askMoolreCode(amt, local, retry) {
      return new Promise((resolve) => {
        const close = openDialog("Verify your deposit",
          '<p>Enter the SMS code from Moolre for your <b>GHS ' + fixed(amt) +
          '</b> deposit using the number ending in <b>' + U.esc(local.slice(-4)) + '</b>.</p>' +
          '<label for="depSmsCode">Moolre SMS code</label>' +
          '<input id="depSmsCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" ' +
          'style="display:block;width:100%;box-sizing:border-box;font-size:1.35rem;letter-spacing:.3em;text-align:center;padding:12px;margin:8px 0 14px;border-radius:10px;border:1px solid #8796ac;color:var(--text);background:transparent">' +
          '<p>Approve the payment on your phone. Never enter your MoMo PIN here.</p>',
          [{ label: "Verify and send prompt", primary: true, onClick: () => {
            if (!/^\d{4,8}$/.test(input.value)) {
              error.textContent = "Enter the numeric code from the SMS.";
              error.hidden = false;
              input.focus();
              return;
            }
            resolve(input.value);
            input.value = "";
            close();
          } }, { label: "Cancel", onClick: () => close() }], () => resolve(null));
        const input = $("depSmsCode");
        const dialog = input.closest(".dep-modal");
        const error = dialog.querySelector(".dep-modal-err");
        if (retry) {
          error.hidden = false;
          error.textContent = "That code was not accepted. Check the latest Moolre SMS.";
        }
        input.addEventListener("keydown", e => {
          if (e.key === "Enter") {
            e.preventDefault();
            dialog.querySelector("button").click();
          }
        });
        input.focus();
      });
    }
    const depAmount = $("depAmount");
    restoreAmountAfterLogin();
    let waiting = false;
    let paused = false; // on a self-imposed break: deposits are blocked by the server too
    let paymentsOff = false; // payments switched off by the admin, or the gateway isn't set up yet: the server refuses new payments too
    let pausedText = "";
    /* the button follows the amount only; a blocked account is told why when it taps, never left with a dead grey button */
    const sync = () => {
      const amt = Number(depAmount.value);
      showError("depAmountErr", depAmount.value === "" ? "" : amountError(amt));
      submit.disabled = waiting || !(amt >= DEPOSIT_MIN && amt <= DEPOSIT_MAX);
      if (depositRestriction.expiresAt && Date.parse(depositRestriction.expiresAt) > Date.now()) submit.disabled = true;
    };
    depositRestriction.sync = sync;
    resync = sync;
    const OFF_TITLE = "💳 PAYMENT SERVICE UNAVAILABLE";
    const OFF_TEXT = "Mobile Money deposits are currently being configured. Please try again when our payment service becomes available.";
    function paymentsUnavailable() {
      paymentsOff = true;
      sync();
      msg.innerHTML = "";
      openDialog(OFF_TITLE, "<p>" + OFF_TEXT + "</p>", [{ label: "OK", primary: true, onClick: () => closeDialog() }]);
    }
    const isOff = (data) => !!data && (data.error === "payments_off" || data.error === "payments_unavailable");
    function showPaused() {
      openDialog("DEPOSITS PAUSED", "<p>" + pausedText + "</p>", [{ label: "OK", primary: true, onClick: () => closeDialog() }]);
    }
    /* the admin's ON/OFF switch (Admin -> Payteller Payment Settings) and whether the gateway is set up at all;
       payments already made are still checked and credited */
    U.paymentApi("/api/payments/config").then((r) => {
      if (r.ok && r.data && (r.data.paymentsOn === false || r.data.enabled === false)) paymentsOff = true;
    });
    U.paymentApi("/api/user/limits").then((r) => {
      if (!r.ok || !r.data.excludedUntil) return;
      paused = true;
      pausedText = "You're taking a break until <b>" + new Date(r.data.excludedUntil).toLocaleString("en-GB",
        { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + "</b>. Deposits are paused until then; withdrawals still work.";
      showMsg("info", pausedText);
    });
    depAmount.addEventListener("input", sync);
    wireIncrements("quick", depAmount, sync);

    submit.addEventListener("click", async () => {
      if (paused) return showPaused();
      if (paymentsOff) return paymentsUnavailable();
      const amt = Math.round(Number(depAmount.value) * 100) / 100;
      if (!showError("depAmountErr", amountError(amt))) return;
      const net = provider();
      const local = payPhone();
      if (!U.isGhanaMobile(local)) {
        showError("depPhoneErr", "Your registered number isn't a valid Ghanaian mobile money number, so it can't receive a payment prompt. Contact support.");
        phoneIn.focus();
        return;
      }
      if (!net) {
        showMsg("error", "Choose the mobile money network.");
        return;
      }
      if (!guardOk()) return;

      waiting = true;
      sync();
      msg.innerHTML = "";
      const body = {
        amount: amt, currency: "GHS", network: NETWORK_CODE[net.id],
        account_number: "233" + local.slice(1), idempotency_key: newKey()
      };
      const collect = payload => U.paymentApi("/api/payments/teller/momo", { body: payload, timeout: 45000 });
      PayFX.waiting({ title: "Starting deposit", text: "Requesting payment from " + U.esc(net.name) + ".", amount: amt });
      let result = await collect(body);
      while (result.ok && result.data.otp_required) {
        PayFX.close();
        const otpcode = await askMoolreCode(amt, local, result.data.invalid_code);
        if (!otpcode) {
          waiting = false;
          sync();
          showMsg("info", "SMS verification cancelled. No payment prompt was requested.");
          return;
        }
        PayFX.waiting({ title: "Verifying SMS code", text: "Please wait for the prompt on your phone.", amount: amt });
        result = await collect({ ...body, transaction_id: result.data.transaction_id, otpcode });
      }
      if (expiredSession(result, amt)) return;
      if (guardRefusal(result.data)) {
        waiting = false;
        sync();
        PayFX.close();
        return;
      }
      if (isOff(result.data)) {
        waiting = false;
        PayFX.close();
        return paymentsUnavailable();
      }
      if (result.ok && result.data.checkout_url) {
        PayFX.close();
        location.assign(result.data.checkout_url);
        return;
      }
      if (!result.data.transaction_id) {
        waiting = false;
        sync();
        PayFX.close();
        const reason = result.status === 0
          ? "We couldn't get an answer from the payment server. Check your deposit history before trying again."
          : result.status === 503 && /account service/i.test(result.data.message || "")
            ? "Our sign-in service is temporarily unavailable, so the payment was not started. Please try again shortly."
            : result.data.message || result.data.error || "Try again in a moment.";
        showMsg("error", "Payment could not start. " + U.esc(reason));
        loadHistory(false);
        return;
      }
      PayFX.waiting({
        amount: amt,
        title: result.data.prompt_sent ? "Approve on your phone" : "Checking payment",
        text: result.data.prompt_sent
          ? "Confirm the amount on your " + U.esc(net.name) + " prompt. Enter your PIN only on your phone."
          : "A prompt may still arrive. Check your deposit history before retrying.",
        onHide: () => showMsg("info", "Waiting for payment confirmation from your network.")
      });
      loadHistory(false);
      const outcome = await waitForPayment(result.data.transaction_id);
      await reportResult(outcome, amt);
      loadHistory(false);
      waiting = false;
      if (outcome.status === "approved") depAmount.value = "";
      sync();
    });
    sync();

  }

  /* =====================================================================
     WITHDRAW
     ===================================================================== */
  function initWithdraw() {
    const submit = $("wdSubmit");
    if (!submit) return; // not the withdraw page

    initProvider();
    if (!requireSignIn(submit)) return;
    let phone=U.normalizePhone(regPhone), recipient="", checking=false;
    const recipientLabel=$("wdRecipient"), retry=$("wdRetry");
    $("wdPhone").textContent=phone;
    async function checkRecipient(){
      if(checking)return;
      checking=true;
      recipient="";
      retry.hidden=true;
      recipientLabel.textContent="Checking registered wallet...";
      sync();
      try{
        const result=await U.paymentApi("/api/user/withdraw/recipient",{timeout:12000});
        const data=result.data||{};
        if(result.ok && data.phone && U.normalizePhone(data.phone)===phone && data.name){
          recipient=data.name;
          recipientLabel.textContent="MoMo name: "+recipient;
        }else{
          recipientLabel.textContent=data.message||"Could not confirm the wallet. Please sign in again.";
          if (data.error === "name_mismatch" || data.error === "missing_name") {
            recipientLabel.textContent="Enter the full name on your MoMo wallet in the same order. Uppercase and lowercase both work.";
            const correct=document.createElement("a");
            correct.href="me.html#correct-name";
            correct.className="btn btn-primary btn-sm";
            correct.style.cssText="display:flex;width:fit-content;margin:10px 0";
            correct.textContent="Correct your name";
            recipientLabel.append(correct);
          }
          retry.hidden=false;
        }
      }catch{
        recipientLabel.textContent="Could not reach the wallet service.";
        retry.hidden=false;
      }finally{checking=false;sync();}
    }
    retry.onclick=checkRecipient;

    const wdAmount = $("wdAmount");
    const instant = $("wdInstant");
    const minHint = document.querySelector(".pay-min");
    let available = 0, winnings = 0, sending = false, requestKey, lastRequest;
    let kingsMode = false, canChoose = false, mode = "manual", instantAvailable = false, instantMin = 10, instantLimit = 10, firstEligible = false;
    let modeLoaded = false;
    const isInstantSubmit = () => canChoose && mode === "instant";
    const currentMin = () => isInstantSubmit() ? instantMin : WITHDRAW_MIN;
    const currentMax = () => isInstantSubmit() ? Math.min(available, instantLimit, Number(wdAmount.max)) : Math.min(available, Number(wdAmount.max));
    const sync = () => {
      showError("wdAmountErr", "");
      const v = Number(wdAmount.value);
      const minAmt = currentMin();
      const maxAmt = currentMax();
      const fast = isInstantSubmit();
      submit.textContent = !modeLoaded ? "Checking withdrawal settings..." : fast ? "Withdraw instantly" : "Request manual withdrawal";
      const hint = $("wdModeHint");
      if (hint) hint.textContent = !modeLoaded ? "" : !fast ? "Manual withdrawals require approval."
        : !instantAvailable ? "Instant withdrawals are temporarily unavailable."
        : !recipient ? "Instant withdrawals require a verified MoMo wallet."
        : "Instant limit: " + U.money(instantLimit);
      if ($("wdSettings")) $("wdSettings").hidden = !modeLoaded || !canChoose;
      submit.disabled = !modeLoaded || sending || (isInstantSubmit() && (!instantAvailable || !recipient)) || !wdAmount.validity.valid || !(v >= minAmt && v <= maxAmt);
      if (instant) instant.disabled = sending || !firstEligible || !recipient;
    };
    wdAmount.addEventListener("input", sync);
    wireIncrements("wquick", wdAmount, sync, () => Math.max(0, currentMax()));

    /* Use the account-specific amount returned by the withdrawal service. */
    const showWithdrawable = async () => {
      const display = $("wdAvailable");
      if (display) display.textContent = "\u2014";
      const r = await U.paymentApi("/api/user/withdraw/available");
      if (!r.ok || !r.data) {
        msg.textContent = "Couldn't check your withdrawable balance. Refresh to retry.";
        return;
      }
      const d = r.data;
      available = Number(d.withdrawable);
      if (display) display.textContent = available.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      winnings = Number(d.winnings ?? d.withdrawable ?? 0);
      modeLoaded = true;
      kingsMode = d.kings_mode === true;
      canChoose = d.can_choose_withdraw_mode === true;
      mode = d.withdraw_mode === "instant" ? "instant" : "manual";
      instantAvailable = d.instant_available !== false && Boolean(d.instant_available ?? d.first_instant);
      instantMin = Number(d.instant_min ?? (kingsMode ? 0.01 : 10));
      instantLimit = Number(d.instant_limit ?? (kingsMode ? 50000 : 10));
      firstEligible = d.first_instant_eligible !== undefined
        ? Boolean(d.first_instant_eligible)
        : Boolean(d.first_instant && available >= 10);
      const activeMin = currentMin();
      wdAmount.min = activeMin.toFixed(2);
      if (minHint) minHint.textContent = "min. " + activeMin.toFixed(2);
      const firstWrap = $("wdFirst");
      if (firstWrap) firstWrap.hidden = !firstEligible || canChoose;
      sync();
      const info = $("wdInfo");
      if (info) {
        // Older admin settings include the retired winnings notice in the help text.
        const help = String(d.withdraw_info || "").replace(
          /Only winnings can be withdrawn[;.]\s*deposited money stays in your balance (?:as session funds )?for betting\.\s*/gi, ""
        ).trim();
        info.textContent = kingsMode ? "" : help;
        info.hidden = !info.textContent;
      }
      const pt = d.playthrough || {};
      const deposits = d.deposit_requirement || {};
      const depositBox = $("wdDepositRequirement");
      if (depositBox) {
        depositBox.hidden = kingsMode || !deposits.enabled || !deposits.show_notice;
        if (!depositBox.hidden) {
          const explanation = deposits.triggered
            ? (deposits.eligible
              ? "You have met the deposit-count requirement. This does not approve a withdrawal or guarantee payment."
              : (deposits.message || "Complete the required qualifying deposits before withdrawing."))
            : (deposits.policy_message || "The requirement activates after a qualifying deposit, casino bet and win.");
          depositBox.innerHTML = "<strong>Withdrawal deposit requirement</strong><p>" + U.esc(explanation) + "</p>" +
            "<p>Qualifying deposits completed: " + U.esc(String(deposits.completed)) + " of " +
            U.esc(String(deposits.required)) + " (minimum GHS " + U.money(deposits.min_deposit) + " each).</p>" +
            (!deposits.triggered ? "<p>This restriction applies after your first qualifying deposit, casino bet and win.</p>" : "");
        }
      }
      if (!kingsMode && deposits.enabled && deposits.triggered && !deposits.eligible) {
        msg.innerHTML = "";
        return;
      }
      const box = $("wdRule");
      if (box) {
        box.hidden = kingsMode || !pt.enabled;
        if (!box.hidden) {
          box.innerHTML = "<strong>Play-through rule</strong>" +
            (d.held > 0
              ? "<p>" + U.esc(pt.message || "") + "</p><dl class='wd-rule-nums'><div><dt>Withdrawable now</dt><dd>" + U.money(d.withdrawable) +
                "</dd></div><div><dt>Held (deposits not yet bet)</dt><dd>" + U.money(d.held) + "</dd></div><div><dt>Still to bet</dt><dd>" + U.money(d.to_bet) + "</dd></div></dl>"
              : "<p>Nothing in your balance is held by the play-through rule. Money you deposit has to be bet " + U.esc(String(pt.multiple)) +
                " time(s) before that deposited money can be withdrawn; winnings are never held.</p>");
        }
      }
    };
    showWithdrawable();
    checkRecipient();

    async function sendWithdrawal(fast, isFirstButton) {
      if (sending) return;
      const amt = isFirstButton ? 10 : Math.round(Number(wdAmount.value) * 100) / 100;
      if (fast && !recipient) return;
      const bal = isFirstButton ? Math.max(available, winnings) : available;
      const minAmt = isFirstButton ? 10 : currentMin();
      const maxAmt = isFirstButton ? Math.max(10, instantLimit) : (fast ? instantLimit : 50000);
      const ok = showError("wdAmountErr",
        !amt ? "Enter an amount." :
        amt < minAmt ? "Minimum withdrawal is GHS " + minAmt.toFixed(2) + "." :
        amt > maxAmt ? "Maximum withdrawal is " + U.money(maxAmt) + "." :
        amt > bal ? "Amount exceeds your withdrawable balance of " + U.money(bal) + "." : "");
      if (!ok) return;

      if (fast && !confirm("Send "+U.money(amt)+" to "+recipient+" ("+phone+") now?")) return;
      msg.innerHTML = "<div class='alert alert-info'>Requesting withdrawal…</div>";
      const signature = fast + ":" + amt;
      if (signature !== lastRequest) requestKey = "withdraw:" + crypto.randomUUID();
      lastRequest = signature;
      sending = true;
      sync();
      try {
      const result = await U.paymentApi("/api/user/withdraw", {
        body: { amount: amt, idempotency_key: requestKey, instant: fast }
      });
      if (!result.ok) {
        msg.innerHTML = "<div class='alert alert-error'>Withdrawal could not be processed. " +
          U.esc(result.data.message || result.data.error || "Try again in a moment.") + "</div>";
        U.toast("Withdrawal failed", "error");
        return;
      }
      lastRequest = null;
      available = 0;
      firstEligible = false;
      if ($("wdFirst")) $("wdFirst").hidden = true;
      await Promise.all([U.refreshBalance(),showWithdrawable()]);
      if (fast) {
        msg.innerHTML = "<div class='alert " + (result.data.status === "declined" ? "alert-error" : "alert-ok") + "'>" +
          (result.data.status === "paid" ? U.money(amt) + " paid." : result.data.status === "declined"
            ? "Payout declined. Your funds have been returned." : U.money(amt) + " payout pending confirmation. Check Transaction records before retrying.") + "</div>";
        wdAmount.value = "";
        return;
      }
      msg.innerHTML = "<div class='alert alert-ok'>Withdrawal of " + U.money(amt) +
        " requested. It will be sent to " + U.esc(phone) + " once it's approved — follow it in " +
        "<a href='transactions.html'>Transaction records</a>.</div>";
      U.toast("Withdrawal requested: " + U.money(amt), "ok");
      wdAmount.value = "";
      } catch {
        msg.textContent = "Could not confirm the request. Check Transaction records before retrying.";
      } finally { sending = false; sync(); }
    }
    submit.addEventListener("click", () => sendWithdrawal(isInstantSubmit(), false));
    if (instant) instant.addEventListener("click", () => sendWithdrawal(true, true));

    sync();
  }

  initDeposit();
  initWithdraw();

  /* "about $X" next to the minimum, from the live USD rate (the mid rate, before any conversion spread); asked again
     when the live minimum arrives */
  async function showMinUsd() {
    const el = document.getElementById("depMinUsd");
    if (!el || !U.session.get()) return;
    const r = await U.paymentApi("/api/user/convert/quote?from=GHS&to=USD&amount=" + DEPOSIT_MIN);
    if (!r.ok || !r.data || !(r.data.mid > 0)) return;
    el.textContent = " (about $ " + (DEPOSIT_MIN * r.data.mid).toFixed(2) + " at today's rate)";
  }
})();
