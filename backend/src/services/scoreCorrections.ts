import type {Pool,PoolClient} from "pg";
import {randomUUID} from "node:crypto";
import {AdminError} from "./admin.js";
import {transaction} from "./sportsFeed.js";
import {grade} from "./sportsMarkets.js";
import {returns} from "./sportsBets.js";
import {postMovement,SystemAccount} from "./balanceService.js";

function check(ok:unknown,message:string):asserts ok{
  if(!ok)throw new AdminError("score_review",message,409);
}
const teams=" JOIN football_teams h ON h.id=f.home_team_id JOIN football_teams a ON a.id=f.away_team_id ";
const eligible="f.status='FINISHED' AND f.source='custom' AND f.home_score IS NOT NULL AND f.away_score IS NOT NULL";
const cents=(v:unknown)=>Math.round(Number(v)*100);
async function resettle(c:PoolClient,r:any){
  const tickets=await c.query(`SELECT s.* FROM sports_slips s WHERE s.status<>'CASHED_OUT' AND EXISTS
    (SELECT 1 FROM sports_legs b JOIN football_markets m ON m.id=b.line WHERE b.slip=s.id AND m.fixture_id=$1)
    ORDER BY s.id FOR UPDATE`,[r.fixture]);
  for(const s of tickets.rows){
    const legs=(await c.query(`SELECT b.line,b.odds,b.result prior,m.fixture_id,m.market_key,m.selection,m.result,
      f.home_score,f.away_score,f.ht_home,f.ht_away,f.status,f.source,
      (SELECT coalesce(json_agg(e ORDER BY e.id),'[]') FROM sports_events e WHERE e.fixture_id=f.id) events
      FROM sports_legs b JOIN football_markets m ON m.id=b.line JOIN football_fixtures f ON f.id=m.fixture_id
      WHERE b.slip=$1 ORDER BY b.line`,[s.id])).rows;
    const results=legs.map(l=>grade(l,l.events));
    const lost=results.includes("LOSS"),open=!lost&&results.includes(null);
    const payout=open?null:lost?0:returns(Number(s.stake),legs.map((l,i)=>{
      const v=results[i];
      return v==="VOID"?1:v==="HALF_LOSS"?0.5:v==="HALF_WIN"?(1+Number(l.odds))/2:Number(l.odds);
    }));
    const status=open?"OPEN":results.every(v=>v==="VOID")?"VOID":Number(payout)>Number(s.stake)?"WIN":"LOST";
    const previous=(await c.query("SELECT max(paid_total) paid FROM score_correction_tickets WHERE slip=$1",[s.id])).rows[0];
    const paid=Math.max(cents(previous.paid),cents(s.payout));
    check(!open||paid===0,"A paid ticket still has unsettled legs. Review after all matches finish.");
    const credit=Math.max(0,cents(payout)-paid)/100,excess=Math.max(0,paid-cents(payout))/100;
    const before={status:s.status,payout:s.payout,settled_at:s.settled_at,legs:legs.map(l=>[l.line,l.prior])};
    const after={status,payout,legs:legs.map((l,i)=>[l.line,results[i]])};
    await c.query("INSERT INTO score_correction_tickets(correction,slip,before_state,after_state,credited,paid_total,excess) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [r.id,s.id,before,after,credit,paid/100+credit,excess]);
    for(const [i,l] of legs.entries())if(l.prior!==results[i])
      await c.query("UPDATE sports_legs SET result=$1 WHERE slip=$2 AND line=$3",[results[i],s.id,l.line]);
    if(status!==s.status||cents(payout)!==cents(s.payout)){
      await c.query(`UPDATE sports_slips SET status=$2,payout=$3,settled_at=CASE WHEN $2='OPEN' THEN NULL ELSE now() END,
        acknowledged=CASE WHEN $2='WIN' THEN NULL ELSE acknowledged END WHERE id=$1`,[s.id,status,payout]);
    }
    if(credit>0)await postMovement(c,{
      idempotencyKey:"score-correction:"+r.id+":"+s.id,entryType:"BET_SETTLED",description:"Football score correction "+s.id,
      legs:[{userId:s.user_id,currencyCode:"GHS",direction:"CREDIT",amountMajor:credit},
        {userId:null,systemAccount:SystemAccount.House,currencyCode:"GHS",direction:"DEBIT",amountMajor:credit}]
    });
    const notice=randomUUID();
    const message="Score corrected for "+r.home+" v "+r.away+" from "+r.old_home+"-"+r.old_away+" to "+r.new_home+"-"+r.new_away+
      ". Ticket "+s.id+" is "+status+". "+(credit?"GHS "+credit.toFixed(2)+" credited.":"No balance change.");
    await c.query("INSERT INTO player_notices(id,message,destination) VALUES($1,$2,'history')",[notice,message]);
    await c.query("INSERT INTO player_notice_inbox(user_id,notice_id) VALUES($1,$2)",[s.user_id,notice]);
  }
  return tickets.rows.length;
}

export async function scoreReview(db:Pool,admin:string,b?:Record<string,any>){
  if(!b){
    const games=await db.query("SELECT f.id,h.name home,a.name away,f.home_score,f.away_score,f.starts_at FROM football_fixtures f"+teams+"WHERE "+eligible+" ORDER BY f.starts_at DESC");
    const reviews=await db.query(`SELECT r.*,h.name home,a.name away,f.starts_at,r.proposer<>$1 can_review,
      (SELECT count(*) FROM score_correction_tickets t WHERE t.correction=r.id) tickets,
      (SELECT sum(credited) FROM score_correction_tickets t WHERE t.correction=r.id) credits,
      (SELECT sum(excess) FROM score_correction_tickets t WHERE t.correction=r.id) excess
      FROM score_corrections r JOIN football_fixtures f ON f.id=r.fixture`+teams+"ORDER BY (r.state='PENDING') DESC,r.created_at DESC",[admin]);
    return {games:games.rows,reviews:reviews.rows};
  }
  check(typeof b.id==="string"&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(b.id),"Select a valid match or review.");
  const reason=String(b.reason??"").trim();
  check(reason.length>=10&&reason.length<=500,"Give a reason in 10 to 500 characters.");
  return transaction(db,async c=>{
    if(b.action==="propose"){
      const f=(await c.query("SELECT f.* FROM football_fixtures f WHERE f.id=$1 AND "+eligible+" FOR UPDATE",[b.id])).rows[0];
      check(f&&f.home_score===b.oldHome&&f.away_score===b.oldAway,"Score changed. Refresh this match.");
      check([b.home,b.away].every(n=>Number.isInteger(n)&&n>=0&&n<=99)&&
        (b.home!==f.home_score||b.away!==f.away_score),"Enter a different final score.");
      check(b.home>=Number(f.ht_home??0)&&b.away>=Number(f.ht_away??0),"Final goals cannot be below the recorded half-time score.");
      check(typeof b.evidence==="string"&&b.evidence.length<=1000&&URL.canParse(b.evidence)&&new URL(b.evidence).protocol==="https:","Provide an HTTPS link to the official result.");
      const inserted=await c.query(`INSERT INTO score_corrections(fixture,old_home,old_away,new_home,new_away,reason,evidence,proposer)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,[f.id,f.home_score,f.away_score,b.home,b.away,reason,b.evidence,admin]);
      check(inserted.rowCount,"This match already has a pending review.");
      return {id:inserted.rows[0].id};
    }
    check(b.action==="approve"||b.action==="reject","Invalid decision.");
    const r=(await c.query("SELECT r.*,h.name home,a.name away FROM score_corrections r JOIN football_fixtures f ON f.id=r.fixture"+teams+
      "WHERE r.id=$1 AND r.state='PENDING' FOR UPDATE OF r,f",[b.id])).rows[0];
    check(r,"Review already decided or missing.");
    check(admin!==r.proposer,"A different admin must review this correction.");
    let tickets=0;
    if(b.action==="approve"){
      check(b.verified===true,"Verify the official result first.");
      const changed=await c.query("UPDATE football_fixtures f SET home_score=$1,away_score=$2,updated_at=now() WHERE id=$3 AND home_score=$4 AND away_score=$5 AND coalesce(ht_home,0)<=$1 AND coalesce(ht_away,0)<=$2 AND "+eligible,
        [r.new_home,r.new_away,r.fixture,r.old_home,r.old_away]);
      check(changed.rowCount,"Result changed. Reject this request and review the current score.");
      tickets=await resettle(c,r);
    }
    await c.query("UPDATE score_corrections SET state=$1,reviewer=$2,decision_note=$3,decided_at=now() WHERE id=$4",
      [b.action==="approve"?"APPROVED":"REJECTED",admin,reason,r.id]);
    return {tickets};
  });
}
