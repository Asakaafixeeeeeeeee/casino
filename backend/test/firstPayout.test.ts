import test from 'node:test';
import assert from 'node:assert/strict';
import { setupWalletDb } from './helpers/walletDb.js';
import { checkPendingMoolre, requestWithdrawal, rejectWithdrawal, saveWithdrawalMode, withdrawalSettingsView, withdrawalView } from '../src/services/withdrawals.js';
import { deposit, postMovement, SystemAccount } from '../src/services/balanceService.js';
import { betEligibility } from '../src/services/moneyRules.js';
import { adjustBalance, setUserWithdrawalPrivileges, userDetail } from '../src/services/admin.js';
import { payout } from '../src/services/moolre.js';

test('GHS winnings cannot fund a stake; first transfer is unique and manual minimum is one pesewa', async t => {
  const {db,userId,client,balance}=await setupWalletDb();
  const user={id:userId,phone:'0241234194'};
  await db.query("UPDATE users SET full_name='Test Owner',phone=$1 WHERE id=$2",[user.phone,userId]);
  await client.query('BEGIN');
  await deposit(client,userId,'GHS',30,'deposit:seed');
  await client.query('COMMIT');
  await db.query('UPDATE user_balances SET withdrawable=available,deposit_funds=0 WHERE user_id=$1',[userId]);
  await client.query('BEGIN');
  await assert.rejects(postMovement(client,{entryType:'BET_PLACED',description:'Stake',idempotencyKey:'bet:blocked',legs:[
    {userId,currencyCode:'GHS',direction:'DEBIT',amountMajor:1},
    {userId:null,systemAccount:SystemAccount.House,currencyCode:'GHS',direction:'CREDIT',amountMajor:1}
  ]}),{name:'InsufficientFundsError'});
  await client.query('ROLLBACK');
  let transfers=0;
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    assert.equal(new URL(url).hostname,'moolre.test');
    if(url.endsWith('/validate')) return Response.json({status:'1',data:'TEST OWNER'});
    const body=JSON.parse(String(init.body));
    assert.equal(body.externalref,new Headers(init.headers).get('Idempotency-Key'));
    assert.equal(body.amount,'10.00');
    transfers++;
    return Response.json({status:'1',data:{txstatus:1,transactionid:'tx1',externalref:body.externalref}});
  });
  const original=process.env;
  process.env={...original,MOOLRE_USER:'test',MOOLRE_KEY:'test',MOOLRE_ACCOUNT:'test',MOOLRE_PAYOUTS_ENABLED:'false'};
  t.after(()=>{process.env=original;});
  await assert.rejects(requestWithdrawal(db,user,10,'off',false,true),/unavailable/);
  process.env.MOOLRE_PAYOUTS_ENABLED='true';
  assert.equal((await withdrawalView(db,userId)).first_instant,true);
  await assert.rejects(requestWithdrawal(db,user,11,'too-much',false,true),/unavailable/);
  const first=await requestWithdrawal(db,user,10,'first',false,true);
  for(let i=0;i<20;i++) {
    if((await db.query('SELECT status FROM withdrawals WHERE id=$1',[first.id])).rows[0].status==='PAID') break;
  }
  assert.deepEqual(await requestWithdrawal(db,user,10,'first',false,true),{id:first.id,status:'paid'});
  assert.equal(transfers,1);
  await assert.rejects(requestWithdrawal(db,user,10,'second',false,true),/unavailable/);
  await assert.rejects(requestWithdrawal(db,user,0,'below-minimum'),/Minimum withdrawal/);
  await assert.rejects(requestWithdrawal(db,user,0.001,'fraction'),/Minimum withdrawal/);
  const manual=await requestWithdrawal(db,user,0.01,'manual');
  assert.equal(await balance(),19.99);
  await rejectWithdrawal(db,manual.id,'test','0200000001');
  assert.equal(await balance(),20);
});

test('Moolre status checks do not resend or settle an unknown transfer',async t=>{
  const config={user:'test',key:'test',accountnumber:'test'};
  let txstatus=0;
  let payee='0241234194';
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    assert.ok(url.endsWith('/status'));
    assert.equal(JSON.parse(String(init.body)).id,'test-ref');
    return Response.json({status:1,data:{txstatus,externalref:'test-ref',payee,transactionid:'tx2'}});
  });
  const check=()=>payout(config,'test-ref','0241234194',false);
  assert.equal(await check(),null);
  txstatus=3; assert.equal(await check(),null);
  txstatus=2; assert.equal(await check(),'declined');
  txstatus=1; assert.equal(await check(),'paid');
  payee='0241111111'; assert.equal(await check(),null);
});

