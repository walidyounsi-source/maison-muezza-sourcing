import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import PostalMime from 'postal-mime';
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
  const migrations=new URL('../migrations/',import.meta.url);
  for(const file of readdirSync(migrations).filter(file=>file.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(file,migrations),'utf8'));
  }
  const db={
    prepare(sql) {
      return {bind(...args){
        const stmt=sqlite.prepare(sql);
        return {
          first(){return stmt.get(...args)??null;},
          all(){return {results:stmt.all(...args),meta:{}};},
          async run(){return {meta:stmt.run(...args)};},
          batch(){return stmt.columns().length?this.all():{meta:stmt.run(...args)};},
        };
      }};
    },
    batch(statements){
      sqlite.exec('BEGIN');
      try {const result=statements.map(s=>s.batch());sqlite.exec('COMMIT');return result;}
      catch(error){sqlite.exec('ROLLBACK');throw error;}
    },
  };
  return {DB:db,GMAIL_ACCOUNT:'mailbox@example.com',APP_ORIGIN:BASE,SESSION_SECRET:secret,ADMIN_KEY:secret+'A',MANAGER_KEY:secret+'M',TOKEN_SECRET:secret+'T'};
}
async function request(env,path,method='GET',body,cookie='',origin=BASE){
  const res=await app.fetch(new Request(BASE+'/api'+path,{method,headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie},
    body:body===undefined?undefined:JSON.stringify(body)}),env,{waitUntil(){}});
  const setCookie=res.headers.get('set-cookie');
  return {status:res.status,data:await res.json(),cookie:setCookie?.split(';')[0],setCookie};
}
async function login(env,role='admin'){
  const response=await request(env,'/login','POST',{role,key:role==='admin'?env.ADMIN_KEY:env.MANAGER_KEY});
  assert.equal(response.status,200);
  return response.cookie;
}
const sample={name:'Entreprise test',legal_name:'Entreprise test SARL',country:'FR',category:'Grossiste',
  website:'https://supplier.example.com',email:'contact@supplier.example.com',published:true,brands:'Nuxe',
  details:{contactEvidence:'https://supplier.example.com/contact',outreachBasis:'Activité pertinente et règles vérifiées',products:'Coffrets Nuxe'}};

async function documentedSupplier(env,id){
  for(const [criterion,binding] of [['registry','registry_subject'],['contact','contact_subject']]){
    await run(env,`INSERT INTO supplier_verifications SELECT id,?,'manual','verified','https://official.example.com',
      'Pièce justificative de test',date('now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),1,${binding}
      FROM supplier_verification_subjects WHERE id=?`,criterion,id);
  }
}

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

test('sessions temporaires et persistantes, révocation par espace et retour Admin',async()=>{
  const env=environment();
  const session=await request(env,'/login','POST',{role:'admin',key:env.ADMIN_KEY,remember:true});
  const second=await request(env,'/login','POST',{role:'admin',key:env.ADMIN_KEY});
  const manager=await login(env,'manager');
  assert.match(session.setCookie,/HttpOnly; SameSite=Lax; Max-Age=2592000/);
  assert.doesNotMatch(second.setCookie,/Max-Age/);
  const opened=await request(env,'/session/access','GET',undefined,session.cookie);
  const [current,other]=opened.data.sessions;
  assert.deepEqual([current.current,current.persistent,other.current,other.persistent],[1,1,0,0]);
  assert.equal(Date.parse(current.expires_at)-Date.parse(current.created_at),30*86400000);
  assert.equal(Date.parse(other.expires_at)-Date.parse(other.created_at),8*3600000);
  const revoke=(cookie,body)=>request(env,'/session/revoke','POST',body,cookie);
  await revoke(manager,{action:'session',id:other.id});
  assert.equal((await request(env,'/session','GET',undefined,second.cookie)).data.role,'admin');
  assert.equal((await revoke(session.cookie,{action:'session',id:other.id})).data.signedOut,false);
  assert.equal((await request(env,'/session','GET',undefined,second.cookie)).data.role,null);
  await request(env,'/session/gestion','POST',{},session.cookie);
  assert.equal((await request(env,'/session/access','GET',undefined,session.cookie)).status,403);
  assert.equal((await request(env,'/session/admin','POST',{},session.cookie)).status,200);
  const replacement=await login(env);
  assert.equal((await revoke(session.cookie,{action:'all',key:env.MANAGER_KEY})).status,401);
  assert.equal((await revoke(session.cookie,{action:'all',key:env.ADMIN_KEY})).data.signedOut,true);
  assert.equal((await request(env,'/session','GET',undefined,replacement)).data.role,null);
  assert.equal((await request(env,'/session','GET',undefined,manager)).data.role,'manager');
  const origin='https://crm.example.com';
  const response=await app.fetch(new Request(origin+'/api/login',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({role:'admin',key:env.ADMIN_KEY})}),
  {...env,APP_ORIGIN:origin},{waitUntil(){}});
  assert.match(response.headers.get('set-cookie'),/^__Host-muezza=.*; Path=\/; HttpOnly; SameSite=Lax; Secure$/);
});

test('demandes de passkey à usage unique, confirmation de la clé et vérification de l’espace',async()=>{
  const env=environment(),admin=await login(env),otherAdmin=await login(env),manager=await login(env,'manager');
  const loginOptions='/passkeys/login/options',register='/passkeys/register/options',verify='/passkeys/register/verify';
  assert.equal((await request({...env,APP_ORIGIN:'http://example.test'},loginOptions,'POST',{},'','http://example.test')).status,409);
  assert.equal((await request(env,loginOptions,'POST',{},'','https://outside.example.com')).status,403);
  assert.equal((await request(env,register,'POST',{name:'Appareil',key:env.ADMIN_KEY})).status,401);
  assert.equal((await request(env,register,'POST',{name:'Appareil',key:env.ADMIN_KEY},manager)).status,401);
  const {status,data}=await request(env,register,'POST',{name:'Appareil',key:env.ADMIN_KEY},admin);
  assert.equal(status,200);
  assert.equal(data.options.rp.id,'localhost');
  assert.equal(data.options.authenticatorSelection.userVerification,'required');
  assert.equal(data.options.authenticatorSelection.residentKey,'required');
  const response={id:'fixture',type:'public-key',response:{}};
  assert.equal((await request(env,verify,'POST',{id:data.id,response},otherAdmin)).status,409);
  assert.equal((await request(env,verify,'POST',{id:data.id,response},admin)).status,400);
  assert.equal((await request(env,verify,'POST',{id:data.id,response},admin)).status,409);
  const challenge=(await request(env,loginOptions,'POST',{})).data;
  assert.equal(challenge.options.userVerification,'required');
  const authenticate=()=>request(env,'/passkeys/login/verify','POST',{id:challenge.id,response});
  assert.equal((await authenticate()).status,401);
  assert.match((await authenticate()).data.error,/expirée/);
  assert.deepEqual((await request(env,'/session/access','GET',undefined,admin)).data.passkeys,[]);
});

test('les migrations P3 conservent les sessions, l’historique et les abonnements existants',()=>{
  const sqlite=new DatabaseSync(':memory:');
  const folder=new URL('../migrations/',import.meta.url);
  const migrations=readdirSync(folder).filter(file=>file.endsWith('.sql')).sort();
  const apply=file=>sqlite.exec(readFileSync(new URL(file,folder),'utf8'));
  migrations.filter(file=>file<'0018').forEach(apply);
  sqlite.exec(`INSERT INTO sessions VALUES ('session-fixture','manager','2099-01-01');
    INSERT INTO notifications(title,route) VALUES ('Réponse reçue','/messagerie?vue=inbox');
    INSERT INTO push_devices VALUES ('device-fixture','encrypted-fixture',1,'2026-06-08');`);
  migrations.filter(file=>file>='0018').forEach(apply);
  const result=sql=>({...sqlite.prepare(sql).get()});
  assert.deepEqual(result('SELECT id,actor,expires_at,owner_role,persistent FROM sessions'),
    {id:'session-fixture',actor:'manager',expires_at:'2099-01-01',owner_role:null,persistent:0});
  assert.deepEqual(result('SELECT id,title,route,kind FROM notifications'),
    {id:1,title:'Réponse reçue',route:'/messagerie?vue=inbox',kind:'reply'});
  assert.deepEqual(result('SELECT id,encrypted_subscription,cursor,role FROM push_devices'),
    {id:'device-fixture',encrypted_subscription:'encrypted-fixture',cursor:1,role:null});
  assert.deepEqual(result('PRAGMA integrity_check'),{integrity_check:'ok'});
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
  sqlite.close();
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
  assert.equal((await row(env,"SELECT count(*) n FROM notifications WHERE route='/sourcing'")).n,8);
  assert.equal(await reserve(env,'isolated',1),true);
  assert.equal(await reserve(env,'isolated',1),false);
  const scheduledTime=Date.UTC(2026,11,13,18,30);
  await app.scheduled({cron:'30 18 * * *',scheduledTime},env);
  await app.scheduled({cron:'30 18 * * *',scheduledTime},env);
  assert.equal((await row(env,'SELECT count(*) n FROM reports')).n,2);
});

