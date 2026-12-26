import {blockedReason,playerControls,claimNotice} from "../services/playerControls.js";
// src/routes/balances.ts
//
// GET /api/user/balances
//
// Returns the user's full balance view:
//   - primary:   the fiat balance in the currency frozen at registration
//   - otherAccounts:  every crypto (and any extra fiat) sub-balance
//   - loyaltyPoints:  the [AppName] Points balance
//
// The numbers come from `user_balances`, a cache of the ledger. Balances are
// written by the balance service inside the same transaction as the ledger
// entry, so a read here always reflects committed money within its isolation
// level. The response is read-only and never blocks. Money only enters through a
// TheTeller deposit confirmed server-side (routes/payments.ts) and only leaves
// through an admin-approved withdrawal; there is deliberately no endpoint that
// credits a balance directly or moves money between players.

import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import type { Pool } from "pg";
import { getUserBalances } from "../services/balanceService.js";
import { isAdmin, requireUser } from "../middleware/authenticate.js";
import { correctionHistory } from "../services/scoreCorrections.js";
import { FeedbackError, listTransactions, setWithdrawalHidden, saveFeedback } from "../services/accountActivity.js";
import { requestWithdrawal, saveWithdrawalMode, withdrawalSettingsView, withdrawalView, WithdrawalError } from "../services/withdrawals.js";
import { getLimits, LimitError, selfExclude, setLimits } from "../services/responsibleGaming.js";
import { convert } from "../services/conversions.js";
import { createHmac } from "node:crypto";
import { payoutConfig, verifyReceiver } from "../services/moolre.js";
import { dismissReview, publishedReviews, reviewPrompt, ReviewError, submitReview } from "../services/reviews.js";
import { FxError, quoteConversion } from "../services/fxRates.js";

