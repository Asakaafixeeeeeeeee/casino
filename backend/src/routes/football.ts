import {practiceList,scoreCentre} from "../services/scoreCentre.js";
import {clubCrest} from "../services/clubCrests.js";
import {bookingRouter} from "./bookings.js";
import { authenticate,requireUser } from "../middleware/authenticate.js";
import { placeSports,sportsTickets,acknowledge,cashOut } from "../services/sportsBets.js";
import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import type { Pool } from "pg";
import { customFootballTeamLogo, footballPage } from "../services/football.js";

export function footballRouter(db: Pool): Router {
  const router = Router();
  router.get("/scores",async (_req,res,next)=>{
    try{
      const board=await scoreCentre(db,true);
      res.setHeader("Cache-Control","public, max-age=5");
      res.json(board);
    }catch(error){next(error);}
  });
  router.get("/crests/:id.svg",(req,res)=>{
    const svg=clubCrest(Number(req.params.id));
    if(!svg){res.sendStatus(404);return;}
    res.setHeader("Cache-Control","public,max-age=604800");
    res.setHeader("Cross-Origin-Resource-Policy","cross-origin");
    res.type("image/svg+xml").send(svg);
  });
  router.use("/bookings",bookingRouter(db));
  router.get("/teams/:id/logo", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const logo = await customFootballTeamLogo(db, String(req.params.id));
      if (!logo) { res.status(404).end(); return; }
      res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.type(logo.contentType).send(logo.bytes);
    } catch (error) {
      next(error);
    }
  });
  router.get("/", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      const board=await footballPage(db);
      res.json({...board,fixtures:board.enabled?[...board.fixtures,...await practiceList(db)]:[]});
    } catch (error) {
      next(error);
    }
  });
  router.get("/bets/wins",authenticate,async(req,res,next)=>{
    try{
      res.setHeader("Cache-Control","private, no-store");
      const {rows}=await db.query(
        "SELECT id,payout FROM sports_slips WHERE user_id=$1 AND status='WIN' AND acknowledged IS NULL ORDER BY settled_at DESC,id LIMIT 1",
        [requireUser(req).id]);
      res.json({win:rows[0]??null});
    }catch(e){next(e);}
  });
  router.get("/bets",authenticate,async(req,res,next)=>{
    try{res.setHeader("Cache-Control","no-store");res.json(await sportsTickets(db,requireUser(req).id));}catch(e){next(e);}
  });
  router.post("/bets",authenticate,async(req,res,next)=>{
    try{res.json(await placeSports(db,requireUser(req).id,req.body??{}));}catch(e){next(e);}
  });
  router.post("/bets/:id/ack",authenticate,async(req,res,next)=>{
    try{res.json(await acknowledge(db,requireUser(req).id,String(req.params.id)));}catch(e){next(e);}
  });
  router.post("/bets/:id/cashout",authenticate,async(req,res,next)=>{
    try{res.json(await cashOut(db,requireUser(req).id,String(req.params.id),Number(req.body?.amount)));}catch(e){next(e);}
  });
  return router;
}