test('Sourcing de lots précis sur un flux autorisé, avec provenance et signaux de revente',async t=>{
  const env={...environment(),SOURCE_HOSTS:'offers.example.com'},cookie=await login(env);
  const source=(await request(env,'/sourcing/source','POST',{name:'Flux test',country:'FR',kind:'directory',
    url:'https://offers.example.com/flux?muezza_search=1',permission:'Accès de référence autorisé'},cookie)).data;
  assert.ok(source.id);
  await run(env,'UPDATE search_strategies SET attempts=1 WHERE id=?',source.id);
  t.mock.method(globalThis,'fetch',async target=>{
    const url=new URL(target);
    assert.equal(url.host,'offers.example.com');
    if(url.pathname==='/robots.txt')return new Response('User-agent: *\nAllow: /');
    assert.equal(url.searchParams.get('q'),'lots cosmétiques hors catalogue');
    assert.equal(url.searchParams.get('muezza_search'),null);
    assert.equal(url.searchParams.get('language'),'fr');
    return Response.json({suppliers:[{name:'Grossiste test',website:'https://stock.example.com/',country:'FR',
      lots:[{name:'Miniatures hors catalogue',url:'/miniatures',description:'Mention sur l’emballage. Ne peut être vendu.'},
        {name:'Lots mixtes de fins de série',url:'/mixte',description:'Surstocks issus de changements de packaging.'}]}]});
  });
  assert.equal((await search(env,{slot:'lots-test'})).state,'Terminé');
  const list=async filter=>(await request(env,'/sourcing/lots?'+filter,'GET',undefined,cookie)).data;
  const {items:[mini]}=await list('type=travel');
  assert.equal(mini.resale_signal,'restriction');
  assert.ok(mini.lot_kinds.includes('off_catalog'));
  assert.equal(mini.source_name,'Flux test');
  assert.equal(mini.url,'https://stock.example.com/miniatures');
  assert.ok(mini.lot_observed_at);
  assert.equal((await row(env,'SELECT status FROM suppliers WHERE id=?',mini.supplier_id)).status,'À vérifier');
  assert.equal((await row(env,'SELECT count(*) n FROM opportunities')).n,0);
  assert.ok((await list('type=mixed')).items[0].lot_kinds.includes('packaging'));
  await request(env,'/sourcing/lead','POST',{url:'https://example.com/piste',title:'Formats voyage',excerpt:'Miniatures annoncées revendables'},cookie);
  const {items:[manual]}=await list('q=revendables&type=travel');
  assert.equal(manual.resale_signal,'review');
});

test('Le registre, les avis datés et le risque critique pilotent la qualification sans altérer la pertinence',async t=>{
  const env={...environment(),ENABLE_FR_REGISTRY:'1'},admin=await login(env),manager=await login(env,'manager');
  const {data:{id}}=await request(env,'/suppliers','POST',{...sample,registry:'123456789'},admin);
  const path='/suppliers/'+id,verifyPath=path+'/verification';
  const profile=async()=> (await request(env,path,'GET',undefined,manager)).data.supplier;
  const update=(criterion,state,at,occurrences=1,cookie=admin)=>request(env,verifyPath,'POST',{
    action:'record',criterion,state,source_url:'https://proof.example.com/cas',note:'Constat appuyé par une pièce de test',observed_on:at,occurrences,
  },cookie);
  const before=await profile(),today=now().slice(0,10),old=afterDays(now(),-120).slice(0,10);
  assert.equal(before.confidence,0);
  assert.equal(before.reliability,'Informations insuffisantes');
  let requests=0;
  t.mock.method(globalThis,'fetch',async target=>{
    const query=new URL(target);
    assert.equal(query.origin+query.pathname,REGISTRY);
    assert.equal(query.searchParams.get('q'),'123456789');
    requests++;
    return Response.json({results:[{siren:'123456789',nom_raison_sociale:sample.legal_name,etat_administratif:'A',statut_diffusion:'O'}]});
  });
  assert.equal((await request(env,verifyPath,'POST',{action:'registry'},admin)).data.state,'verified');
  assert.equal((await request(env,verifyPath,'POST',{action:'registry'},admin)).data.cached,true);
  assert.equal(requests,1);
  assert.equal((await profile()).confidence,25);
  assert.equal((await update('contact','verified',today)).status,200);
  assert.equal((await profile()).auto_verified,1);
  assert.equal((await update('trustpilot','unavailable','')).status,200);
  assert.equal((await profile()).risk,before.risk);
  await update('google','concern',old,3);
  assert.equal((await profile()).risk,before.risk+4);
  await update('google','concern',today,3);
  const flagged=await profile();
  assert.equal(flagged.risk,before.risk+22);
  assert.equal(flagged.score,before.score);
  assert.equal(flagged.reliability,'Vigilance recommandée');
  assert.equal(flagged.auto_verified,0);
  assert.equal((await update('fraud','critical',today,1,manager)).status,403);
  assert.equal((await update('fraud','critical',today)).status,200);
  assert.equal((await profile()).risk,100);
  const {data:{id:draft}}=await request(env,'/messages/draft','POST',{supplier_id:id},admin);
  assert.match((await request(env,'/messages/draft','PATCH',{id:draft,action:'approve'},admin)).data.error,/critique/);
  assert.equal((await update('fraud','unknown','',1,manager)).status,403);
  assert.equal((await update('fraud','unknown','')).status,400);
  await update('fraud','unknown',today);
  await update('google','unknown','');
  assert.equal((await profile()).auto_verified,1);
  await request(env,path,'PATCH',{email:'achats@supplier.example.com'},manager);
  const renamed=await profile();
  assert.equal(renamed.identity_verified,1);
  assert.equal(renamed.contact_verified,0);
  const list=(await request(env,'/suppliers?review=1','GET',undefined,manager)).data;
  assert.equal(list[0].id,id);
});

test('Gmail de test simulé, plafonds, synchronisation limitée aux fils CRM et suspension',async t=>{
  const env={...environment(),GMAIL_TEST_RECIPIENT:'test@example.com'};
  const cookie=await login(env);
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',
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
  assert.equal(await row(env,"SELECT status FROM outreach_queue WHERE kind='follow7'"),null);
  assert.equal((await row(env,'SELECT classification FROM email_messages')).classification,'Désinscription');
  assert.equal((await row(env,'SELECT count(*) n FROM suppression_list')).n,1);
  await request(env,'/settings','POST',{action:'pause'},cookie);
  assert.equal((await gmailCycle(env)).state,'Terminé');
  assert.equal(sends,1);
  await run(env,'UPDATE settings SET max_mail=1 WHERE id=1');
  assert.equal((await request(env,'/gmail/test','POST',{authorized:true},cookie)).data.sent,false);
  assert.equal(sends,1);
});