export function balancesRouter(db: Pool): Router {
  const r = Router();
  r.get("/controls",async(req,res,next)=>{
    try{res.setHeader("Cache-Control","no-store");res.json(await playerControls(db,requireUser(req).id));}catch(e){next(e);}
  });
  r.post("/controls/claim",async(req,res,next)=>{
    try{res.json(await claimNotice(db,requireUser(req).id,String(req.body?.id)));}catch(e){next(e);}
  });
  r.post("/withdraw/verify-name", async(req:Request,res:Response,next:NextFunction)=>{
    try {
      const user = requireUser(req);
      res.setHeader("Cache-Control","private, no-store");
      const name = String(req.body?.full_name || "").normalize("NFC").replace(/\s+/g," ").trim();
      if (!name.includes(" ") || name.length > 60) {
        res.status(400).json({message:"Enter your full registered MoMo name."}); return;
      }
      const config = payoutConfig(), secret = process.env.ACCOUNTS_INTERNAL_SECRET;
      if (!config || !secret || secret.length < 16) {
        res.status(503).json({message:"Name verification is unavailable."}); return;
      }
      const replacement=req.body?.new_phone;
      if(replacement!==undefined){
        if(typeof replacement!=="string"||!/^0[25]\d{8}$/.test(replacement)||replacement===user.phone||
           isAdmin(user)||isAdmin({...user,phone:replacement})){
          res.status(400).json({message:"Use a different Ghana mobile number. Admin numbers cannot be changed here."});return;
        }
        const pending=await db.query("SELECT 1 FROM withdrawals WHERE user_id=$1 AND status IN ('REQUESTED','PAYING') LIMIT 1",[user.id]);
        if(pending.rowCount){res.status(409).json({message:"Wait for your pending withdrawal to finish first."});return;}
      }
      const result = await verifyReceiver(config,user.phone,name);
      if ("error" in result) { res.status(409).json({message:result.message}); return; }
      if(replacement!==undefined){
        const nextWallet=await verifyReceiver(config,replacement,name);
        if("error" in nextWallet){res.status(409).json({message:"New number: "+nextWallet.message});return;}
        const expires=Date.now()+120000;
        const proof=createHmac("sha256",secret).update(JSON.stringify(["momo-phone-v1",user.accountId,user.phone,replacement,name,expires])).digest("hex");
        res.json({proof,expires});return;
      }
      const expires = Date.now()+120000;
      const proof = createHmac("sha256",secret)
        .update(JSON.stringify(["momo-full-name-v1",user.accountId,user.phone,name,expires])).digest("hex");
      res.json({proof,expires});
    } catch(error) { next(error); }
  });
  const checkedAt=new Map<string,number>();
  r.get("/withdraw/recipient", async(req:Request,res:Response,next:NextFunction)=>{
    try {
      const user=requireUser(req);
      res.setHeader("Cache-Control","private, no-store");
      const now=Date.now();
      for(const [id,time] of checkedAt) if(now-time>=10000)checkedAt.delete(id);
      if(checkedAt.has(user.id)){
        res.status(429).json({message:"Wait 10 seconds before checking again."});return;
      }
      checkedAt.set(user.id,now);
      const owner=(await db.query("SELECT full_name FROM users WHERE id=$1 AND phone=$2",[user.id,user.phone])).rows[0];
      if(!owner){res.status(409).json({message:"Sign in again to refresh your wallet details."});return;}
      const config=payoutConfig();
      if(!config){res.json({phone:user.phone,message:"Wallet verification is unavailable."});return;}
      const result=await verifyReceiver(config,user.phone,owner.full_name);
      res.json({phone:user.phone,...result});
    }catch(error){next(error);}
  });

  /* ------------------------------------------------------------------- */
  /* GET /api/user/balances                                              */
  /* ------------------------------------------------------------------- */
  r.get("/avatar",async(req,res,next)=>{
    try{
      const {id}=requireUser(req);
      const result=await db.query("SELECT avatar_index FROM users WHERE id=$1",[id]);
      res.setHeader("Cache-Control","private, no-store");
      res.json({avatar:result.rows[0]?.avatar_index??20});
    }catch(error){next(error);}
  });
  r.post("/avatar",async(req,res,next)=>{
    try{
      const {id}=requireUser(req);
      const avatar=req.body?.avatar;
      if(!Number.isInteger(avatar)||avatar<0||avatar>=24){
        res.status(400).json({message:"Choose an avatar from the gallery."});return;
      }
      const result=await db.query("UPDATE users SET avatar_index=$2 WHERE id=$1 RETURNING avatar_index",[id,avatar]);
      if(!result.rowCount){res.sendStatus(404);return;}
      res.json({avatar:result.rows[0].avatar_index});
    }catch(error){next(error);}
  });

  r.get("/balances", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const client = await db.connect();
      try {
        const view = await getUserBalances(client, user.id);
        res.json({
          // Echo the country + symbol together so the UI can label the primary
          // balance without a second round-trip.
          country: {
            code: view.country,
            currency: {
              code: view.primary.currencyCode,
              symbol: view.primary.symbol,
              name: view.primary.name,
            },
          },
          primary: view.primary,
          otherAccounts: view.otherAccounts,
          loyaltyPoints: view.loyaltyPoints,
        });
      } finally {
        client.release();
      }
    } catch (e) {
      next(e);
    }
  });

  /* ------------------------------------------------------------------- */
  /* POST /api/user/withdraw                                             */
  /* Body: { amount, idempotency_key }. Paid only to the registered      */
  /* number, after an admin approves it.                                 */
  /* ------------------------------------------------------------------- */
  /* GET /api/user/withdraw/available: how much can be withdrawn (winnings only) out of the whole balance */
  r.get("/withdraw/available", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      res.setHeader("Cache-Control", "no-store");
      res.json(await withdrawalView(db, user.id, isAdmin(user)));
    } catch (e) {
      next(e);
    }
  });

  r.get("/withdraw/settings", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      res.setHeader("Cache-Control", "no-store");
      res.json(await withdrawalSettingsView(db, user.id));
    } catch (e) {
      next(e);
    }
  });

  r.post("/withdraw/settings", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      res.json(await saveWithdrawalMode(db, user.id, (req.body as { withdraw_mode?: unknown } | undefined)?.withdraw_mode));
    } catch (e) {
      if (e instanceof WithdrawalError) {
        res.status(e.status).json({ error: e.code, message: e.message });
        return;
      }
      next(e);
    }
  });

  r.post("/withdraw", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const reason=await blockedReason(db,user.id,"withdraw");
      if(reason){res.status(403).json({error:"withdraw_locked",message:reason});return;}
      const { amount, idempotency_key } = req.body as { amount?: unknown; idempotency_key?: unknown };
      const amt = typeof amount === 'number' || (typeof amount === 'string' && /^\d+(?:\.\d{1,2})?$/.test(amount)) ? Number(amount) : NaN;
      if (!Number.isFinite(amt) || amt <= 0 || Math.round(amt * 100) / 100 !== amt ||
          (req.body.instant !== undefined && typeof req.body.instant !== 'boolean')) {
        res.status(400).json({ error: "invalid_amount", message: "Enter an amount" });
        return;
      }
      const w = await requestWithdrawal(db, user, amt, typeof idempotency_key === 'string' ? idempotency_key : '', isAdmin(user), req.body?.instant === true);
      res.status(201).json({ status: w.status ?? "requested", id: w.id, amount: amt, phone: user.phone });
    } catch (e) {
      if (e instanceof WithdrawalError) {
        res.status(e.status).json({ error: e.code, message: e.message });
        return;
      }
      if (e instanceof Error && e.name === "InsufficientFundsError") {
        res.status(409).json({ error: "insufficient_funds", message: "That's more than your balance (or below the minimum withdrawal)." });
        return;
      }
      next(e);
    }
  });

  /* ------------------------------------------------------------------- */
  /* Withdrawal reviews: after an admin approves a withdrawal, the player */
  /* is asked to rate it. One prompt per withdrawal.                      */
  /* ------------------------------------------------------------------- */
  const reviewErr = (e: unknown, res: Response) => {
    if (e instanceof ReviewError) { res.status(e.status).json({ error: e.code, message: e.message }); return true; }
    return false;
  };
  r.get("/withdraw/review-prompt", async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      res.json({ prompt: await reviewPrompt(db, requireUser(req).id) });
    } catch (e) { next(e); }
  });
  r.post("/withdraw/:id/review", async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await submitReview(db, requireUser(req).id, String(req.params.id), req.body ?? {}));
    } catch (e) { if (!reviewErr(e, res)) next(e); }
  });
  r.post("/withdraw/:id/review/dismiss", async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await dismissReview(db, requireUser(req).id, String(req.params.id)));
    } catch (e) { if (!reviewErr(e, res)) next(e); }
  });
  /* published reviews shown in the profile's reviews section */
  r.get("/reviews/published", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      res.json(await publishedReviews(db));
    } catch (e) { next(e); }
  });

  /* ------------------------------------------------------------------- */
  /* Converting between the player's own accounts (GHS <-> crypto).      */
  /* GET  /api/user/convert/quote?from=GHS&to=BTC&amount=50               */
  /* POST /api/user/convert  { from, to, amount, idempotency_key }        */
  /* Money stays with the same player; the FX desk is the counterparty.  */
  /* ------------------------------------------------------------------- */
  const fxErr = (e: unknown, res: Response) => {
    if (e instanceof FxError) {
      res.status(e.status).json({ error: e.code, message: e.message });
      return true;
    }
    return false;
  };
  r.get("/convert/quote", async (req: Request, res: Response, next: NextFunction) => {
    try {
      requireUser(req);
      res.setHeader("Cache-Control", "no-store");
      res.json(await quoteConversion(db, req.query.from, req.query.to, req.query.amount));
    } catch (e) {
      if (!fxErr(e, res)) next(e);
    }
  });
  r.post("/convert", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const out = await convert(db, user.id, (req.body ?? {}) as Record<string, unknown>);
      res.status(201).json({ status: "converted", journal_id: out.journalId, quote: out.quote, primary: out.balances.primary, otherAccounts: out.balances.otherAccounts, loyaltyPoints: out.balances.loyaltyPoints });
    } catch (e) {
      if (!fxErr(e, res)) next(e);
    }
  });

  /* Responsible gambling: deposit limits and breaks */
  const limitErr = (e: unknown, res: Response) => {
    if (e instanceof LimitError) {
      res.status(e.status).json({ error: e.code, message: e.message });
      return true;
    }
    return false;
  };
  r.get("/limits", async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      res.json(await getLimits(db, requireUser(req).id));
    } catch (e) {
      next(e);
    }
  });
  r.post("/limits", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      res.json(await setLimits(db, requireUser(req).id, Object.fromEntries(
        (["daily", "weekly", "monthly"] as const).filter((p) => p in body).map((p) => [p, body[p]]))));
    } catch (e) {
      if (!limitErr(e, res)) next(e);
    }
  });
  r.post("/self-exclusion", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      const view = await selfExclude(db, user.id, (req.body as { days?: unknown })?.days);
      console.log("[limits] %s started a break until %s", user.id, view.excludedUntil?.toISOString());
      res.json(view);
    } catch (e) {
      if (!limitErr(e, res)) next(e);
    }
  });

  r.post("/transactions/visibility", async (req, res, next) => {
    try {
      const ok = await setWithdrawalHidden(db, requireUser(req).id, req.body?.ref, req.body?.hidden);
      if (!ok) { res.status(404).json({message:"Completed withdrawal unavailable."}); return; }
      res.json({ok:true});
    } catch (e) { next(e); }
  });

  /* GET /api/user/transactions — deposits and withdrawal requests, newest first */
  r.get("/transactions", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      res.setHeader("Cache-Control", "no-store");
      const hidden=req.query.hidden==="1";
      const transactions=await listTransactions(db,user.id,100,hidden);
      const corrections=!hidden&&req.query.scores==="1"?await correctionHistory(db,user.id):undefined;
      res.json({transactions,corrections});
    } catch (e) {
      next(e);
    }
  });

  /* POST /api/user/feedback — { kind: "rating" | "idea", rating?, message?, idempotency_key } */
  r.post("/feedback", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = requireUser(req);
      await saveFeedback(db, user.id, req.body ?? {});
      res.status(201).json({ status: "received" });
    } catch (e) {
      if (e instanceof FeedbackError) {
        res.status(e.status).json({ error: e.code, message: e.message });
        return;
      }
      next(e);
    }
  });

  return r;
}
