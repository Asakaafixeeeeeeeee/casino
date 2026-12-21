import { logAction } from "./admin.js";
import { randomUUID } from 'node:crypto';
import { verifyReceiver, payout, payoutConfig } from './moolre.js';
import { notifyPendingWithdrawal } from "./notify.js";
import type { Pool, PoolClient } from "pg";
import { completeWithdrawal, refundWithdrawal, withdraw } from "./balanceService.js";
import { fillMessage, getMoneyRules, playthroughMessage, playthroughOf, withdrawalDepositProgress } from "./moneyRules.js";
import {
  checkTellerStatus,
  networkForPhone,
  reasonText,
  verdict,
  type TellerConfig,
} from "./teller.js";

export class WithdrawalError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message);
    this.name = "WithdrawalError";
  }
}

export interface WithdrawalRow {
  id: string;
  user_id: string;
  username: string | null;
  amount: string;
  currency: string;
  phone: string;
  status: "REQUESTED" | "PAYING" | "PAID" | "DECLINED";
  transaction_id: string | null;
  gateway_note: string | null;
  decided_by: string | null;
  created_at: Date;
  updated_at: Date;
}

/** The GHS a player can withdraw: their winnings (deposited money stays for betting), and their whole balance. */
export async function withdrawableOf(client: Pool | PoolClient, userId: string, lock = false): Promise<{ withdrawable: number; balance: number }> {
  const { rows } = await client.query<{ withdrawable: string; available: string }>(
    `SELECT withdrawable, available FROM user_balances WHERE user_id = $1 AND currency_code = 'GHS'${lock ? " FOR UPDATE" : ""}`,
    [userId]
  );
  return { withdrawable: Number(rows[0]?.withdrawable ?? 0), balance: Number(rows[0]?.available ?? 0) };
}

export interface UserWithdrawalPrivileges {
  kings_mode: boolean;
  instant_withdraw_limit: number | null;
  withdraw_mode: "manual" | "instant";
}

export async function userWithdrawalPrivileges(client: Pool | PoolClient, userId: string): Promise<UserWithdrawalPrivileges> {
  const row = (await client.query<{ kings_mode: boolean; instant_withdraw_limit: string | null; withdraw_mode: string }>(
    `SELECT coalesce((to_jsonb(u)->>'kings_mode')::boolean, false) AS kings_mode,
            to_jsonb(u)->>'instant_withdraw_limit' AS instant_withdraw_limit,
            CASE WHEN u.kings_mode THEN u.kings_withdraw_mode ELSE u.withdraw_mode END AS withdraw_mode
       FROM users u WHERE u.id = $1`,
    [userId]
  )).rows[0];
  return {
    kings_mode: row?.kings_mode === true,
    instant_withdraw_limit: row?.instant_withdraw_limit != null ? Number(row.instant_withdraw_limit) : null,
    withdraw_mode: row?.withdraw_mode === "instant" ? "instant" : "manual",
  };
}

/** Me -> Withdrawal settings view: instant vs manual toggle, unlocked after 3 qualifying deposits or in Kings Mode. */
export async function withdrawalSettingsView(db: Pool, userId: string) {
  const [priv, rules] = await Promise.all([userWithdrawalPrivileges(db, userId), getMoneyRules(db)]);
  const depositProgress = await withdrawalDepositProgress(db, userId, rules);
  const passedThree = depositProgress.completed >= depositProgress.required;
  const canChoose = priv.kings_mode || passedThree;
  const instantLimit = priv.kings_mode ? (priv.instant_withdraw_limit ?? 50000) : (priv.instant_withdraw_limit ?? 10);
  return {
    kings_mode: priv.kings_mode,
    can_choose: canChoose,
    withdraw_mode: canChoose ? priv.withdraw_mode : "manual",
    instant_min: priv.kings_mode ? 0.01 : 10,
    instant_limit: instantLimit,
    instant_available: !!payoutConfig(),
    deposits_completed: depositProgress.completed,
    deposits_required: depositProgress.required,
  };
}

/** Player chooses instant or manual withdrawal mode from Me -> Settings (available after 3 deposits or in Kings Mode). */
export async function saveWithdrawalMode(db: Pool, userId: string, mode: unknown) {
  if (mode !== "manual" && mode !== "instant") {
    throw new WithdrawalError("invalid_mode", "Choose Instant or Manual withdrawal.", 400);
  }
  const current = await withdrawalSettingsView(db, userId);
  if (!current.can_choose) {
    throw new WithdrawalError(
      "mode_locked",
      `Complete ${current.deposits_required} qualifying deposits to unlock withdrawal settings.`,
      403
    );
  }
  const saved = await db.query(
    `UPDATE users SET
       kings_withdraw_mode = CASE WHEN kings_mode THEN $2 ELSE kings_withdraw_mode END,
       withdraw_mode = CASE WHEN kings_mode THEN withdraw_mode ELSE $2 END,
       updated_at = now() WHERE id = $1 AND kings_mode = $3`,
    [userId, mode, current.kings_mode]);
  if (!saved.rowCount) throw new WithdrawalError("mode_changed", "Your withdrawal settings changed. Refresh and try again.", 409);
  return { ...current, withdraw_mode: mode };
}