test('Gestion lit, valide et répond dans le fil Gmail sans accès Admin',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,5,8,10)});
  const env=environment(), cookie=await login(env);
  const post=(path,data={})=>request(env,path,'POST',data,cookie);
  const get=path=>request(env,path,'GET',undefined,cookie);
  assert.equal((await post('/session/gestion')).status,200);
  assert.equal((await get('/session')).data.role,'manager');
  assert.equal((await post('/gmail/connect')).status,403);
  assert.equal((await post('/session/gestion')).status,403);
  const id=(await post('/suppliers',sample)).data.id;
  const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',id);
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  await run(env,"UPDATE settings SET gmail_test_at=?,mode='review',sending_paused=0,signature='Équipe de test'",now());
  const parent=await queue(env,{supplier,content:{subject:'Demande',body:'Bonjour'}});
  await run(env,"UPDATE outreach_queue SET status='sent',sent_at=?,gmail_thread='fil' WHERE id=?",now(),parent);
  await run(env,"INSERT INTO email_threads(gmail_id,supplier_id,updated_at) VALUES ('fil',?,?)",id,now());
  const sent=[];
  t.mock.method(globalThis,'fetch',async (target,init)=>{
    if(target.endsWith('/token'))return Response.json({access_token:'fixture'});
    if(target.endsWith('/messages/send')){
      sent.push(JSON.parse(init.body));
      return Response.json({id:'answer',threadId:'fil'});
    }
    return Response.json({messages:[{id:'incoming',internalDate:String(Date.now()),payload:{mimeType:'text/plain',
      headers:[{name:'From',value:sample.email}],body:{data:Buffer.from('Bonjour Prénom').toString('base64url')}}}]});
  });
  await post('/gmail/sync');
  assert.equal((await get('/messages')).data.incoming[0].body,'Bonjour Prénom');
  assert.equal((await get('/messages?box=unread')).data.list[0].body,'Bonjour Prénom');
  assert.equal((await get('/messages?box=inbox&q=Pr%C3%A9nom')).data.list.length,1);
  await post('/messages/review',{id:'incoming',reviewed:true});
  assert.equal((await get('/dashboard')).data.counts.unread,0);
  assert.equal((await get('/messages?box=unread')).data.list.length,0);
  assert.equal((await get('/messages?box=inbox')).data.list[0].reviewed,1);
  await post('/messages/review',{id:'incoming',reviewed:false});
  assert.equal((await get('/dashboard')).data.counts.unread,1);
  assert.equal((await get('/messages?box=unread')).data.list.length,1);
  const {draft}=(await post('/messages/draft',{supplier_id:id,reply:true,thread:'fil'})).data;
  assert.equal(draft.parent_id,parent);
  const resumed=(await post('/messages/draft',{supplier_id:id,reply:true,thread:'fil'})).data.draft;
  assert.equal(resumed.id,draft.id);
  const autosave=body=>request(env,'/messages/draft','PATCH',{
    id:draft.id,version:resumed.updated_at,action:'autosave',subject:resumed.subject,body,
  },cookie);
  assert.equal((await autosave('Réponse en cours')).status,200);
  assert.equal((await autosave('Version obsolète')).status,409);
  assert.equal((await row(env,'SELECT body FROM outreach_queue WHERE id=?',draft.id)).body,'Réponse en cours');
  await gmailCycle(env);
  assert.equal(sent.length,0);
  assert.equal((await request(env,'/messages/draft','PATCH',{id:draft.id,body:'Merci !',action:'approve'},cookie)).status,200);
  await gmailCycle(env);
  assert.equal(sent.length,1);
  assert.equal(sent[0].threadId,'fil');
  const raw=Buffer.from(sent[0].raw,'base64url').toString();
  const body=Buffer.from(raw.split('\r\n\r\n')[1],'base64').toString();
  assert.match(body,/Merci ![\s\S]*Équipe de test$/);
  assert.equal(body.split('Équipe de test').length,2);
  const history=await get('/messages/conversation?thread=fil');
  assert.equal(history.data.messages.filter(message=>message.direction==='out').length,2);
  assert.equal(history.data.messages.filter(message=>message.direction==='in').length,1);
  const {events}=(await get('/notifications')).data;
  assert.equal(events.filter(e=>e.route.includes('vue=inbox')).length,1);
  assert.match(events[0].title,/envoyé/);
  assert.match(events[1].title,/À valider/);
});

test('Relances à J+3 et J+7 ouvrés du dernier envoi, préférences indépendantes et arrêt au retour fournisseur',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,5,5,10)});
  const env=environment();
  let admin=await login(env),manager=await login(env,'manager');
  const {data:{id}}=await request(env,'/suppliers','POST',sample,admin);
  await documentedSupplier(env,id);
  const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',id);
  const initial=await queue(env,{supplier,content:{subject:'Demande',body:'Bonjour'}});
  await run(env,"UPDATE outreach_queue SET status='sent',sent_at=?,gmail_thread='crm-followup' WHERE id=?",now(),initial);
  await run(env,"INSERT INTO email_threads(gmail_id,supplier_id,updated_at) VALUES ('crm-followup',?,?)",id,now());
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  await run(env,"UPDATE settings SET gmail_test_at=?,mode='automatic',sending_paused=0",now());
  let version='empty',messages=[],sends=0;
  t.mock.method(globalThis,'fetch',async target=>{
    if(target==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture'});
    if(target.endsWith('/messages/send')){sends++;return Response.json({id:'reminder-'+sends,threadId:'crm-followup'});}
    assert.match(target,/threads\/crm-followup\?/);
    return Response.json({historyId:version,messages});
  });
  const at=async(day,hour=10)=>{
    t.mock.timers.setTime(Date.UTC(2026,5,day,hour));
    admin=await login(env);manager=await login(env,'manager');
  };
  const box=async()=> (await request(env,'/messages?box=followups','GET',undefined,manager)).data.list;
  const config={action:'followups',first_days:3,second_days:7,automatic:true,notifications:false};
  await at(9);await gmailCycle(env);assert.equal((await box()).length,0);
  await at(10);await gmailCycle(env);
  const [first]=await box();
  assert.equal(first.kind,'follow7');assert.equal(first.business_wait,3);assert.equal(first.followups_sent,0);
  assert.equal(sends,0);
  assert.equal((await row(env,"SELECT count(*) n FROM notifications WHERE kind='followup'")).n,1);
  const later=new Date(Date.UTC(2026,5,11,10)).toISOString();
  const manage=(item,action,scheduled_at)=>request(env,'/messages/followup','PATCH',
    {id:item.id,version:item.updated_at,action,scheduled_at},manager);
  assert.equal((await manage(first,'postpone',later)).status,200);
  assert.equal((await manage(first,'abandon')).status,409);
  assert.equal((await request(env,'/settings','POST',config,manager)).status,403);
  assert.equal((await request(env,'/settings','POST',config,admin)).status,200);
  await gmailCycle(env);assert.equal(sends,0);
  await at(11);
  version='automatic';
  messages=[{id:'away',payload:{headers:[{name:'From',value:sample.email},{name:'Subject',value:'Out of office'}]}}];
  await Promise.all([gmailCycle(env),gmailCycle(env)]);
  assert.equal(sends,1);
  assert.equal((await row(env,'SELECT replied_at FROM email_threads')).replied_at,null);
  await at(19);await gmailCycle(env);assert.equal((await box()).length,0);
  await at(22);await request(env,'/settings','POST',{...config,automatic:false},admin);
  await gmailCycle(env);
  const [second]=await box();
  assert.equal(second.kind,'follow21');assert.equal(second.business_wait,7);assert.equal(second.followups_sent,1);
  assert.equal((await row(env,"SELECT count(*) n FROM notifications WHERE kind='followup'")).n,1);
  version='human';messages.push({id:'quote',payload:{headers:[{name:'From',value:sample.email},{name:'Subject',value:'Devis pour votre demande'}]}});
  const result=await request(env,'/messages/draft','PATCH',{id:second.id,version:second.updated_at,action:'send-now',authorized:true},admin);
  assert.equal(result.status,409);
  assert.equal(sends,1);
  assert.equal((await row(env,'SELECT status FROM outreach_queue WHERE id=?',second.id)).status,'cancelled');
  assert.equal((await box()).length,0);
});

