import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import app from '../worker/index.js';
import { afterDays, now } from '../worker/domain.js';
import { reserve, row, run } from '../worker/db.js';
import { gmailCycle, queue } from '../worker/gmail.js';
import { seal } from '../worker/security.js';
import { search, REGISTRY } from '../worker/sourcing.js';

const secret='local-test-key-'.repeat(4);
const BASE='http://localhost:3000';
function environment() {
  const sqlite=new DatabaseSync(':memory:');
  for(const file of ['0001_initial.sql','0002_delivery.sql','0003_discovery.sql','0004_sessions.sql','0010_operations.sql','0011_opportunity_score.sql']) {
    sqlite.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
  }
  const db={
    prepare(sql) {
      return {bind(...args){
        const stmt=sqlite.prepare(sql);
        return {
          first(){return stmt.get(...args)??null;},
          all(){return {results:stmt.all(...args),meta:{}};},
          run(){return {meta:stmt.run(...args)};},
        };
      }};
    },
    batch(statements){
      sqlite.exec('BEGIN');
      try {const result=statements.map(s=>s.all());sqlite.exec('COMMIT');return result;}
      catch(error){sqlite.exec('ROLLBACK');throw error;}
    },
  };
  return {DB:db,APP_ORIGIN:BASE,SESSION_SECRET:secret,ADMIN_KEY:secret+'A',MANAGER_KEY:secret+'M',TOKEN_SECRET:secret+'T'};
}
async function request(env,path,method='GET',body,cookie='',origin=BASE){
  const res=await app.fetch(new Request(BASE+'/api'+path,{method,headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie},
    body:body===undefined?undefined:JSON.stringify(body)}),env,{waitUntil(){}});
  return {status:res.status,data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
async function login(env,role='admin'){
  const response=await request(env,'/login','POST',{role,key:role==='admin'?env.ADMIN_KEY:env.MANAGER_KEY});
  assert.equal(response.status,200);
  return response.cookie;
}
const sample={name:'Entreprise test',legal_name:'Entreprise test SARL',country:'FR',category:'Grossiste',
  website:'https://supplier.example.com',email:'contact@supplier.example.com',published:true,brands:'Nuxe',
  details:{contactEvidence:'https://supplier.example.com/contact',outreachBasis:'Activité pertinente et règles vérifiées'}};

test('CRM authentifié, accès inter-instance, CSRF, doublons, brouillons et exclusion',async()=>{
  const env=environment();
  const admin=await login(env);
  const manager=await login(env,'manager');
  assert.equal((await request(env,'/dashboard')).status,401);
  assert.equal((await request(env,'/settings','POST',{action:'mode',mode:'automatic',authorized:true},manager)).status,403);
  assert.equal((await request(env,'/settings','POST',{action:'mode',mode:'automatic',authorized:true},admin)).status,409);
  assert.equal((await request(env,'/suppliers','POST',sample,manager,'https://outside.example.com')).status,403);
  const supplier=await request(env,'/suppliers','POST',sample,manager);
  assert.equal(supplier.status,200);
  const id=supplier.data.id;
  assert.equal((await request(env,'/suppliers','POST',{...sample,name:'Autre nom'},manager)).status,409);
  const imported=await request(env,'/suppliers/import','POST',{records:[sample]},manager);
  assert.equal(imported.data.duplicates,1);
  assert.equal((await request(env,'/suppliers/'+id,'GET',undefined,admin)).data.supplier.name,sample.name);
  assert.equal((await request(env,'/messages/draft','POST',{supplier_id:id},manager)).status,200);
  assert.equal((await request(env,'/messages/draft','POST',{supplier_id:id},manager)).status,409);
  assert.equal((await request(env,'/settings/suppression','POST',{kind:'domain',value:'supplier.example.com'},manager)).status,200);
  const crm=await request(env,'/suppliers/'+id,'GET',undefined,manager);
  assert.equal(crm.data.supplier.status,'Ne plus contacter');
  assert.equal(crm.data.exchanges[0].status,'cancelled');
  const unrelated={...environment(),SESSION_SECRET:'unrelated-instance-'.repeat(4)};
  assert.equal((await request(unrelated,'/suppliers','GET',undefined,admin)).status,401);
  assert.equal((await request(env,'/settings','POST',{action:'pause-all'},admin)).data.automation_paused,1);
  assert.equal((await request(env,'/sourcing/run','POST',{},admin)).status,409);
  assert.equal((await request(env,'/logout','POST',{},manager)).status,200);
  assert.equal((await request(env,'/dashboard','GET',undefined,manager)).status,401);
});

test('source autorisée, découverte, provenance, journal, repli et plafond',async t=>{
  const env={...environment(),ENABLE_FR_REGISTRY:'1'};
  let fail=true;
  const spy=t.mock.method(globalThis,'fetch',async target=>{
    assert.equal(new URL(target).origin+new URL(target).pathname,REGISTRY);
    if(fail)return new Response('temporaire',{status:503,headers:{'retry-after':'1'}});
    return Response.json({results:[{siren:'666666666',nom_complet:'Fixture cosmétique',activite_principale:'46.45Z',
      siege:{libelle_commune:'Ville de test'}}]});
  });
  assert.equal((await search(env,{slot:'slot-fail'})).state,'Erreur');
  assert.equal((await search(env,{slot:'slot-fail'})),null);
  await run(env,'UPDATE search_strategies SET cooldown_until=NULL,last_at=NULL');
  assert.equal((await search(env,{slot:'slot-blocked'})).state,'Reporté');
  assert.equal(spy.mock.callCount(),1);
  await run(env,'DELETE FROM source_backoff');
  fail=false;
  const second=await search(env,{slot:'slot-ok'});
  assert.equal(second.state,'Terminé');
  assert.equal(second.found,1);
  assert.equal((await row(env,'SELECT registry FROM suppliers')).registry,'666666666');
  assert.match((await row(env,'SELECT url FROM supplier_sources')).url,/666666666$/);
  await run(env,'UPDATE search_strategies SET cooldown_until=NULL,last_at=NULL');
  assert.equal((await search(env,{slot:'slot-dedup'})).found,0);
  assert.equal(spy.mock.callCount(),3);
  assert.equal(await reserve(env,'isolated',1),true);
  assert.equal(await reserve(env,'isolated',1),false);
  const scheduledTime=Date.UTC(2026,11,13,18,30);
  await app.scheduled({cron:'30 18 * * *',scheduledTime},env);
  await app.scheduled({cron:'30 18 * * *',scheduledTime},env);
  assert.equal((await row(env,'SELECT count(*) n FROM reports')).n,2);
});

test('Gmail de test simulé, plafonds, synchronisation limitée aux fils CRM et suspension',async t=>{
  const env={...environment(),GMAIL_TEST_RECIPIENT:'test@example.com'};
  const cookie=await login(env);
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','wy.wailab@gmail.com',
    await seal(env,{refresh:'fixture-token'}),now());
  const contacts=await request(env,'/suppliers','POST',sample,cookie);
  const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',contacts.data.id);
  const int=await queue(env,{supplier,content:{subject:'Demande',body:'Bonjour'}});
  await run(env,"UPDATE outreach_queue SET status='sent',sent_at=?,gmail_thread='thread-test' WHERE id=?",afterDays(now(),-8),int);
  await run(env,'INSERT INTO email_threads(gmail_id,supplier_id,updated_at) VALUES (?,?,?)','thread-test',supplier.id,now());
  let sends=0;
  t.mock.method(globalThis,'fetch',async (target,init)=>{
    if(target==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-access'});
    if(target.endsWith('/messages/send')){
      assert.equal(init.method,'POST');
      sends++;
      return Response.json({id:'test-sent',threadId:'test-internal'});
    }
    if(target.includes('/messages/test-sent?'))return Response.json({id:'test-sent'});
    assert.match(target,/\/threads\/thread-test\?/);
    return Response.json({messages:[{id:'reply-xyz',internalDate:String(Date.now()),
      payload:{mimeType:'text/plain',headers:[{name:'From',value:'contact@supplier.example.com'},
        {name:'Subject',value:'Re: Demande'}],body:{data:btoa('stop')}}}]});
  });
  assert.equal((await request(env,'/gmail/test','POST',{authorized:true},cookie)).data.sent,true);
  assert.equal((await request(env,'/settings','POST',{action:'mode',mode:'automatic',authorized:true},cookie)).status,200);
  assert.equal((await gmailCycle(env,{manual:true})).state,'Terminé');
  assert.equal((await row(env,"SELECT status FROM outreach_queue WHERE kind='follow7'")).status,'cancelled');
  assert.equal((await row(env,'SELECT classification FROM email_messages')).classification,'Désinscription');
  assert.equal((await row(env,'SELECT count(*) n FROM suppression_list')).n,1);
  await request(env,'/settings','POST',{action:'pause'},cookie);
  assert.equal((await gmailCycle(env)).state,'Terminé');
  assert.equal(sends,1);
  await run(env,'UPDATE settings SET max_mail=1 WHERE id=1');
  assert.equal((await request(env,'/gmail/test','POST',{authorized:true},cookie)).data.sent,false);
  assert.equal(sends,1);
});

test('les créneaux de quinze minutes sont idempotents et exposent les quotas configurés',async ()=>{
  const env=environment(),cookie=await login(env);
  const scheduledTime=Date.UTC(2026,11,13,8,15);
  for(const minutes of [0,0,15]) {
    await app.scheduled({cron:'*/15 * * * *',scheduledTime:scheduledTime+minutes*60000},env);
    await app.scheduled({cron:'1,16,31,46 * * * *',scheduledTime:scheduledTime+(minutes+1)*60000},env);
  }
  assert.equal((await row(env,"SELECT count(*) n FROM agent_runs WHERE kind='Planifié'")).n,2);
  assert.equal((await row(env,"SELECT count(*) n FROM agent_runs WHERE kind='Gmail'")).n,2);
  await run(env,'UPDATE settings SET source_limit=750,gmail_limit=350 WHERE id=1');
  await reserve(env,'source',750);
  const response=await request(env,'/dashboard','GET',undefined,cookie);
  assert.equal(response.status,200);
  assert.deepEqual(response.data.quota.map(({unit,count,limit})=>[unit,count,limit]),
    [['source',1,750],['gmail-api',0,350],['first-contact',0,5],['sent',0,10]]);
  assert(response.data.quota.every(item=>Date.parse(item.reset)>Date.now()));
});

test('la simulation bloque le test Gmail et une hausse nécessite une revue explicite',async t=>{
  const env={...environment(),GMAIL_TEST_RECIPIENT:'test@example.com'};
  const cookie=await login(env);
  const fetchSpy=t.mock.method(globalThis,'fetch',()=>{throw new Error('appel réseau inattendu');});
  const settings=body=>request(env,'/settings','POST',body,cookie);
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','wy.wailab@gmail.com',
    await seal(env,{refresh:'fixture-token'}),now());
  await run(env,'UPDATE settings SET gmail_test_at=? WHERE id=1',now());
  assert.equal((await settings({action:'simulation',enabled:true})).status,200);
  assert.equal((await request(env,'/gmail/test','POST',{authorized:true},cookie)).status,409);
  assert.equal((await settings({action:'mode',mode:'automatic',authorized:true})).status,409);
  assert.equal((await settings({action:'outreach-limits',tier:2,outreach_new:20,outreach_mail:40,authorized:true})).status,409);
  const tier={action:'outreach-limits',tier:1,outreach_new:10,outreach_mail:20};
  assert.equal((await settings(tier)).status,409);
  assert.equal((await settings({...tier,authorized:true})).data.outreach_mail,20);
  assert.equal(fetchSpy.mock.callCount(),0);
});

