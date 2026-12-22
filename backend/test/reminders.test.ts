import test from "node:test";
import assert from "node:assert/strict";
import webpush from "web-push";
import {setupWalletDb} from "./helpers/walletDb.js";
import {initPush,pushPublicKey,savePushSubscription} from "../src/services/push.js";
import {runReminders,reminder,casinoAdvert} from "../src/services/reminders.js";
import {syncFeed} from "../src/services/sportsFeed.js";
import {clearGameControlsCache} from "../src/games/availability.js";

test("push registration, opt-in, daily limit, quiet hours and exclusion",async t=>{
  const {db,userId}=await setupWalletDb();
  const urls=new Set<string>();
  for(let day=1;day<=5;day++){
    const ad=await casinoAdvert(db,new Date(Date.UTC(2030,0,day,12)));
    assert.ok(ad);
    urls.add(ad.url);
  }
  assert.equal(urls.size,5);
  assert.equal(await casinoAdvert(db,new Date("2030-01-01T21:00:00Z")),null);
  await db.query("INSERT INTO game_settings(game,paused) VALUES ('volta-mines',true) ON CONFLICT(game) DO UPDATE SET paused=true");
  clearGameControlsCache();
  for(let day=1;day<=5;day++){
    assert.notEqual((await casinoAdvert(db,new Date(Date.UTC(2030,0,day,12))))?.url,"/mines.html");
  }
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  process.env.ACCOUNTS_INTERNAL_SECRET="testing-push-storage-only";
  await initPush(db);
  const key=pushPublicKey();
  await initPush(db);
  assert.ok(key);assert.equal(key,pushPublicKey());
  const sent:string[]=[];
  t.mock.method(webpush,"sendNotification",async (_s:unknown,payload:string)=>{sent.push(JSON.parse(payload).tag);});
  const sub={endpoint:"https://web.push.apple.com/test",keys:{p256dh:"test",auth:"test"},sports:true};
  assert.equal(await savePushSubscription(db,userId,sub),true);
  const when=new Date("2030-01-01T18:20:00Z");
  await runReminders(db,when);
  assert.deepEqual(sent,["sports-confirmation"]);
  assert.equal(await savePushSubscription(db,userId,{...sub,promotions:true}),true);
  await runReminders(db,new Date("2030-01-01T08:59:00Z"));
  await runReminders(db,new Date("2030-01-01T21:00:00Z"));
  assert.equal(sent.length,2);
  await runReminders(db,when);
  await runReminders(db,when);
  assert.deepEqual(sent,["sports-confirmation","sports-confirmation","daily-reminder"]);
  await db.query("INSERT INTO player_limits(user_id,excluded_until) VALUES($1,'2032-01-01') ON CONFLICT(user_id) DO UPDATE SET excluded_until=excluded.excluded_until",[userId]);
  await runReminders(db,new Date("2030-01-02T18:30:00Z"));
  assert.equal(sent.length,3);
  await db.query("DELETE FROM player_limits WHERE user_id=$1",[userId]);
  await runReminders(db,new Date("2030-01-03T12:00:00Z"),true);
  await runReminders(db,new Date("2030-01-04T12:00:00Z"),true);
  assert.equal(sent.length,4);
  assert.deepEqual((await db.query("SELECT claimed,accepted,done FROM casino_preview_receipt")).rows,[{claimed:1,accepted:1,done:true}]);
  assert.equal(await reminder(db,new Date("2030-01-01T09:00:00Z")),null);
  await db.query("UPDATE football_settings SET enabled=true,wagering_enabled=true");
  const kickoff=new Date("2040-01-01T12:00:00Z");
  const event=(id:number,home:string,away:string,minutes:number)=>({
    eventId:id,homeTeamName:home,awayTeamName:away,tournament:{id:1,name:"League"},
    startTime:kickoff.getTime()+minutes*60000,
    markets:[{name:"1X2",status:1,outcomes:[{name:"1",odds:2,active:1}]}]});
  await syncFeed(db,{events:[event(1,"Stars","Lions",15),event(2,"City","Rovers",30)]},"PENDING");
  assert.match((await reminder(db,kickoff))!.body,/Stars vs Lions.*12:15/);
  await db.query("UPDATE football_markets SET locked=true WHERE fixture_id IN (SELECT id FROM football_fixtures WHERE provider_id='1')");
  assert.match((await reminder(db,kickoff))!.body,/City vs Rovers/);
  await db.query("UPDATE football_markets SET locked=true");
  assert.equal(await reminder(db,kickoff),null);
});