test('la structure HTML est chargée à la demande depuis le fil CRM associé',async t=>{
  const env=environment(),cookie=await login(env,'manager');
  const {data:{id}}=await request(env,'/suppliers','POST',sample,cookie);
  await run(env,'INSERT INTO email_threads(gmail_id,supplier_id,updated_at) VALUES (?,?,?)','crm-html',id,now());
  await run(env,`INSERT INTO email_messages(gmail_id,gmail_thread,sender,subject,body,classification,received_at)
    VALUES ('html-fixture','crm-html',?,'Catalogue','Texte intact','Catalogue reçu',?)`,sample.email,now());
  const original=()=>request(env,'/messages/original?id=html-fixture','GET',undefined,cookie);
  assert.equal((await original()).status,409);
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  let thread='crm-html',size=50,hasHtml=true;
  const html='<table><tr><td>Coffret test</td></tr></table>';
  const fetch=t.mock.method(globalThis,'fetch',async target=>{
    if(target.endsWith('/token'))return Response.json({access_token:'fixture'});
    assert.ok(target.includes('/messages/html-fixture?'));
    return Response.json({id:'html-fixture',threadId:thread,payload:{parts:[
      {mimeType:'text/html',filename:'pièce.html',body:{data:btoa('Pièce à ignorer')}},
      ...(hasHtml?[{mimeType:'text/html',body:{size,data:btoa(html)}}]:[]),
    ]}});
  });
  assert.equal((await request(env,'/messages/original?id=email-personnel','GET',undefined,cookie)).status,404);
  assert.equal(fetch.mock.callCount(),0);
  assert.equal((await original()).data.html,html);
  assert.equal((await row(env,"SELECT body FROM email_messages WHERE gmail_id='html-fixture'")).body,'Texte intact');
  thread='unrelated';
  assert.equal((await original()).status,409);
  thread='crm-html';size=250001;
  assert.equal((await original()).status,413);
  hasHtml=false;
  assert.equal((await original()).data.html,null);
});

test('Gestion télécharge et importe les pièces du fil CRM, sans accès aux autres messages',async t=>{
  const env=environment(),cookie=await login(env,'manager');
  const supplier=(await request(env,'/suppliers','POST',sample,cookie)).data.id;
  await run(env,"INSERT INTO email_threads(gmail_id,supplier_id,updated_at) VALUES ('fil',?,?)",supplier,now());
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  const csv='name,price\nCreme,12',data=btoa(csv);
  const mail={id:'incoming',threadId:'fil',payload:{headers:[{name:'From',value:sample.email}],
    parts:[{mimeType:'text/plain',body:{data:btoa('Catalogue')}},{parts:[
      {filename:'offres.csv',body:{size:csv.length,attachmentId:'part1'}},
      {filename:'offres.csv',body:{size:csv.length,data}},
      {filename:'test.exe',body:{size:2}},{filename:'lots.pdf',body:{size:9999999}}]}]}};
  t.mock.method(globalThis,'fetch',async target=>{
    if(target.endsWith('/token'))return Response.json({access_token:'fixture'});
    if(target.includes('/threads/fil?'))return Response.json({messages:[mail]});
    if(target.endsWith('/messages/incoming?format=full'))return Response.json(mail);
    assert.ok(target.endsWith('/messages/incoming/attachments/part1'));
    return Response.json({data});
  });
  for(let i=0;i<2;i++)assert.equal((await gmailCycle(env,{manual:true})).state,'Terminé');
  const files=(await request(env,'/messages','GET',undefined,cookie)).data.files;
  assert.equal(files.length,4);
  assert.equal((await request(env,'/messages?box=inbox','GET',undefined,cookie)).data.files.length,4);
  const load=(id,session=cookie)=>app.fetch(new Request(BASE+'/api/gmail/file',{method:'POST',
    headers:{Origin:BASE,Cookie:session,'Content-Type':'application/json'},body:JSON.stringify({id})}),env);
  assert.equal((await load('incoming')).status,404);
  assert.equal((await load(files[0].id,'')).status,401);
  for(const file of files){
    const res=await load(file.id);
    if(file.name.endsWith('csv')){
      assert.match(res.headers.get('Content-Disposition'),/^attachment/);
      assert.equal(await res.text(),csv);
    }else assert.equal(res.status,file.name.endsWith('pdf')?413:415);
  }
  const doc=files.find(f=>f.name.endsWith('csv')).id;
  const save=()=>request(env,'/catalogues','POST',{document_id:doc,import_file:true,offset:0,final:true,
    excerpt:csv,records:[{name:'Creme',unit_price:12}]},cookie);
  assert.equal((await save()).status,200);
  assert.equal((await save()).status,409);
  const catalogue=(await request(env,'/catalogues','GET',undefined,cookie)).data;
  assert.equal(catalogue.quotations[0].supplier_id,supplier);
  mail.threadId='autre';
  assert.equal((await load(doc)).status,409);
});

