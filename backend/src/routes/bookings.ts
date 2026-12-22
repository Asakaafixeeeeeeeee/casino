import { Router } from "express";
import { randomInt } from "node:crypto";
import type { Pool } from "pg";
import { authenticate } from "../middleware/authenticate.js";
import { liveModel } from "../services/liveModel.js";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
class BookingError extends Error {
  constructor(message:string, readonly status=409){ super(message); }
}
type Pick = {id:string; odds:number; fixture?:string; key?:string; name?:string; match?:string; score?:string};

export async function booking(db:Pool, request:{code:string}|{picks:Pick[]}) {
  const code = "code" in request ? request.code.trim().toUpperCase() : null;
  let picks:Pick[], createdAt;
  if(code !== null){
    if(!/^[A-Z0-9]{6}$/.test(code)) throw new BookingError("Enter a six-character booking code.",400);
    const saved=(await db.query("SELECT selections,created_at FROM sports_bookings WHERE code=$1",[code])).rows[0];
    if(!saved) throw new BookingError("Booking code not found. Check the code and try again.",404);
    picks=saved.selections;
    createdAt=saved.created_at;
    const ended=(await db.query("SELECT id FROM football_fixtures WHERE id=ANY($1::uuid[]) AND status='FINISHED'",[picks.map(p=>p.fixture)])).rows;
    const finished=picks.find(p=>ended.some(f=>f.id===p.fixture));
    if(finished) throw new BookingError(finished.match+" has ended. Try another booking code.",410);
  }else{
    picks="picks" in request ? request.picks : [];
  }
  if(!Array.isArray(picks)||!picks.length||picks.length>20||picks.some(p=>typeof p?.id!=="string"||!uuid.test(p.id)))
    throw new BookingError("Choose between 1 and 20 selections.",400);

  const {rows}=await db.query(`SELECT p.*, f.source, f.status, f.home_score, f.away_score, f.extra,
      sports_seconds(f) seconds, h.name AS home, a.name AS away
    FROM sports_prices p JOIN football_fixtures f ON f.id=p.fixture_id
    JOIN football_leagues l ON l.id=f.league_id
    JOIN football_teams h ON h.id=f.home_team_id JOIN football_teams a ON a.id=f.away_team_id
    JOIN football_settings s ON s.id=1
    WHERE p.id=ANY($1::uuid[]) AND p.visible AND NOT p.locked AND f.published AND l.enabled
      AND s.enabled AND s.wagering_enabled AND f.status IN ('SCHEDULED','LIVE','HALF_TIME')`,[picks.map(p=>p.id)]);
  const selections=picks.map(p=>{
    const line=rows.find(r=>r.id===p.id);
    if(!line) throw new BookingError("A game or market is unavailable. Try another booking code.");
    Object.assign(line,liveModel(line)(line));
    const {id,fixture_id:fixture,key,name}=line;
    const match=line.home+" v "+line.away;
    const odds=Number(line.odds);
    if(line.locked || (code ? fixture!==p.fixture||key!==p.key||name!==p.name||match!==p.match : odds!==p.odds))
      throw new BookingError("Market closed or selection changed. Reselect your picks.");
    const score=line.status==="SCHEDULED"?"":line.home_score+"–"+line.away_score;
    return {id,fixture,key,name,match,odds,score};
  });
  if(new Set(selections.map(s=>s.fixture)).size!==picks.length)
    throw new BookingError("Select only one market per game.",400);
  if(code) return {code,createdAt,selections,original:picks};
  for(let i=0;i<8;i++){
    const fresh=Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join("");
    const result=await db.query(`INSERT INTO sports_bookings(code,selections) VALUES($1,$2)
      ON CONFLICT DO NOTHING RETURNING created_at`,[fresh,JSON.stringify(selections)]);
    if(result.rows.length) return {code:fresh,createdAt:result.rows[0].created_at,selections,original:selections};
  }
  throw new BookingError("Please try booking again.",503);
}

export function bookingRouter(db:Pool){
  const router=Router();
  const handle:import("express").RequestHandler=async(req,res,next)=>{
    res.setHeader("Cache-Control","no-store");
    try {
      res.json(await booking(db,req.method==="GET"?{code:String(req.params.code)}:{picks:req.body?.picks}));
    } catch(e){
      if(e instanceof BookingError) res.status(e.status).json({message:e.message});
      else next(e);
    }
  };
  router.post("/",authenticate,handle);
  router.get("/:code",handle);
  return router;
}
