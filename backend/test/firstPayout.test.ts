import test from 'node:test';
import assert from 'node:assert/strict';
import { setupWalletDb } from './helpers/walletDb.js';
import { checkPendingMoolre, requestWithdrawal, rejectWithdrawal, withdrawalView } from '../src/services/withdrawals.js';
import { deposit, postMovement, SystemAccount } from '../src/services/balanceService.js';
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