test('Répondre à tous et transférer conservent les bons destinataires, références et pièces jointes',async t=>{
  const env=environment(),admin=await login(env),manager=await login(env,'manager');
  const {data:{id}}=await request(env,'/suppliers','POST',sample,admin);
  const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',id);
  const initial=await queue(env,{supplier,content:{subject:'Demande',body:'Bonjour'}});
  await run(env,"UPDATE outreach_queue SET status='sent',sent_at=?,gmail_thread='crm-reply' WHERE id=?",now(),initial);
  await run(env,"INSERT INTO email_threads(gmail_id,supplier_id,updated_at,history_id) VALUES ('crm-reply',?,?,'avant-migration')",id,now());
  await run(env,`INSERT INTO email_messages(gmail_id,gmail_thread,sender,subject,body,classification,received_at)
    VALUES ('message-source','crm-reply',?,'Re: Demande','Le catalogue est prêt.','Catalogue reçu',?)`,sample.email,now());
  await run(env,"INSERT INTO documents VALUES ('original-file',?,'catalogue.txt','Gmail','À importer','Fichier de test',?)",id,now());
  await run(env,"INSERT INTO gmail_files VALUES ('original-file','message-source',0,8)");
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  await run(env,'UPDATE settings SET gmail_test_at=? WHERE id=1',now());
  const sent=[];
  t.mock.method(globalThis,'fetch',async (target,init)=>{
    if(target==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture'});
    if(target.endsWith('/messages/send')){
      sent.push(JSON.parse(init.body));
      return Response.json({id:'sent-'+sent.length,threadId:sent.at(-1).threadId??'forward-new'});
    }
    if(target.endsWith('/messages/message-source?format=full'))return Response.json({id:'message-source',threadId:'crm-reply',
      payload:{parts:[{filename:'catalogue.txt',body:{size:8,data:btoa('Original')}}]}});
    assert.match(target,/threads\/crm-reply\?format=full/);
    return Response.json({historyId:'current',messages:[{id:'message-source',payload:{headers:[
      {name:'From',value:'"Ventes, France" <'+sample.email+'>'},{name:'To',value:'mailbox@example.com, other@example.net'},
      {name:'Cc',value:'cc@example.net, CONTACT@SUPPLIER.EXAMPLE.COM'},{name:'Bcc',value:'private@example.net'},
      {name:'Message-ID',value:'<received@example.net>'},{name:'References',value:'<previous@example.net>'},
    ]}}]});
  });
  await gmailCycle(env,{manual:true});
  assert.equal((await row(env,'SELECT count(*) n FROM email_messages')).n,1);
  const compose=(mode,message_id='message-source')=>request(env,'/messages/draft','POST',
    {supplier_id:id,compose:mode,thread:'crm-reply',message_id},manager);
  assert.equal((await compose('reply-all','unrelated')).status,404);
  const {data:{draft}}=await compose('reply-all');
  assert.deepEqual(JSON.parse(draft.recipients),{to:[sample.email,'other@example.net'],cc:['cc@example.net'],bcc:[]});
  const fields={to:sample.email+', other@example.net',cc:'cc@example.net',bcc:'copy@example.net'};
  const patch=(message,action,cookie,extra={})=>request(env,'/messages/draft','PATCH',
    {id:message.id,version:message.updated_at,action,recipients:fields,...extra},cookie);
  assert.equal((await patch(draft,'approve',manager)).status,403);
  assert.equal((await patch(draft,'approve',admin)).status,400);
  const attachment=(version,extra)=>request(env,'/messages/attachment','POST',{id:draft.id,version,...extra},manager);
  assert.equal((await attachment(draft.updated_at,{action:'add',name:'interdit.html',data:'AA=='})).status,415);
  const added=await attachment(draft.updated_at,{action:'add',name:'Tarif été.txt',data:Buffer.from('Tarif local').toString('base64')});
  assert.equal(added.status,200);
  assert.equal(added.data.files[0].size,11);
  assert.equal((await attachment(draft.updated_at,{action:'remove',file_id:added.data.files[0].id})).status,409);
  const updated={...draft,updated_at:added.data.version};
  await run(env,"INSERT INTO suppression_list VALUES ('email','copy@example.net','Exclu',?)",now());
  assert.equal((await patch(updated,'send-now',admin,{authorized:true})).status,409);
  await run(env,"DELETE FROM suppression_list WHERE value='copy@example.net'");
  await run(env,'UPDATE settings SET outreach_mail=3 WHERE id=1');
  assert.equal((await patch(updated,'send-now',admin,{authorized:true})).status,409);
  await run(env,'UPDATE settings SET outreach_mail=10 WHERE id=1');
  assert.equal((await patch(updated,'send-now',admin,{authorized:true})).status,200);
  const raw=Buffer.from(sent[0].raw,'base64url');
  const parsed=await PostalMime.parse(raw);
  assert.equal(sent[0].threadId,'crm-reply');
  assert.match(raw.toString(),/In-Reply-To: <received@example.net>/);
  assert.match(raw.toString(),/References: <previous@example.net>\r\n <received@example.net>/);
  assert.deepEqual(parsed.to.map(x=>x.address),[sample.email,'other@example.net']);
  assert.deepEqual(parsed.cc.map(x=>x.address),['cc@example.net']);
  assert.deepEqual(parsed.bcc.map(x=>x.address),['copy@example.net']);
  assert.equal(parsed.attachments[0].filename,'Tarif été.txt');
  assert.equal(Buffer.from(parsed.attachments[0].content).toString(),'Tarif local');
  assert.equal((await row(env,'SELECT recipient_count FROM outreach_queue WHERE id=?',draft.id)).recipient_count,4);
  const {data:{draft:forward}}=await compose('forward');
  assert.equal(forward.recipient,'');
  assert.match(forward.body,/Le catalogue est prêt/);
  const copied=await request(env,'/messages/attachment','POST',{id:forward.id,version:forward.updated_at,action:'original',file_id:'original-file'},manager);
  assert.equal(copied.status,200);
  assert.equal((await patch({...forward,updated_at:copied.data.version},'send-now',admin,{authorized:true,recipients:{to:'partner@example.net',cc:'',bcc:''}})).status,200);
  assert.equal(sent[1].threadId,undefined);
  assert.doesNotMatch(Buffer.from(sent[1].raw,'base64url').toString(),/In-Reply-To|private@example.net/);
  assert.equal(Buffer.from((await PostalMime.parse(Buffer.from(sent[1].raw,'base64url'))).attachments[0].content).toString(),'Original');
});

test('Gmail synchronise la lecture dans les deux sens uniquement sur les messages CRM',async t=>{
  const env={...environment(),GMAIL_CLIENT_ID:'test-client',GMAIL_CLIENT_SECRET:'fixture'},cookie=await login(env);
  const {data:{id}}=await request(env,'/suppliers','POST',sample,cookie);
  await run(env,'INSERT INTO email_threads(gmail_id,supplier_id,updated_at,history_id) VALUES (?,?,?,?)','crm-thread',id,now(),'historic');
  const scope='https://www.googleapis.com/auth/gmail.modify';
  let history='first',unread=true,refuse=false,changes=0,folder='INBOX',starred=false,fullReads=0;
  const message=()=>({id:'msg-crm',threadId:'crm-thread',labelIds:[folder,unread?'UNREAD':null,starred?'STARRED':null].filter(Boolean),internalDate:String(Date.now()),
    payload:{mimeType:'text/plain',headers:[{name:'From',value:sample.email}],body:{data:btoa('Bonjour')}}});
  t.mock.method(globalThis,'fetch',async (target,init)=>{
    if(target==='https://oauth2.googleapis.com/token')return Response.json(init.body.get('grant_type')==='authorization_code'?
      {access_token:'access',refresh_token:'refresh',scope}:{access_token:'access'});
    if(target.endsWith('/profile'))return Response.json({emailAddress:'mailbox@example.com'});
    if(target.endsWith('/messages/msg-crm/modify')){
      if(refuse)return new Response(null,{status:403});
      const body=JSON.parse(init.body);
      if(body.addLabelIds?.includes('UNREAD'))unread=true;
      if(body.removeLabelIds?.includes('UNREAD'))unread=false;
      if(body.removeLabelIds?.includes('INBOX'))folder=null;
      if(body.addLabelIds?.includes('STARRED'))starred=true;
      changes++;
      return Response.json(message());
    }
    if(target.endsWith('/messages/msg-crm/trash')){folder='TRASH';return Response.json(message());}
    if(target.endsWith('/messages/msg-crm/untrash')){folder='INBOX';return Response.json(message());}
    assert.match(target,/\/threads\/crm-thread\?/);
    if(target.includes('format=full'))fullReads++;
    return Response.json({historyId:history,messages:[message(),{id:'outgoing',labelIds:['SENT']}]});
  });
  const post=(path,body={})=>request(env,path,'POST',body,cookie);
  const get=path=>request(env,path,'GET',undefined,cookie);
  const consent=new URL((await post('/gmail/connect')).data.url);
  assert.equal(consent.searchParams.get('scope'),scope);
  const callback=await app.fetch(new Request(BASE+'/api/gmail/callback?'+new URLSearchParams({state:consent.searchParams.get('state'),code:'fixture'}),
    {headers:{Cookie:cookie}}),env);
  assert.equal(callback.headers.get('Location'),'/parametres?gmail=connected');
  assert.equal((await row(env,'SELECT history_id FROM email_threads')).history_id,null);
  assert.equal((await post('/gmail/sync')).data.connected,true);
  assert.equal((await get('/messages?box=unread')).data.counts.unread,1);
  assert.equal((await post('/messages/review',{id:'msg-crm',reviewed:true})).data.synchronized,true);
  assert.equal(changes,1);
  assert.equal(unread,false);
  assert.equal((await get('/messages?box=unread')).data.counts.unread,0);
  unread=true;history='changed-in-gmail';
  await post('/gmail/sync');
  assert.equal((await get('/dashboard')).data.counts.unread,1);
  assert.equal(fullReads,1);
  refuse=true;
  assert.equal((await post('/messages/review',{id:'msg-crm',reviewed:true})).status,502);
  assert.equal((await get('/dashboard')).data.counts.unread,1);
  assert.equal((await post('/messages/review',{id:'personal-message',reviewed:true})).status,404);
  assert.equal(changes,1);
  refuse=false;
  const organize=action=>post('/messages/organize',{ids:['msg-crm','unknown-id','msg-crm'],action});
  const archived=await organize('archive');
  assert.deepEqual(archived.data,{updated:['msg-crm'],failed:['unknown-id'],synchronized:true});
  assert.equal((await get('/messages?box=inbox')).data.counts.unread,0);
  assert.equal((await get('/messages?box=archive')).data.list[0].gmail_id,'msg-crm');
  await organize('star');
  assert.equal((await get('/messages?box=starred')).data.list[0].gmail_id,'msg-crm');
  await organize('trash');
  assert.equal((await get('/messages?box=trash')).data.list[0].gmail_id,'msg-crm');
  assert.equal((await get('/messages?box=starred')).data.list.length,0);
  await organize('restore');
  assert.equal((await get('/messages?box=unread')).data.list[0].gmail_id,'msg-crm');
  const status=(await get('/gmail/status')).data;
  assert.equal(status.modify,true);
  assert.equal(status.synchronized,1);
  assert.ok(status.last_success);
});

test('Les cycles alternent les activités et adaptent la page aux résultats et aux favoris',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,5,8,7)});
  const env={...environment(),ENABLE_FR_REGISTRY:'1'},queries=[];
  await run(env,"UPDATE search_strategies SET active=0 WHERE id='fr-lots'");
  t.mock.method(globalThis,'fetch',async target=>{
    const params=new URL(target).searchParams;
    queries.push(Object.fromEntries(params));
    return Response.json({total_pages:8,results:[{siren:String(111111110+queries.length),
      nom_complet:'Test '+queries.length,activite_principale:params.get('activite_principale')}]});
  });
  for(let i=0;i<4;i++){
    if(i===2)await run(env,'UPDATE suppliers SET favorite=1');
    assert.equal((await search(env,{slot:'cycle-'+i})).found,1);
    t.mock.timers.tick((i%2?16:8)*3600000);
  }
  assert.notEqual(queries[0].activite_principale,queries[1].activite_principale);
  assert.deepEqual(queries.map(q=>q.page),['1','1','2','2']);
  assert.equal((await row(env,'SELECT count(*) n FROM outreach_queue')).n,0);
});