test('les passages supplémentaires sont désactivés par défaut et idempotents après activation',async ()=>{
  const env=environment();
  const cron='5,10,20,25,35,40,50,55 * * * *';
  const date=Date.UTC(2026,11,14,9);
  await app.scheduled({cron,scheduledTime:date+5*60000},env);
  assert.equal((await row(env,'SELECT count(*) n FROM agent_runs')).n,0);
  env.ENABLE_EXTRA_SOURCE_SLOTS='1';
  env.ENABLE_EXTRA_GMAIL_SLOTS='1';
  await app.scheduled({cron,scheduledTime:date+5*60000},env);
  await app.scheduled({cron,scheduledTime:date+5*60000},env);
  await app.scheduled({cron,scheduledTime:date+10*60000},env);
  assert.equal((await row(env,'SELECT count(*) n FROM agent_runs')).n,2);
  const cookie=await login(env);
  const result=await request(env,'/settings/system','GET',undefined,cookie);
  assert.equal(result.status,200);
  assert.equal(result.data.capacity.sourceSlots,192);
  assert.equal(result.data.capacity.scheduledSourceRequests,300);
  assert.equal(result.data.capacity.sendsPerLocalWindow,0);
  assert.equal(result.data.deployedAt,null);
  assert.equal(result.data.journalAvailable,false);
});

