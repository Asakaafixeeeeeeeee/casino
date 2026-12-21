import { logAction } from "./admin.js";
import { randomUUID } from 'node:crypto';
import { matchesReceiver, payout, payoutConfig } from './moolre.js';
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

/** The withdraw page's current eligibility, play-through hold, and post-first-win deposit requirement. */
export async function withdrawalView(db: Pool, userId: string, exemptDepositRequirement = false) {
  const base = await withdrawableOf(db, userId);
  const rules = await getMoneyRules(db);
  const pt = await playthroughOf(db, userId, rules);
  const depositProgress = await withdrawalDepositProgress(db, userId, rules);
  const first = !!payoutConfig() && !(await db.query(`SELECT 1 FROM withdrawals WHERE user_id=$1
    AND status IN ('PAID','PAYING','REQUESTED') LIMIT 1`, [userId])).rows.length;
  return {
    first_instant: first,
    ...base,
    withdrawable: (exemptDepositRequirement || depositProgress.eligible)
      ? Math.max(0, Math.round(Math.min(base.withdrawable, pt.withdrawable_by_rule) * 100) / 100)
      : 0,
    winnings: base.withdrawable,
    held: pt.held,
    to_bet: pt.to_bet,
    playthrough: {
      enabled: pt.enabled, multiple: pt.multiple, deposits: pt.deposits, staked: pt.staked,
      message: pt.held > 0 ? playthroughMessage(rules, pt) : null,
    },
    deposit_requirement: {
      enabled: rules.withdrawal_deposit_rule_enabled,
      triggered: depositProgress.triggered,
      show_notice: !exemptDepositRequirement && depositProgress.show_notice,
      eligible: exemptDepositRequirement || depositProgress.eligible,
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
  if (!Number.isFinite(amountMajor) || Math.round(amountMajor*100)/100 !== amountMajor ||
      !idempotencyKey || idempotencyKey === 'undefined' || idempotencyKey.length > 128) {
    throw new WithdrawalError('invalid_request', 'Check the amount and request ID.');
  }
  if (!networkForPhone(user.phone)) {
    throw new WithdrawalError("unsupported_number", "Withdrawals go to your registered number, which must be MTN, Telecel or AirtelTigo.");
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    /* the play-through rule (Admin -> Betting & withdrawal settings), when on: deposited money not yet bet is held, and
       a request over the rest is refused with the admin's message. It never holds winnings (capped by the deposited
       part of the balance) and never deducts anything. Checked first so the player reads why and how much is left to bet. */
    const { withdrawable } = await withdrawableOf(client, user.id, true);
    const prior = (await client.query(`SELECT w.id,w.amount,w.status,w.moolre_ref FROM withdrawals w
      JOIN ledger_journal j ON j.id=w.journal_id WHERE w.user_id=$1 AND j.idempotency_key=$2`,
      [user.id, `withdraw:${user.id}:${idempotencyKey}`])).rows[0];
    if (prior) {
      if (Number(prior.amount)!==amountMajor || !!prior.moolre_ref!==instant)
        throw new WithdrawalError('request_changed','Request ID already used.',409);
      await client.query('COMMIT');
      return {id:prior.id,status:prior.status.toLowerCase()};
    }
    const rules = await getMoneyRules(client);
    const depositProgress = await withdrawalDepositProgress(client, user.id, rules);
    if (!exemptDepositRequirement && !depositProgress.eligible) {
      throw new WithdrawalError("deposits_required", depositProgress.message ?? "Complete the required qualifying deposits before withdrawing.", 403);
    }
    if (rules.withdraw_rule_enabled) {
      const pt = await playthroughOf(client, user.id, rules);
      if (pt.held > 0 && amountMajor > pt.withdrawable_by_rule + 1e-9) {
        throw new WithdrawalError("playthrough_required", playthroughMessage(rules, pt), 403);
      }
    }
    /* only winnings can be withdrawn; deposited money stays in the balance until it's used for betting */
    if (amountMajor > withdrawable) {
      throw new WithdrawalError("winnings_only",
        `Only winnings can be withdrawn. You can withdraw up to GHS ${withdrawable.toFixed(2)}; ` +
        `deposited money stays in your balance for betting.`, 403);
    }
    /* the client's key is namespaced to the player: on its own it shared the ledger's key space with the server's
       settlement keys, so a player could take "win:live:<their bet id>" and stall a whole round's settlement */
    const config = instant ? payoutConfig() : null;
    if (instant) {
      if (!config || amountMajor !== 10 || (await client.query(`SELECT 1 FROM withdrawals WHERE user_id=$1
        AND status IN ('PAID','PAYING','REQUESTED') LIMIT 1`, [user.id])).rows.length)
        throw new WithdrawalError('instant_unavailable','First instant withdrawal unavailable. Use manual review.',409);
      const owner = (await client.query('SELECT full_name FROM users WHERE id=$1 AND phone=$2',[user.id,user.phone])).rows[0];
      if (!owner || !await matchesReceiver(config,user.phone,owner.full_name).catch(()=>false))
        throw new WithdrawalError('receiver_check','Unable to confirm the registered wallet. Use manual review.',409);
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
      void reconcileMoolre(db, config, id, ref, user.phone, true).catch(()=>console.error('Payout awaiting status check',id));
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

async function reconcileMoolre(db: Pool, config: NonNullable<ReturnType<typeof payoutConfig>>, id: string, ref: string, phone: string, initiate: boolean) {
  const result = await payout(config,ref,phone,initiate).catch(()=>null);
  if (result) await settleWithdrawal(db,id,result,'Moolre: '+result,'Moolre',['PAYING']);
  else await db.query(`UPDATE withdrawals SET updated_at=now(),gateway_note='Moolre: awaiting confirmation'
    WHERE id=$1 AND status='PAYING'`,[id]);
}

export async function checkPendingMoolre(db: Pool) {
  // Turning off new transfers must not strand holds for transfers already sent.
  const config = payoutConfig(true);
  if (!config) return;
  const {rows}=await db.query(`SELECT id,moolre_ref,phone FROM withdrawals WHERE status='PAYING'
    AND moolre_ref IS NOT NULL AND updated_at < now()-interval '20 seconds' ORDER BY updated_at LIMIT 10`);
  await Promise.all(rows.map(w=>reconcileMoolre(db,config,w.id,w.moolre_ref,w.phone,false)));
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