test('Recherche avec limitation française, relais nordique et suivi Gestion',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,5,8,7)});
  const env={...environment(),ENABLE_FR_REGISTRY:'1',ENABLE_EU_REGISTRY:'1'};
  const cookie=await login(env,'manager');
  const hits=[];
  t.mock.method(globalThis,'fetch',async target=>{
    const host=new URL(target).hostname;
    hits.push(host);
    if(host==='recherche-entreprises.api.gouv.fr')return new Response('Pause',{status:429,headers:{'retry-after':'90'}});
    if(host==='data.brreg.no')return Response.json({page:{totalPages:3},_embedded:{enheter:[
      {navn:'Test AS',organisasjonsnummer:'123456789',organisasjonsform:{kode:'AS'},naeringskode1:{kode:'46.450'}},
      {navn:'Faillite AS',organisasjonsnummer:'223456789',organisasjonsform:{kode:'AS'},naeringskode1:{kode:'46.450'},konkurs:true}]}});
    assert.equal(host,'avoindata.prh.fi');
    return Response.json({totalResults:40,companies:[{businessId:{value:'1234567-8'},names:[{type:'1',name:'Test Oy'}],
      companyForms:[{type:'16'}],mainBusinessLine:{type:'46450'},status:'2',tradeRegisterStatus:'1'}]});
  });
  const result=await search(env,{manual:true});
  assert.equal(result.found,1);
  assert.equal(hits[0],'recherche-entreprises.api.gouv.fr');
  assert.equal(result.state,'Terminé');
  const again=await search(env,{manual:true});
  assert.equal(again.found,1);
  assert.ok(hits.includes('data.brreg.no')&&hits.includes('avoindata.prh.fi'));
  const links=(await request(env,'/sourcing/evidence?q=NO','GET',undefined,cookie)).data;
  assert.equal(links.length,1);
  assert.equal(links[0].name,'Test AS');
  assert.equal(links[0].published,0);
  assert.equal((await request(env,'/sourcing/evidence')).status,401);
  assert.equal((await row(env,'SELECT count(*) n FROM outreach_queue')).n,0);
});

test('Bascule réversible uniquement pour une session Admin authentifiée',async()=>{
  const env=environment(),admin=await login(env),manager=await login(env,'manager');
  const post=(path,cookie)=>request(env,path,'POST',{},cookie);
  assert.equal((await post('/session/admin',manager)).status,403);
  assert.equal((await post('/session/gestion',admin)).status,200);
  assert.equal((await post('/gmail/connect',admin)).status,403);
  assert.equal((await request(env,'/session','GET',undefined,admin)).data.canReturn,true);
  assert.equal((await post('/session/admin',admin)).status,200);
  assert.equal((await request(env,'/session','GET',undefined,admin)).data.role,'admin');
  assert.equal((await post('/session/admin',manager)).status,403);
});

test('Premier contact immédiat sur fiche éligible, pause pendant édition et validation',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,5,8,10)});
  const env=environment(),cookie=await login(env,'manager');
  const pending=[],sends=[];
  const create=(input)=>app.fetch(new Request(BASE+'/api/suppliers',{method:'POST',
    headers:{Origin:BASE,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(input)}),env,
    {waitUntil(p){pending.push(p);}});
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  await run(env,"UPDATE settings SET gmail_test_at=?,mode='automatic',sending_paused=0",now());
  t.mock.method(globalThis,'fetch',async target=>{
    if(target.endsWith('/token'))return Response.json({access_token:'fixture'});
    if(target.endsWith('/messages/send')){
      sends.push(target);return Response.json({id:'m'+sends.length,threadId:'t'+sends.length});
    }
    return Response.json({messages:[]});
  });
  const first=await create(sample);
  assert.equal(first.status,200);
  await Promise.all(pending);
  assert.equal(sends.length,0);
  const {id}=await first.json();
  await documentedSupplier(env,id);
  const verified=await app.fetch(new Request(BASE+'/api/suppliers/'+id,{method:'PATCH',headers:{Origin:BASE,Cookie:cookie,'Content-Type':'application/json'},
    body:JSON.stringify({status:'Qualifié'})}),env,{waitUntil(p){pending.push(p);}});
  assert.equal(verified.status,200);
  await Promise.all(pending);
  assert.equal(sends.length,1);
  const extra={...sample,legal_name:'Autre SARL',website:'https://autre.example',email:'info@autre.example'};
  await run(env,"UPDATE settings SET mode='review'");
  assert.equal((await create(extra)).status,200);
  const draft=await row(env,"SELECT * FROM outreach_queue WHERE status='draft'");
  const change=(action,body)=>request(env,'/messages/draft','PATCH',{id:draft.id,action,body},cookie);
  assert.equal((await change('hold')).status,200);
  assert.equal((await change('save','Contenu corrigé')).status,200);
  await run(env,"UPDATE settings SET mode='automatic'");
  await gmailCycle(env);
  assert.equal(sends.length,1);
  assert.equal((await change('approve')).status,200);
  await gmailCycle(env);
  assert.equal(sends.length,2);
  assert.equal((await change('hold')).status,409);
  await create({...extra,legal_name:'Sans preuve',website:'',email:'info@trois.example',published:false});
  assert.equal((await row(env,'SELECT count(*) n FROM outreach_queue')).n,2);
});

test('Veille continue, marques premium et coréennes',async()=>{
  const env=environment();
  const {nextSearch}=await import('../worker/overview.js');
  const settings=await row(env,'SELECT * FROM settings');
  assert.equal(nextSearch(settings,new Date('2026-06-08T22:17:00Z')),'2026-06-08T22:30:00.000Z');
  assert.equal(nextSearch({...settings,automation_paused:1}),null);
  assert.equal((await row(env,"SELECT count(*) n FROM brands WHERE active=1 AND priority=1 AND name IN ('La Mer','SkinCeuticals','Beauty of Joseon','Sulwhasoo')")).n,4);
});

test('Compteurs fournisseurs et messagerie paginée, messages internes séparés',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,5,8,22,30)});
  const env=environment(),cookie=await login(env,'manager');
  const get=async path=>{
    const response=await request(env,path,'GET',undefined,cookie);
    assert.equal(response.status,200);
    return response.data;
  };
  await run(env,"UPDATE settings SET mode='automatic'");
  const id=(await request(env,'/suppliers','POST',{...sample,status:'À vérifier'},cookie)).data.id;
  assert.equal((await get('/dashboard')).counts.queued,0);
  for(let n=0;n<2;n++)assert.equal((await request(env,'/suppliers/'+id,'PATCH',{status:'À contacter'},cookie)).status,200);
  assert.equal((await get('/dashboard')).counts.queued,1);
  const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',id);
  const content={subject:'Conditions pro',body:'Bonjour'};
  for(let n=0;n<103;n++)await queue(env,{supplier,kind:'reply',content});
  await queue(env,{kind:'test',recipient:'test@example.com',content});
  await run(env,"UPDATE outreach_queue SET status='sent',sent_at=?,dispatch_day='2026-06-09' WHERE kind<>'initial'",now());
  await queue(env,{supplier,kind:'reply',content});
  const counts=(await get('/dashboard')).counts;
  assert.deepEqual([counts.sent,counts.today,counts.used_total,counts.review,counts.queued],[103,103,104,1,1]);
  const sent=await get('/messages?box=sent&q=CONDITIONS');
  assert.equal(sent.list.length,25);
  assert.equal(sent.more,true);
  assert.deepEqual(sent.counts,counts);
  assert.equal((await get('/messages?box=sent&offset=100&supplier='+id)).list.length,3);
  assert.equal((await get('/messages?box=sent&q=introuvable')).list.length,0);
  assert.equal((await get('/messages?box=internal')).list[0].kind,'test');
  assert.equal((await get('/messages?box=review')).list[0].kind,'reply');
  assert.equal((await get('/messages?box=queued')).list[0].kind,'initial');
});