/** The withdraw page's current eligibility, play-through hold, and post-first-win deposit requirement. */
export async function withdrawalView(db: Pool, userId: string, exemptDepositRequirement = false) {
  const [base, rules, priv] = await Promise.all([
    withdrawableOf(db, userId),
    getMoneyRules(db),
    userWithdrawalPrivileges(db, userId),
  ]);
  const pt = await playthroughOf(db, userId, rules);
  const depositProgress = await withdrawalDepositProgress(db, userId, rules);
  const passedThree = depositProgress.completed >= depositProgress.required;
  const exempt = exemptDepositRequirement || priv.kings_mode;
  const canChoose = priv.kings_mode || passedThree;
  const instantAvailable = !!payoutConfig();
  const instantLimit = priv.kings_mode ? (priv.instant_withdraw_limit ?? 50000) : (priv.instant_withdraw_limit ?? 10);
  const instantMin = priv.kings_mode ? 0.01 : 10;
  const hasPrior = (await db.query(
    `SELECT 1 FROM withdrawals WHERE user_id = $1 AND status IN ('PAID','PAYING','REQUESTED') LIMIT 1`,
    [userId]
  )).rows.length > 0;
  const first = !priv.kings_mode && !passedThree && instantAvailable && !hasPrior;
  const winningsByRule = Math.max(0, Math.round(Math.min(base.withdrawable, pt.withdrawable_by_rule) * 100) / 100);
  const withdrawable = priv.kings_mode
    ? Math.max(0, Math.round(base.balance * 100) / 100)
    : (exempt || depositProgress.eligible)
      ? winningsByRule
      : 0;
  return {
    first_instant: first,
    first_instant_eligible: first && winningsByRule >= 10,
    first_instant_limit: instantLimit,
    kings_mode: priv.kings_mode,
    withdraw_mode: canChoose ? priv.withdraw_mode : "manual",
    can_choose_withdraw_mode: canChoose,
    instant_available: instantAvailable,
    instant_min: instantMin,
    instant_limit: instantLimit,
    ...base,
    withdrawable,
    winnings: base.withdrawable,
    held: priv.kings_mode ? 0 : pt.held,
    to_bet: priv.kings_mode ? 0 : pt.to_bet,
    playthrough: {
      enabled: !priv.kings_mode && pt.enabled, multiple: pt.multiple, deposits: pt.deposits, staked: pt.staked,
      message: !priv.kings_mode && pt.held > 0 ? playthroughMessage(rules, pt) : null,
    },
    deposit_requirement: {
      enabled: !priv.kings_mode && rules.withdrawal_deposit_rule_enabled,
      triggered: depositProgress.triggered,
      show_notice: !exempt && depositProgress.show_notice,
      eligible: exempt || depositProgress.eligible,
      required: depositProgress.required,
      completed: depositProgress.completed,
      remaining: depositProgress.remaining,
      min_deposit: rules.min_deposit,
      message: depositProgress.message,
      policy_message: fillMessage(rules.policy_deposit_withdrawal, {
        min: rules.min_deposit, required: rules.withdrawal_required_deposits,
      }),
    },
    withdraw_info: rules.withdraw_info,
  };
}