test('Wrong recipient causes no debit; timeout stays held until a confirmed failure refunds once', async t => {
  const {db,userId,client,balance}=await setupWalletDb();
  const user={id:userId,phone:'0241234194'};
  await db.query("UPDATE users SET full_name='Test Owner',phone=$1 WHERE id=$2",[user.phone,userId]);
  await client.query('BEGIN');
  await postMovement(client,{entryType:'BET_SETTLED',idempotencyKey:'win:seed',legs:[
    {userId:null,systemAccount:SystemAccount.House,currencyCode:'GHS',direction:'DEBIT',amountMajor:25},
    {userId,currencyCode:'GHS',direction:'CREDIT',amountMajor:25}
  ]});
  await client.query('COMMIT');
  const original=process.env;
  process.env={...original,MOOLRE_USER:'test',MOOLRE_KEY:'test',MOOLRE_ACCOUNT:'test',MOOLRE_PAYOUTS_ENABLED:'true'};
  t.after(()=>{process.env=original;});
  let name='Other Owner', transfers=0, txstatus=0;
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    if(url.endsWith('/validate')) return Response.json({status:1,data:name});
    if(url.endsWith('/transfer')) {transfers++; throw Error('timeout');}
    const body=JSON.parse(String(init.body));
    return Response.json({status:1,data:{externalref:body.id,txstatus}});
  });
  await assert.rejects(requestWithdrawal(db,user,10,'wrong',false,true),/confirm the registered wallet/);
  assert.equal(await balance(),25);
  assert.equal(transfers,0);
  name='Test Owner';
  const {id}=await requestWithdrawal(db,user,10,'timeout',false,true);
  const check=async()=>{
    await db.query("UPDATE withdrawals SET updated_at=now()-interval '1 minute' WHERE id=$1",[id]);
    await checkPendingMoolre(db);
    return (await db.query('SELECT status FROM withdrawals WHERE id=$1',[id])).rows[0].status;
  };
  process.env.MOOLRE_PAYOUTS_ENABLED='false';
  assert.equal(await check(),'PAYING');
  assert.equal(await balance(),15);
  txstatus=2;
  assert.equal(await check(),'DECLINED');
  assert.equal(await check(),'DECLINED');
  assert.equal(await balance(),25);
  assert.equal(transfers,1);
});