test('Web Push authentifié, test chiffré, suivi des adresses et expiration',async t=>{
  const env=environment(),cookie=await login(env,'manager');
  const push=(action,subscription)=>request(env,'/push','POST',{action,subscription},cookie);
  assert.equal((await request(env,'/push','POST',{action:'key'})).status,401);
  const key=(await push('key')).data.key;
  assert.equal(key.length,87);
  assert.equal((await push('key')).data.key,key);
  const subscription={endpoint:'https://web.push.apple.com/abc',keys:{auth:Buffer.alloc(16,3).toString('base64url'),p256dh:key}};
  assert.equal((await push('subscribe',{...subscription,endpoint:'https://web.push.apple.com.example.org/test'})).status,400);
  const {deliver}=await import('../worker/push.js');
  let status=201,calls=0;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url,subscription.endpoint);
    assert.equal(init.redirect,'manual');
    assert.match(init.headers.authorization,/vapid/i);
    assert.equal(init.headers['content-encoding'],'aes128gcm');
    assert.equal(init.body.byteLength,4096);
    calls++;
    return new Response('',{status});
  });
  assert.equal((await push('subscribe',subscription)).data.active,true);
  assert.equal(calls,1);
  const admin=await login(env);
  assert.deepEqual((await request(env,'/push','POST',{action:'status',subscription},admin)).data,{active:false,otherRole:true});
  const {data:{id}}=await request(env,'/suppliers','POST',{name:'Contact',country:'FR',status:'À vérifier',details:{contactSearch:'pending'}},cookie);
  assert.equal((await row(env,'SELECT count(*) n FROM notifications')).n,0);
  for(let i=0;i<2;i++)await run(env,"UPDATE suppliers SET details=json_set(details,'$.contactSearch','missing') WHERE id=?",id);
  assert.equal((await row(env,'SELECT count(*) n FROM notifications')).n,1);
  await deliver(env);await deliver(env);
  assert.equal(calls,2);
  await run(env,"INSERT INTO notifications(title,route,kind) VALUES('Réponse reçue','/messagerie?vue=inbox','reply')");
  await request(env,'/notifications','POST',{action:'preferences',enabled:{reply:false}},cookie);
  await deliver(env);
  assert.equal(calls,2);
  await request(env,'/notifications','POST',{action:'preferences',enabled:{reply:true}},cookie);
  await run(env,"INSERT INTO notifications(title,route,kind) VALUES('Réponse suivante','/messagerie?vue=inbox','reply')");
  status=503;
  await deliver(env);
  assert.equal((await push('status',subscription)).data.lastStatus,'503');
  status=410;
  await deliver(env);
  assert.equal(calls,3);
  await run(env,'UPDATE push_devices SET retry_at=NULL');
  await deliver(env);
  assert.equal(calls,4);
  assert.equal((await push('status',subscription)).data.active,false);
  assert.deepEqual((await push('subscribe',subscription)).data,{active:false,expired:true});
  status=403;
  const rejected=await push('subscribe',subscription);
  assert.equal(rejected.status,502);
  assert.match(rejected.data.error,/HTTP 403/);
});

test('Le centre conserve les lectures et préférences par espace, avec catégories et navigation',async()=>{
  const env=environment(),manager=await login(env,'manager'),admin=await login(env);
  const {data:{id}}=await request(env,'/suppliers','POST',sample,manager);
  await run(env,"INSERT INTO email_threads(gmail_id,supplier_id,updated_at) VALUES ('notify-thread',?,?)",id,now());
  const add=kind=>run(env,`INSERT INTO email_messages(gmail_id,gmail_thread,sender,subject,body,classification,received_at)
    VALUES (?,'notify-thread','contact@example.com','Objet','Contenu',?,?)`,kind,kind,now());
  await add('Catalogue reçu');await add('Devis reçu');
  const get=async(cookie,view='unread')=>(await request(env,'/notifications?view='+view,'GET',undefined,cookie)).data;
  const {events,unread,latest}=await get(manager);
  assert.equal(unread,2);
  assert.deepEqual(events.map(e=>e.kind),['quote','catalogue']);
  assert.match(events[0].route,new RegExp('supplier='+id+'$'));
  const update=(body,cookie=manager)=>request(env,'/notifications','POST',body,cookie);
  await update({action:'read',id:events[0].id});
  assert.equal((await get(manager)).unread,1);
  assert.equal((await get(admin)).unread,2);
  await update({action:'preferences',enabled:{catalogue:false}});
  assert.equal((await get(manager)).unread,0);
  assert.equal((await get(manager,'all')).events.length,2);
  assert.deepEqual(await get(manager,'summary'),{unread:0,latest:null});
  await add('Réponse à analyser manuellement');
  await update({action:'read-through',id:latest},admin);
  assert.equal((await get(admin)).unread,1);
  assert.equal((await update({action:'preferences',enabled:{unknown:true}})).status,400);
  await run(env,'UPDATE suppliers SET risk=65 WHERE id=?',id);
  await run(env,'UPDATE suppliers SET risk=67 WHERE id=?',id);
  const risks=(await get(admin)).events.filter(event=>event.kind==='risk');
  assert.equal(risks.length,1);
  assert.equal(risks[0].route,'/fournisseurs/'+id+'?section=verification');
});

test('La suspension de la prospection conserve la file et le cron relève encore Gmail',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,5,8,10,1)});
  const env={...environment(),ENABLE_FR_REGISTRY:'1'},cookie=await login(env);
  const post=(path,body)=>request(env,path,'POST',body,cookie);
  const {data:{id}}=await post('/suppliers',sample);
  const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',id);
  const pending=await queue(env,{supplier,kind:'reply',content:{subject:'Demande',body:'Bonjour'}});
  await run(env,"UPDATE outreach_queue SET status='approved' WHERE id=?",pending);
  await run(env,'INSERT INTO email_threads(gmail_id,supplier_id,updated_at) VALUES (?,?,?)','crm-thread',id,now());
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  await run(env,"UPDATE settings SET gmail_test_at=?,mode='review',sending_paused=0",now());
  let fetches=0,sends=0,pauseOnToken=true;
  t.mock.method(globalThis,'fetch',async target=>{
    if(target==='https://oauth2.googleapis.com/token'){
      if(pauseOnToken){pauseOnToken=false;await post('/settings',{action:'pause-all'});}
      return Response.json({access_token:'fixture'});
    }
    if(target.endsWith('/messages/send')){sends++;return Response.json({id:'sent',threadId:'crm-thread'});}
    assert.match(target,/\/threads\/crm-thread\?/);
    fetches++;
    return Response.json({messages:[]});
  });
  await app.scheduled({cron:'1,16,31,46 * * * *',scheduledTime:Date.now()},env);
  assert.equal(sends,0);
  assert.equal((await row(env,'SELECT status FROM outreach_queue WHERE id=?',pending)).status,'approved');
  assert.equal((await request(env,'/sourcing','GET',undefined,cookie)).data.paused,true);
  await app.scheduled({cron:'*/15 * * * *',scheduledTime:Date.now()-60000},env);
  assert.equal((await row(env,"SELECT count(*) n FROM agent_runs WHERE kind='Planifié'")).n,0);
  t.mock.timers.tick(15*60000);
  await app.scheduled({cron:'1,16,31,46 * * * *',scheduledTime:Date.now()},env);
  assert.equal(fetches,2);
  assert.equal(sends,0);
  const resumed=await post('/settings',{action:'resume-automation'});
  assert.equal(resumed.data.automation_paused,0);
  assert.equal(resumed.data.sending_paused,0);
  await gmailCycle(env);
  assert.equal(sends,1);
});