test('un premier envoi automatique exige des pièces de qualification et respecte les risques',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-14T10:00:00Z')});
  const env=environment(),cookie=await login(env);
  const input={...sample,registry:'123456789',status:'À contacter',details:{...sample.details,products:'Coffrets Nuxe'}};
  const {data}=await request(env,'/suppliers','POST',input,cookie);
  const weak={...input,name:'Entreprise sans catalogue',legal_name:'Entreprise sans catalogue SAS',registry:'987654321',
    website:'https://weak.example.com',email:'contact@weak.example.com',details:{...sample.details,contactEvidence:'https://weak.example.com/contact'}};
  const other=await request(env,'/suppliers','POST',weak,cookie);
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','wy.wailab@gmail.com',
    await seal(env,{refresh:'fixture-token'}),now());
  await run(env,"UPDATE settings SET gmail_test_at=?,mode='automatic',sending_paused=0 WHERE id=1",now());
  await run(env,"INSERT INTO compliance_checks VALUES ('supplier',?,'Authenticité','risk','À vérifier',?)",data.id,now());
  let sent=0;
  t.mock.method(globalThis,'fetch',async target=>{
    if(target==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-access'});
    assert.match(target,/messages\/send$/);
    sent++;
    return Response.json({id:'simulated',threadId:'fixture-thread'});
  });
  await gmailCycle(env,{slot:'held-by-risk'});
  assert.equal(sent,0);
  await run(env,'DELETE FROM compliance_checks WHERE owner_id=?',data.id);
  await gmailCycle(env,{slot:'qualified'});
  assert.equal(sent,1);
  assert.equal((await row(env,'SELECT status FROM outreach_queue WHERE supplier_id=?',other.data.id)).status,'draft');
});