test('3-deposit unlock, admin raised instant limit, Me withdrawal settings and Kings Mode', async t => {
  const {db,userId,client}=await setupWalletDb();
  const user={id:userId,phone:'0241234194'};
  await db.query("UPDATE users SET full_name='King Player',phone=$1 WHERE id=$2",[user.phone,userId]);
  const original=process.env;
  process.env={...original,MOOLRE_USER:'test',MOOLRE_KEY:'test',MOOLRE_ACCOUNT:'test',MOOLRE_PAYOUTS_ENABLED:'true'};
  t.after(()=>{process.env=original;});
  const sentAmounts:string[]=[];
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    if(url.endsWith('/validate')) return Response.json({status:'1',data:'KING PLAYER'});
    const body=JSON.parse(String(init.body));
    sentAmounts.push(String(body.amount));
    return Response.json({status:'1',data:{txstatus:1,transactionid:'tx-'+sentAmounts.length,externalref:body.externalref,amount:body.amount}});
  });

  // 1 qualifying deposit + bet + win triggers 3-deposit requirement
  await client.query('BEGIN');
  await deposit(client,userId,'GHS',260,'deposit:rule-1');
  await postMovement(client,{entryType:'BET_PLACED',idempotencyKey:'bet:rule-1',legs:[
    {userId,currencyCode:'GHS',direction:'DEBIT',amountMajor:10},
    {userId:null,systemAccount:SystemAccount.House,currencyCode:'GHS',direction:'CREDIT',amountMajor:10}
  ]});
  await postMovement(client,{entryType:'BET_SETTLED',idempotencyKey:'win:rule-1',legs:[
    {userId:null,systemAccount:SystemAccount.House,currencyCode:'GHS',direction:'DEBIT',amountMajor:80},
    {userId,currencyCode:'GHS',direction:'CREDIT',amountMajor:80}
  ]});
  await client.query('COMMIT');

  // Before 3 deposits: Me withdrawal settings locked, manual blocked, first GHS 10 instant allowed ONCE
  assert.equal((await withdrawalSettingsView(db,userId)).can_choose,false);
  await assert.rejects(saveWithdrawalMode(db,userId,'instant'),/Complete 3 qualifying deposits/);
  await assert.rejects(requestWithdrawal(db,user,10,'manual-blocked',false,false),/qualifying deposit/);
  const first=await requestWithdrawal(db,user,10,'first-instant',false,true);
  for(let i=0;i<20;i++) if((await db.query('SELECT status FROM withdrawals WHERE id=$1',[first.id])).rows[0].status==='PAID') break;
  await assert.rejects(requestWithdrawal(db,user,10,'second-instant-blocked',false,true),/qualifying deposit/);

  // Complete 2nd and 3rd qualifying deposits -> unlocks Me withdrawal settings + repeated instant payouts
  await client.query('BEGIN');
  await deposit(client,userId,'GHS',255,'deposit:rule-2');
  await deposit(client,userId,'GHS',255,'deposit:rule-3');
  await client.query('COMMIT');

  const unlocked=await withdrawalSettingsView(db,userId);
  assert.equal(unlocked.can_choose,true);
  assert.equal((await saveWithdrawalMode(db,userId,'instant')).withdraw_mode,'instant');

  // Admin raises instant withdrawal limit to GHS 50
  const raised=await setUserWithdrawalPrivileges(db,'0200000001',userId,{instant_withdraw_limit:50});
  assert.equal(raised.instant_withdraw_limit,50);
  await assert.rejects(requestWithdrawal(db,user,55,'over-raised',false,true),/up to GHS 50.00/);
  const second=await requestWithdrawal(db,user,45,'raised-ok',false,true);
  for(let i=0;i<20;i++) if((await db.query('SELECT status FROM withdrawals WHERE id=$1',[second.id])).rows[0].status==='PAID') break;
  assert.deepEqual(sentAmounts,['10.00','45.00']);

  // Brand-new player switched to Kings Mode: stakes from winnings, sees Me settings immediately, withdraws any amount manual or instant
  const env2=await setupWalletDb();
  const king={id:env2.userId,phone:'0249999999'};
  await env2.db.query("UPDATE users SET full_name='King Player',phone=$1 WHERE id=$2",[king.phone,king.id]);
  await env2.client.query('BEGIN');
  await deposit(env2.client,king.id,'GHS',100,'king:dep-1');
  await postMovement(env2.client,{entryType:'BET_SETTLED',idempotencyKey:'king:win-1',legs:[
    {userId:null,systemAccount:SystemAccount.House,currencyCode:'GHS',direction:'DEBIT',amountMajor:40},
    {userId:king.id,currencyCode:'GHS',direction:'CREDIT',amountMajor:40}
  ]});
  await env2.client.query('COMMIT');
  await env2.db.query('UPDATE user_balances SET deposit_funds=0,withdrawable=available WHERE user_id=$1',[king.id]);

  // Before Kings Mode: cannot stake from winnings
  assert.equal((await betEligibility(env2.db,king.id,10)).eligible,false);
  // Turn on Kings Mode
  const priv=await setUserWithdrawalPrivileges(env2.db,'0200000001',king.id,{kings_mode:true});
  assert.equal(priv.kings_mode,true);
  assert.equal((await userDetail(env2.db,king.id)).profile.kings_mode,true);
  // Can stake from winnings
  assert.equal((await betEligibility(env2.db,king.id,10)).eligible,true);
  await env2.client.query('BEGIN');
  await postMovement(env2.client,{entryType:'BET_PLACED',idempotencyKey:'king:bet-from-win',legs:[
    {userId:king.id,currencyCode:'GHS',direction:'DEBIT',amountMajor:10},
    {userId:null,systemAccount:SystemAccount.House,currencyCode:'GHS',direction:'CREDIT',amountMajor:10}
  ]});
  await env2.client.query('COMMIT');
  // Sees Me withdrawal settings with 1 deposit (no 3-deposit requirement)
  assert.equal((await withdrawalSettingsView(env2.db,king.id)).can_choose,true);
  assert.equal((await saveWithdrawalMode(env2.db,king.id,'instant')).withdraw_mode,'instant');
  // Put money into deposited-only balance (withdrawable = 0) and confirm Kings Mode can withdraw any amount via manual AND instant
  await env2.db.query('UPDATE user_balances SET withdrawable=0,deposit_funds=available WHERE user_id=$1',[king.id]);
  assert.equal((await withdrawalView(env2.db,king.id)).withdrawable,130);
  const kManual=await requestWithdrawal(env2.db,king,0.5,'k-manual',false,false);
  assert.ok(kManual.id);
  const waitPaid=async(id:string)=>{
    for(let i=0;i<50;i++){
      await new Promise(r=>setTimeout(r,10));
      const {rows}=await env2.db.query("SELECT 1 FROM ledger_journal WHERE idempotency_key=$1",["payout:"+id]);
      if(rows.length)return;
    }
  };
  const kInst1=await requestWithdrawal(env2.db,king,2.5,'k-inst-1',false,true);
  await waitPaid(kInst1.id);
  const kInst2=await requestWithdrawal(env2.db,king,120,'k-inst-2',false,true);
  await waitPaid(kInst2.id);
  assert.equal(await env2.balance(),7);
  assert.deepEqual(sentAmounts.slice(-2),['2.50','120.00']);

  // Admin can + and - a user's balance without any deposit, and the added funds can be staked
  const env3=await setupWalletDb();
  const added=await adjustBalance(env3.db,'0200000001',env3.userId,{amount:100,reason:'Admin balance top up',idempotency_key:'adj-plus-1',kind:'CORRECTION'});
  assert.equal(added.balance,100);
  assert.equal((await betEligibility(env3.db,env3.userId,25)).eligible,true);
  await env3.client.query('BEGIN');
  await postMovement(env3.client,{entryType:'BET_PLACED',idempotencyKey:'bet:admin-credit',legs:[
    {userId:env3.userId,currencyCode:'GHS',direction:'DEBIT',amountMajor:25},
    {userId:null,systemAccount:SystemAccount.House,currencyCode:'GHS',direction:'CREDIT',amountMajor:25}
  ]});
  await env3.client.query('COMMIT');
  const deducted=await adjustBalance(env3.db,'0200000001',env3.userId,{amount:-30,reason:'Admin balance deduction',idempotency_key:'adj-minus-1',kind:'CORRECTION'});
  assert.equal(deducted.balance,45);
});