test('L’envoi immédiat hors créneau n’autorise un risque commercial que sur confirmation Admin',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,5,7,23)});
  const env=environment(),admin=await login(env),manager=await login(env,'manager');
  const created=await request(env,'/suppliers','POST',{...sample,name:'Grossiste britannique fictif',country:'GB',status:'Qualifié'},admin);
  assert.equal(created.status,200);
  const id=created.data.id;
  const draft=(await request(env,'/messages/draft','POST',{supplier_id:id},admin)).data;
  const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',id);
  assert.equal(supplier.risk,60);
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  await run(env,"UPDATE settings SET gmail_test_at=?,mode='manual',sending_paused=1,automation_paused=1",now());
  let sends=0;
  t.mock.method(globalThis,'fetch',async target=>{
    if(target==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture'});
    assert.match(target,/\/messages\/send$/);
    sends++;
    return Response.json({id:'sent',threadId:'crm-thread'});
  });
  const send=async (cookie,extra={})=>{
    const item=await row(env,'SELECT * FROM outreach_queue WHERE id=?',draft.id);
    return request(env,'/messages/draft','PATCH',{id:item.id,version:item.updated_at,action:'send-now',authorized:true,
      supplier_version:supplier.updated_at,...extra},cookie);
  };
  assert.equal((await send(manager,{exceptional:true})).status,403);
  assert.match((await send(admin)).data.error,/risque/);
  await run(env,"INSERT INTO compliance_checks VALUES ('supplier',?,'Authenticité','risk','À vérifier',?)",id,now());
  assert.match((await send(admin,{exceptional:true})).data.error,/conformité/);
  await run(env,'DELETE FROM compliance_checks WHERE owner_id=?',id);
  await run(env,"INSERT INTO suppression_list VALUES ('email',?,'Opposition',?)",supplier.email,now());
  assert.match((await send(admin,{exceptional:true})).data.error,/exclu des envois/);
  await run(env,'DELETE FROM suppression_list WHERE value=?',supplier.email);
  const results=await Promise.all([send(admin,{exceptional:true}),send(admin,{exceptional:true})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(sends,1);
  assert.equal((await row(env,'SELECT gmail_id FROM outreach_queue WHERE id=?',draft.id)).gmail_id,'sent');
  assert.equal((await row(env,'SELECT risk FROM suppliers WHERE id=?',id)).risk,60);
  assert.equal((await row(env,"SELECT count(*) n FROM audit_logs WHERE action='outreach.exceptional-contact'")).n,1);
});

test('Un envoi programmé peut être modifié et annulé, puis part une fois après son échéance et la reprise',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,5,7,23)});
  const env=environment(),admin=await login(env),manager=await login(env,'manager');
  const {data:{id}}=await request(env,'/suppliers','POST',sample,admin);
  const draft=(await request(env,'/messages/draft','POST',{supplier_id:id},admin)).data;
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  await run(env,"UPDATE settings SET gmail_test_at=?,mode='manual',sending_paused=1",now());
  let sends=0;
  t.mock.method(globalThis,'fetch',async target=>{
    if(target==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture'});
    if(target.endsWith('/messages/send')){sends++;return Response.json({id:'scheduled-message',threadId:'crm-thread'});}
    assert.match(target,/\/threads\/crm-thread\?/);
    return Response.json({messages:[]});
  });
  const at=new Date(Date.now()+15*60000).toISOString();
  const change=async (action,cookie=admin,extra={})=>{
    const item=await row(env,'SELECT updated_at FROM outreach_queue WHERE id=?',draft.id);
    return request(env,'/messages/draft','PATCH',{id:draft.id,version:item.updated_at,action,authorized:true,scheduled_at:at,...extra},cookie);
  };
  assert.equal((await change('schedule',manager)).status,403);
  assert.equal((await change('schedule',admin,{scheduled_at:now()})).status,400);
  assert.equal((await change('schedule')).status,200);
  const later=new Date(Date.now()+30*60000).toISOString();
  assert.equal((await change('schedule',admin,{scheduled_at:later})).status,200);
  const scheduled=await request(env,'/messages?box=scheduled','GET',undefined,admin);
  assert.equal(scheduled.data.list[0].scheduled_at,later);
  assert.equal((await change('unschedule')).status,200);
  const saved=await row(env,'SELECT status,held FROM outreach_queue WHERE id=?',draft.id);
  assert.deepEqual({...saved},{status:'draft',held:1});
  assert.equal((await change('schedule')).status,200);
  await gmailCycle(env);
  assert.equal(sends,0);
  await request(env,'/settings','POST',{action:'pause-all'},admin);
  t.mock.timers.tick(20*60000);
  await gmailCycle(env);
  assert.equal(sends,0);
  await request(env,'/settings','POST',{action:'resume-automation'},admin);
  await Promise.all([gmailCycle(env),gmailCycle(env)]);
  assert.equal(sends,1);
  const sent=await request(env,'/messages?box=sent','GET',undefined,admin);
  assert.equal(sent.data.list[0].dispatch_mode,'scheduled');
  assert.equal(sent.data.counts.sent_scheduled,1);
});

test('Passage à contacter sans preuve, puis fiche vérifiée en horaire ouvré',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,5,8,10)});
  const env=environment(),cookie=await login(env,'manager'),pending=[],sent=[];
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  await run(env,"UPDATE settings SET gmail_test_at=?,mode='automatic',sending_paused=0",now());
  t.mock.method(globalThis,'fetch',async target=>{
    if(target.endsWith('/token'))return Response.json({access_token:'fixture'});
    assert.ok(target.endsWith('/messages/send'));
    sent.push(target);
    return Response.json({id:'m1',threadId:'t1'});
  });
  const {data:{id}}=await request(env,'/suppliers','POST',{name:sample.name,country:'FR',status:'À vérifier'},cookie);
  await request(env,'/suppliers/'+id,'PATCH',{status:'À contacter'},cookie);
  assert.equal((await row(env,"SELECT json_extract(details,'$.contactSearch') state FROM suppliers")).state,'pending');
  assert.equal((await row(env,'SELECT count(*) n FROM outreach_queue')).n,0);
  assert.equal((await request(env,'/suppliers/'+id,'PATCH',{...sample,status:'Qualifié'},cookie)).status,200);
  await documentedSupplier(env,id);
  for(let i=0;i<2;i++){
    const response=await app.fetch(new Request(BASE+'/api/suppliers/'+id,{method:'PATCH',
      headers:{Origin:BASE,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify({...sample,status:'À contacter'})}),env,{waitUntil(p){pending.push(p);}});
    assert.equal(response.status,200);
    await Promise.all(pending);
  }
  assert.equal(sent.length,1);
});

test('Estimation du premier contact avec file, week-end, heure d’été, plafond et pause',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,2,27,17,5)});
  const env=environment(),cookie=await login(env,'manager');
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)','mailbox@example.com',await seal(env,{refresh:'fixture'}),now());
  await run(env,"UPDATE settings SET gmail_test_at=?,mode='automatic',sending_paused=0",now());
  const create=async data=>(await request(env,'/suppliers','POST',data,cookie)).data.id;
  const forecast=async id=>(await request(env,'/suppliers/'+id,'GET',undefined,cookie)).data.estimate;
  const id=await create(sample);
  t.mock.timers.tick(1000);
  const other=await create({...sample,name:'Autre',website:'https://autre.example',legal_name:'Autre',email:'pro@autre.example'});
  await documentedSupplier(env,id);
  await documentedSupplier(env,other);
  assert.equal((await forecast(id)).at,'2026-03-30T07:01:00.000Z');
  assert.equal((await forecast(other)).at,'2026-03-30T07:16:00.000Z');
  await run(env,'UPDATE settings SET max_new=1');
  assert.equal((await forecast(other)).at,'2026-03-31T07:01:00.000Z');
  await run(env,'UPDATE outreach_queue SET held=1 WHERE supplier_id=?',id);
  assert.equal(await forecast(id),null);
  assert.equal((await forecast(other)).at,'2026-03-30T07:01:00.000Z');
  await run(env,'UPDATE settings SET sending_paused=1');
  assert.equal(await forecast(other),null);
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
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)',env.GMAIL_ACCOUNT,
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
    website:'https://weak.example.com',email:'contact@weak.example.com',details:{...sample.details,contactEvidence:'https://weak.example.com/contact',products:''}};
  const other=await request(env,'/suppliers','POST',weak,cookie);
  await documentedSupplier(env,data.id);
  await documentedSupplier(env,other.data.id);
  await run(env,'INSERT INTO gmail_connection VALUES (1,?,?,?)',env.GMAIL_ACCOUNT,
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