/** A player's request: the money leaves their balance into the hold at once, to be paid to their registered number. */
export async function requestWithdrawal(
  db: Pool,
  user: { id: string; phone: string },
  amountMajor: number,
  idempotencyKey: string,
  exemptDepositRequirement = false,
  instant = false
): Promise<{ id: string; status?: string }> {
  if (amountMajor < 0.01) throw new WithdrawalError('invalid_request', 'Minimum withdrawal is GHS 0.01.');
  if (!Number.isFinite(amountMajor) || amountMajor > 50000 || Math.round(amountMajor*100)/100 !== amountMajor ||
      !idempotencyKey || idempotencyKey === 'undefined' || idempotencyKey.length > 128) {
    throw new WithdrawalError('invalid_request', 'Check the amount and request ID.');
  }
  if (!networkForPhone(user.phone)) {
    throw new WithdrawalError("unsupported_number", "Withdrawals go to your registered number, which must be MTN, Telecel or AirtelTigo.");
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
    const { withdrawable, balance } = await withdrawableOf(client, user.id, true);
    const prior = (await client.query(`SELECT w.id,w.amount,w.status,w.moolre_ref FROM withdrawals w
      JOIN ledger_journal j ON j.id=w.journal_id WHERE w.user_id=$1 AND j.idempotency_key=$2`,
      [user.id, `withdraw:${user.id}:${idempotencyKey}`])).rows[0];
    if (prior) {
      if (Number(prior.amount)!==amountMajor || !!prior.moolre_ref!==instant)
        throw new WithdrawalError('request_changed','Request ID already used.',409);
      await client.query('COMMIT');
      return {id:prior.id,status:prior.status.toLowerCase()};
    }
    const priv = await userWithdrawalPrivileges(client, user.id);
    const rules = await getMoneyRules(client);
    const depositProgress = await withdrawalDepositProgress(client, user.id, rules);
    const passedThree = depositProgress.completed >= depositProgress.required;
    const config = instant ? payoutConfig() : null;
    const hasPrior = instant && !priv.kings_mode && !passedThree
      ? (await client.query(`SELECT 1 FROM withdrawals WHERE user_id=$1 AND status IN ('PAID','PAYING','REQUESTED') LIMIT 1`, [user.id])).rows.length > 0
      : false;
    const firstInstantAllowed = instant && !priv.kings_mode && !passedThree && !!config && !hasPrior;
    if (!exemptDepositRequirement && !priv.kings_mode && !firstInstantAllowed && !depositProgress.eligible) {
      throw new WithdrawalError("deposits_required", depositProgress.message ?? "Complete the required qualifying deposits before withdrawing.", 403);
    }
    if (!priv.kings_mode && rules.withdraw_rule_enabled) {
      const pt = await playthroughOf(client, user.id, rules);
      if (pt.held > 0 && amountMajor > pt.withdrawable_by_rule + 1e-9) {
        throw new WithdrawalError("playthrough_required", playthroughMessage(rules, pt), 403);
      }
    }
    /* Kings Mode players may withdraw any amount from their full available balance; normal players withdraw winnings only */
    if (priv.kings_mode) {
      if (amountMajor > balance) {
        throw new WithdrawalError("insufficient_funds", `Amount exceeds your balance of GHS ${balance.toFixed(2)}.`, 409);
      }
    } else if (amountMajor > withdrawable) {
      throw new WithdrawalError("winnings_only",
        `Amount exceeds the withdrawable balance of GHS ${withdrawable.toFixed(2)}.`, 403);
    }
    /* the client's key is namespaced to the player: on its own it shared the ledger's key space with the server's
       settlement keys, so a player could take "win:live:<their bet id>" and stall a whole round's settlement */
    if (instant) {
      if (!config) {
        throw new WithdrawalError('instant_unavailable', 'Instant withdrawal is currently unavailable.', 409);
      }
      if (priv.kings_mode) {
        const limit = priv.instant_withdraw_limit ?? 50000;
        if (amountMajor > limit) {
          throw new WithdrawalError('instant_unavailable', `Instant withdrawal limit is GHS ${limit.toFixed(2)}.`, 409);
        }
      } else {
        const limit = priv.instant_withdraw_limit ?? 10;
        if (!passedThree && hasPrior) {
          throw new WithdrawalError('instant_unavailable', 'First instant withdrawal unavailable — it is once only until you complete 3 qualifying deposits.', 409);
        }
        if (amountMajor < 10 || amountMajor > limit) {
          throw new WithdrawalError('instant_unavailable',
            limit === 10
              ? 'Instant withdrawal unavailable for this amount. Use GHS 10.00 or standard withdrawal.'
              : `Instant withdrawal is available from GHS 10.00 up to GHS ${limit.toFixed(2)}.`,
            409);
        }
      }
      const owner = (await client.query('SELECT full_name FROM users WHERE id=$1 AND phone=$2',[user.id,user.phone])).rows[0];
      const recipient=await verifyReceiver(config,user.phone,owner?.full_name);
      if(!recipient.name)throw new WithdrawalError('receiver_check',recipient.message!,409);
    }
    const ref = instant ? randomUUID() : null;
    const journalId = await withdraw(client, user.id, "GHS", amountMajor, `withdraw:${user.id}:${idempotencyKey}`, "momo:" + user.phone);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO withdrawals (user_id, journal_id, amount, currency, phone,status,moolre_ref) VALUES ($1, $2, $3, 'GHS', $4,$5,$6) RETURNING id`,
      [user.id, journalId, amountMajor, user.phone,instant?'PAYING':'REQUESTED',ref]
    );
    await client.query("COMMIT");
    if (ref && config) {
      const id = rows[0]!.id;
      void reconcileMoolre(db, config, id, ref, user.phone, amountMajor, true).catch(()=>console.error('Payout awaiting status check',id));
      return {id,status:'paying'};
    }
    notifyPendingWithdrawal(db, user.id, amountMajor, user.phone); // emailed in the background; never blocks the request
    return rows[0]!;
  } catch (e) {
    await client.query("ROLLBACK");
    /* two copies of one request at once: the second returns the withdrawal the first one made */
    if (e instanceof Error && e.name === "IdempotencyError") {
      const prior = (await db.query<{ id: string }>(
        `SELECT w.id FROM withdrawals w JOIN ledger_journal j ON j.id = w.journal_id WHERE j.idempotency_key = $1 AND w.user_id = $2`,
        [`withdraw:${user.id}:${idempotencyKey}`, user.id])).rows[0];
      if (prior) return prior;
    }
    throw e;
  } finally {
    client.release();
  }
}

async function reconcileMoolre(db: Pool, config: NonNullable<ReturnType<typeof payoutConfig>>, id: string, ref: string, phone: string, amountMajor: number, initiate: boolean) {
  const result = await payout(config,ref,phone,initiate,amountMajor).catch(()=>null);
  if (result) await settleWithdrawal(db,id,result,'Moolre: '+result,'Moolre',['PAYING']);
  else await db.query(`UPDATE withdrawals SET updated_at=now(),gateway_note='Moolre: awaiting confirmation'
    WHERE id=$1 AND status='PAYING'`,[id]);
}

export async function checkPendingMoolre(db: Pool) {
  // Turning off new transfers must not strand holds for transfers already sent.
  const config = payoutConfig(true);
  if (!config) return;
  const {rows}=await db.query(`SELECT id,moolre_ref,phone,amount FROM withdrawals WHERE status='PAYING'
    AND moolre_ref IS NOT NULL AND updated_at < now()-interval '20 seconds' ORDER BY updated_at LIMIT 10`);
  await Promise.all(rows.map(w=>reconcileMoolre(db,config,w.id,w.moolre_ref,w.phone,Number(w.amount),false)));
}

export function startMoolreChecks(db: Pool) {
  if (!payoutConfig(true)) return;
  let busy=false;
  const check = async () => {
    if (busy) return;
    busy=true;
    try {
      await checkPendingMoolre(db);
    } catch { console.error('Moolre reconciliation failed'); } finally { busy=false; }
  };
  setInterval(check,30000).unref();
  void check();
}

export async function listWithdrawals(db: Pool, status?: string): Promise<WithdrawalRow[]> {
  const { rows } = await db.query<WithdrawalRow>(
    `SELECT w.*, u.username FROM withdrawals w JOIN users u ON u.id = w.user_id
      WHERE ($1::text IS NULL OR w.status = $1)
      ORDER BY w.created_at ${status === "REQUESTED" ? "ASC" : "DESC"}
      LIMIT 200`,
    [status ?? null]
  );
  return rows;
}

/**
 * Applies a final outcome once: only a REQUESTED or PAYING row moves, in the same transaction as the ledger.
 * Paid releases the hold to the gateway; declined returns the money to the player.
 */
export async function settleWithdrawal(
  db: Pool,
  id: string,
  outcome: "paid" | "declined",
  note: string | null,
  decidedBy?: string,
  /* which states may be settled: TheTeller's answers settle a PAYING row; an admin's rejection only a REQUESTED one */
  from: readonly ("REQUESTED" | "PAYING")[] = ["REQUESTED", "PAYING"]
): Promise<WithdrawalRow | null> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<WithdrawalRow>(
      `UPDATE withdrawals
          SET status = $2, gateway_note = COALESCE($3, gateway_note), decided_by = COALESCE($4, decided_by), updated_at = now()
        WHERE id = $1 AND status = ANY($5::text[])
        RETURNING *`,
      [id, outcome === "paid" ? "PAID" : "DECLINED", note, decidedBy ?? null, [...from]]
    );
    const w = rows[0];
    if (w) {
      const amount = Number(w.amount);
      if (outcome === "paid") await completeWithdrawal(client, w.currency, amount, `payout:${w.id}`, w.transaction_id ?? undefined);
      else await refundWithdrawal(client, w.user_id, w.currency, amount, `refund:${w.id}`, `Withdrawal not paid: ${note ?? "declined"}`.slice(0, 500));
    }
    await client.query("COMMIT");
    return w ?? null;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

/** An admin rejects a request that hasn't been sent: the player gets the money back. */
export async function rejectWithdrawal(db: Pool, id: string, reason: string, admin: string): Promise<WithdrawalRow> {
  const { rows } = await db.query<{ status: string; phone: string }>(`SELECT status, phone FROM withdrawals WHERE id = $1`, [id]);
  if (!rows[0]) throw new WithdrawalError("not_found", "No such withdrawal", 404);
  if (samePhone(rows[0].phone, admin)) throw new WithdrawalError("own_withdrawal", "Another admin has to decide your own withdrawal", 403);
  if (rows[0].status !== "REQUESTED") throw new WithdrawalError("already_decided", "Only a request that hasn't been sent can be rejected", 409);
  /* REQUESTED only: if another admin's Pay claimed it in the meantime (PAYING), this must not refund it as well */
  const settled = await settleWithdrawal(db, id, "declined", reason || "Rejected by an admin", admin, ["REQUESTED"]);
  if (!settled) throw new WithdrawalError("already_decided", "This withdrawal was already decided", 409);
  await logAction(db, admin, "withdrawal.reject", settled.user_id, { withdrawal: id, amount: Number(settled.amount), reason: reason || null });
  return settled;
}

/** The same mobile number, whatever its format (0241234567, +233241234567, 233 24 123 4567). */
const samePhone = (a: string | null | undefined, b: string | null | undefined) => {
  const tail = (p: string | null | undefined) => String(p ?? "").replace(/\D/g, "").slice(-9);
  return tail(a).length === 9 && tail(a) === tail(b);
};

/**
 * An admin approves: withdrawals are paid by hand, so this only marks the request approved (PAID). Nothing is sent to
 * TheTeller and no balance changes (the money left the player's balance when they asked). Only a REQUESTED row moves,
 * atomically, so two clicks (or an approve racing a reject) decide it once.
 */
export async function payWithdrawal(
  db: Pool,
  id: string,
  admin: string
): Promise<{ status: "PAID"; note: string }> {
  const owner = (await db.query<{ phone: string }>(`SELECT phone FROM withdrawals WHERE id = $1`, [id])).rows[0];
  if (!owner) throw new WithdrawalError("not_found", "No such withdrawal", 404);
  /* the main admin may approve their own withdrawal; it is marked as a self-approval in the records */
  const self = samePhone(owner.phone, admin);
  const note = self ? "Self-approved by the main admin (paid manually)" : "Approved by an admin (paid manually)";
  const w = await settleWithdrawal(db, id, "paid", note, admin, ["REQUESTED"]);
  if (!w) throw new WithdrawalError("already_decided", "This withdrawal isn't waiting for approval", 409);
  await logAction(db, admin, self ? "withdrawal.self_approve" : "withdrawal.approve", w.user_id, { withdrawal: id, amount: Number(w.amount), self_approved: self });
  return { status: "PAID", note };
}

/** Asks TheTeller about a payout that didn't get a final answer, and settles it once it has one. */
export async function recheckWithdrawal(
  db: Pool,
  config: TellerConfig,
  id: string
): Promise<{ status: string; note: string | null }> {
  const { rows } = await db.query<WithdrawalRow>(`SELECT * FROM withdrawals WHERE id = $1`, [id]);
  const w = rows[0];
  if (!w) throw new WithdrawalError("not_found", "No such withdrawal", 404);
  if (w.status !== "PAYING" || !w.transaction_id) return { status: w.status, note: w.gateway_note };
  let remote;
  try {
    remote = await checkTellerStatus(config, w.transaction_id);
  } catch (err) {
    /* a failed check is never a decline (TheTeller guide): the payout stays PAYING for the next check */
    const note = `Check failed: ${(err as Error).message}`.slice(0, 500);
    await db.query(`UPDATE withdrawals SET gateway_note = $2, updated_at = now() WHERE id = $1`, [id, note]);
    return { status: w.status, note };
  }
  const v = verdict(remote);
  const note = reasonText(remote.reason ?? remote.description) || null;
  if (v === "approved") await settleWithdrawal(db, id, "paid", note ?? "Paid by TheTeller");
  else if (v === "declined") await settleWithdrawal(db, id, "declined", note ?? "Declined by TheTeller");
  else if (note) await db.query(`UPDATE withdrawals SET gateway_note = $2, updated_at = now() WHERE id = $1`, [id, note]);
  const after = await db.query<{ status: string; gateway_note: string | null }>(
    `SELECT status, gateway_note FROM withdrawals WHERE id = $1`, [id]);
  return { status: after.rows[0]!.status, note: after.rows[0]!.gateway_note };
}
