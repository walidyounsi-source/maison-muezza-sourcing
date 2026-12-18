import {deliver,device} from './push.js';
import {notificationCenter,updateNotifications} from './notifications.js';
import {listAccess,passkeyAction,relyingParty,revokeAccess} from './passkeys.js';
import {conversation,mailbox,delivery} from './mailbox.js';
import {AppError,audit,q,readBody,row,rows,run,supplierScores,supplierAssessmentJoins} from './db.js';
import {BLOCKED_STATUS,CHECKS,draft,email,list,MARKET,now,text,url,uuid} from './domain.js';
import {estimateContact,firstContact,downloadFile,completeOAuth,disconnect,gmailAccount,gmailConfigured,gmailCycle,gmailStatus,organizeMessages,originalMessage,queue,recipientsExcluded,reviewMessage,sendNow,signedBody,startOAuth,suppress,testMail} from './gmail.js';
import {allRecipients,attachmentLimit,changeOutgoingFile,draftVersion,mailRecipients,originalFiles,outgoingFiles,recipientLimit,recipientsFromForm,replyRecipients} from './mail-compose.js';
import {manageFollowup} from './followups.js';
import {overview,reports,nextSearch} from './overview.js';
import {systemInformation} from './system.js';
import {due,EXTRA_CRON,GMAIL_CRON,quotas,SOURCE_CRON,TIERS} from './operations.js';
import {b64,sameOrigin,session,sessionCookie,sha64,signIn} from './security.js';
import {approvedSource,saveSupplier,search,sourcingQueries,storeLead,verifyFrenchRegistry} from './sourcing.js';
import {lotLabels} from './lots.js';
import {evidenceFor,saveManualVerification,verificationCriteria} from './verification.js';
import {parseSupplier} from './db.js';

const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer'};
const json=(value,status=200,extra={})=>new Response(JSON.stringify(value),{status,headers:{...headers,...extra}});
const brandRows=env=>rows(env,'SELECT * FROM brands ORDER BY priority,name LIMIT 150');
const findSupplier=async(env,id)=>{
  const result=await row(env,`SELECT s.*,${supplierScores} FROM suppliers s ${supplierAssessmentJoins} WHERE s.id=?`,id);
  if(!result) throw new AppError(404,'Fournisseur introuvable');
  return parseSupplier(result);
};
const admin=actor=>{if(actor.role!=='admin') throw new AppError(403,'Rôle administrateur requis');};
const isLocal=request=>['localhost','127.0.0.1'].includes(new URL(request.url).hostname);
const validId=value=>text(value,120);
const count=(value,min,max)=>{
  const parsed=Number(value);
  if(!Number.isInteger(parsed)||parsed<min||parsed>max) throw new AppError(400,'Valeur hors limites');
  return parsed;
};
const numeric=value=>{
  if(value===''||value===null||value===undefined) return null;
  const parsed=Number(String(value).replace(',','.'));
  if(!Number.isFinite(parsed)||parsed<0||parsed>1e10) throw new AppError(400,'Montant ou quantité invalide');
  return parsed;
};

async function updateSettings(env,b,actor) {
  const settings=await row(env,'SELECT * FROM settings WHERE id=1');
  if(b.action==='pause') {
    await run(env,'UPDATE settings SET sending_paused=1 WHERE id=1');
  } else if(b.action==='pause-all') {
    await run(env,'UPDATE settings SET automation_paused=1 WHERE id=1');
  } else if(b.action==='resume-automation'||b.action==='resume-search') {
    await run(env,'UPDATE settings SET automation_paused=0 WHERE id=1');
  } else if(b.action==='clear-fault') {
    admin(actor);
    if(await row(env,"SELECT id FROM outreach_queue WHERE status IN ('uncertain','sending') LIMIT 1"))
      throw new AppError(409,'Vérifier les envois incertains avant de lever l’incident');
    await run(env,'UPDATE settings SET send_fault=NULL,sending_paused=1 WHERE id=1');
  } else if(b.action==='report-mail') {
    admin(actor);
    await run(env,'UPDATE settings SET report_mail=? WHERE id=1',Number(b.enabled===true));
  } else if(b.action==='followups') {
    admin(actor);
    if(typeof b.automatic!=='boolean'||typeof b.notifications!=='boolean')throw new AppError(400,'Choisissez les préférences de relance.');
    await run(env,'UPDATE settings SET followup_first_days=?,followup_second_days=?,followup_auto=?,followup_notifications=? WHERE id=1',
      count(b.first_days,1,30),count(b.second_days,1,30),Number(b.automatic),Number(b.notifications));
  } else if(b.action==='qualification') {
    admin(actor);
    await run(env,'UPDATE settings SET opportunity_threshold=? WHERE id=1',count(b.threshold,35,100));
  } else if(b.action==='simulation') {
    admin(actor);
    await run(env,'UPDATE settings SET simulation=?,sending_paused=1 WHERE id=1',Number(b.enabled===true));
  } else if(b.action==='outreach-limits') {
    admin(actor);
    const tier=count(b.tier,0,TIERS.length-1);
    const [maxNew,maxMail]=TIERS[tier];
    const newLimit=count(b.outreach_new,1,maxNew),mailLimit=count(b.outreach_mail,newLimit,maxMail);
    if(tier>settings.outreach_tier+1) throw new AppError(409,'Progressez par paliers successifs');
    if(tier>settings.outreach_tier || newLimit>(settings.outreach_new??settings.max_new) || mailLimit>(settings.outreach_mail??settings.max_mail)) {
      const health=await row(env,`SELECT (SELECT count(*) FROM outreach_queue WHERE status IN ('uncertain','sending')) unresolved,
        (SELECT count(*) FROM email_messages WHERE classification='Adresse invalide' AND received_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 days')) rejected`);
      if(b.authorized!==true||!settings.gmail_test_at||settings.send_fault||health.unresolved||health.rejected>=2||
         !await row(env,'SELECT id FROM gmail_connection WHERE id=1'))
        throw new AppError(409,'Vérifiez Gmail, les incidents et l’historique avant de confirmer l’augmentation');
    }
    await run(env,'UPDATE settings SET outreach_tier=?,outreach_new=?,outreach_mail=? WHERE id=1',tier,newLimit,mailLimit);
  } else if(b.action==='mode') {
    admin(actor);
    if(!['manual','review','automatic'].includes(b.mode)) throw new AppError(400,'Mode inconnu');
    if(b.mode!=='manual'&&(!settings.gmail_test_at||settings.send_fault||settings.automation_paused||settings.simulation||
      !await row(env,'SELECT id FROM gmail_connection WHERE id=1')||b.authorized!==true))
      throw new AppError(409,'Connexion, test Gmail et autorisation explicite requis. Vérifiez les suspensions.');
    if(b.mode!=='manual'&&await row(env,"SELECT id FROM outreach_queue WHERE status IN ('uncertain','sending') LIMIT 1"))
      throw new AppError(409,'Un envoi est encore en cours de vérification');
    await run(env,'UPDATE settings SET mode=?,sending_paused=? WHERE id=1',b.mode,Number(b.mode==='manual'));
  } else {
    const countries=[...new Set(list(b.countries).map(c=>c.toUpperCase()))].slice(0,40);
    if(!countries.every(c=>/^[A-Z]{2}$/.test(c))) throw new AppError(400,'Utilisez des codes pays ISO à deux lettres');
    const sourceMinutes=count(b.source_minutes??settings.source_minutes,15,1440);
    const gmailMinutes=count(b.gmail_minutes??settings.gmail_minutes,15,120);
    if(![15,30,60,120,360,720,1440].includes(sourceMinutes)||![15,30,60,120].includes(gmailMinutes))
      throw new AppError(400,'Fréquence non prise en charge');
    await run(env,`UPDATE settings SET source_minutes=?,gmail_minutes=?,source_limit=?,gmail_limit=?,signature=?,countries=?,target_price=?,focus=? WHERE id=1`,
      sourceMinutes,gmailMinutes,count(b.source_limit??settings.source_limit,1,1000),count(b.gmail_limit??settings.gmail_limit,1,1000),
      settings.signature,countries.join(','),numeric(b.target_price),text(b.focus,160));
  }
  await audit(env,actor.role,'settings.update',text(b.action,80));
  return row(env,'SELECT * FROM settings WHERE id=1');
}

function validateContact(input){
  if(!input.published)return;
  if(!email(input.email)||!url(text(input.details?.contactEvidence,500)))
    throw new AppError(400,'Vérifiez l’adresse professionnelle et le lien HTTPS de publication.');
  if(input.status!=='À contacter')return;
  const zone=text(input.details?.timezone,80)||MARKET[text(input.country,2).toUpperCase()]?.[1];
  try{
    if(!zone)throw new Error();
    new Intl.DateTimeFormat('fr',{timeZone:zone});
  }catch{
    throw new AppError(400,'Renseignez le fuseau horaire IANA dans les informations complémentaires pour ce pays.');
  }
}

async function supplierRoute(env,id,method,b,actor,ctx) {
  if(method==='GET') {
    const supplier=await findSupplier(env,id);
    const gate=await delivery(env);
    const initial=await row(env,"SELECT id,status,held,recipient,sent_at,created_at,error FROM outreach_queue WHERE supplier_id=? AND kind='initial'",id);
    return {supplier,delivery:gate,initial,estimate:await estimateContact(env,initial,gate),opportunityScore:await row(env,'SELECT * FROM supplier_opportunity_scores WHERE id=?',id),
      verifications:await evidenceFor(env,id),verificationCriteria,registryAvailable:env.ENABLE_FR_REGISTRY==='1'&&supplier.country==='FR'&&/^\d{9}(?:\d{5})?$/.test(supplier.registry),
      sources:await rows(env,'SELECT * FROM supplier_sources WHERE supplier_id=? ORDER BY checked_at DESC LIMIT 40',id),
      check:await rows(env,"SELECT * FROM compliance_checks WHERE owner_type='supplier' AND owner_id=?",id),
      docs:await rows(env,'SELECT * FROM documents WHERE supplier_id=? ORDER BY created_at DESC LIMIT 30',id),
      exchanges:await rows(env,`SELECT id,subject,status,kind,created_at,sent_at,body FROM outreach_queue WHERE supplier_id=? ORDER BY created_at DESC LIMIT 30`,id),
      replies:await rows(env,`SELECT m.* FROM email_messages m JOIN email_threads t ON t.gmail_id=m.gmail_thread WHERE t.supplier_id=? ORDER BY received_at DESC LIMIT 30`,id),
    };
  }
  if(method==='PATCH') {
    const supplier=await findSupplier(env,id);
    const input={...supplier,...b,details:{...supplier.details,...b.details}};
    if(b.status==='À contacter'&&(!input.published||!input.email||!input.details.contactEvidence||!input.details.outreachBasis)){
      input.details.contactSearch='pending';
      input.published=false;
    }
    if(input.published&&b.published)validateContact(input);
    await saveSupplier(env,input,await brandRows(env),id);
    if(url(b.source)) await run(env,'INSERT OR IGNORE INTO supplier_sources VALUES (?,?,?,?)',id,url(b.source),now(),'Source ajoutée par un utilisateur');
    if(BLOCKED_STATUS.includes(input.status)) await suppress(env,'supplier',id,input.status);
    await audit(env,actor.role,'supplier.update',id);
    if(b.status==='À contacter'||b.status==='Qualifié'||b.published&&(!supplier.published||!supplier.details.outreachBasis||supplier.risk>=60||!supplier.country))await firstContact(env,id,ctx);
    return findSupplier(env,id);
  }
  throw new AppError(405,'Méthode non autorisée');
}

async function api(env,request,path,params,actor,ctx) {
  const method=request.method;
  const b=['POST','PATCH','PUT','DELETE'].includes(method)?await readBody(request,path==='/messages/attachment'?1450000:undefined):{};
  const get=method==='GET';
  const post=method==='POST';

  if(path==='/dashboard'&&get) return overview(env);
  if(path==='/suppliers'&&get) return (await rows(env,`SELECT s.*,${supplierScores} FROM suppliers s ${supplierAssessmentJoins}
    WHERE (?='' OR lower(name||' '||legal_name||' '||brands||' '||domain||' '||email) LIKE '%'||lower(?)||'%')
    AND (?='' OR status=?) AND (?='' OR country=?) AND (?='' OR category=?)
    AND (?='' OR lower(brands) LIKE '%'||lower(?)||'%')
    AND (?=0 OR a.auto_verified=0)
    ORDER BY favorite DESC,created_at DESC LIMIT 100 OFFSET ?`,
      ...['q','status','country','category','brand'].flatMap(k=>Array(2).fill(text(params.get(k),180))),
      Number(params.get('review')==='1'),Math.min(10000,Math.max(0,Number.parseInt(params.get('offset'))||0)))).map(parseSupplier);
  if(path==='/suppliers'&&post) {
    validateContact(b);
    const result=await saveSupplier(env,b,await brandRows(env));
    if(url(b.source)) await run(env,'INSERT OR IGNORE INTO supplier_sources VALUES (?,?,?,?)',
      result.id,url(b.source),now(),'Source ajoutée par un utilisateur');
    await audit(env,actor.role,'supplier.create',result.id);
    await firstContact(env,result.id,ctx);
    return result;
  }
  if(path==='/suppliers/import'&&post) {
    if(!Array.isArray(b.records)||!b.records.length||b.records.length>15) throw new AppError(400,'Importer 1 à 15 lignes par lot');
    const brands=await brandRows(env);
    let imported=0,duplicates=0;
    const rejected=[];
    for (const [index,input] of b.records.entries()) {
      try {
        const {id,created}=await saveSupplier(env,{...input,details:{...input.details,contactSearch:'manual'},status:'À vérifier',published:0},brands,null,true);
        if(created) imported++; else duplicates++;
        if(url(input.source)) await run(env,'INSERT OR IGNORE INTO supplier_sources VALUES (?,?,?,?)',id,url(input.source),now(),'Import CSV');
      } catch(error) {
        if(!(error instanceof AppError)) throw error;
        rejected.push({line:index+2,error:error.message});
      }
    }
    await audit(env,actor.role,'supplier.import',String(imported));
    return {imported,duplicates,rejected};
  }
  if(path==='/suppliers/export'&&get){
    return rows(env,`SELECT name,legal_name,website,country,category,email,registry,brands,status,p.opportunity_score AS score,a.confidence,a.risk,a.level AS reliability,
      json_extract(details,'$.city') AS city,json_extract(details,'$.phone') AS phone,updated_at FROM suppliers s ${supplierAssessmentJoins}
      ORDER BY name LIMIT 5000`);
  }
  if(/^\/suppliers\/[^/]+$/.test(path)) return supplierRoute(env,path.split('/').at(-1),method,b,actor,ctx);
  if(/^\/suppliers\/[^/]+\/verification$/.test(path)&&post){
    const supplier=await findSupplier(env,path.split('/')[2]);
    if(b.action==='registry')return verifyFrenchRegistry(env,supplier,actor);
    if(b.action==='record')return saveManualVerification(env,supplier,b,actor);
    throw new AppError(400,'Action de vérification inconnue');
  }

  if(path==='/brands'&&get) return brandRows(env);
  if(path==='/brands/products'&&get) return rows(env,`SELECT p.*,b.id AS tracked FROM products p
    LEFT JOIN brands b ON lower(b.name)=lower(p.brand) ORDER BY observed_at DESC LIMIT 100`);
  if(path==='/brands'&&post) {
    const name=text(b.name,120),priority=count(b.priority,1,4);
    if(!name) throw new AppError(400,'Nom de marque requis');
    const id=validId(b.id)||uuid();
    await run(env,`INSERT INTO brands VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      name=excluded.name,priority=excluded.priority,active=excluded.active,ranges=excluded.ranges,evidence=excluded.evidence`,
      id,name,priority,b.active===false||b.active===0?0:1,text(b.ranges,1500),url(b.evidence))
      .catch(error=>{if(/UNIQUE/i.test(error.message)) throw new AppError(409,'Cette marque existe déjà');throw error;});
    await audit(env,actor.role,'brand.save',id);
    return {id};
  }
  if(path==='/brands'&&method==='DELETE') {
    await run(env,'DELETE FROM brands WHERE id=?',validId(b.id));
    await audit(env,actor.role,'brand.remove',validId(b.id));
    return {ok:true};
  }

  if(path==='/sourcing/evidence'&&get){
    const query='%'+text(params.get('q'),100)+'%';
    const offset=Math.max(0,Number.parseInt(params.get('offset'))||0);
    return rows(env,`SELECT ss.*,s.name,s.country,s.category,s.status,s.published,json_extract(s.details,'$.contactSearch') AS contact_search,
      (SELECT max(o.sent_at) FROM outreach_queue o WHERE o.supplier_id=s.id AND o.status='sent') AS last_sent,
      (SELECT max(t.replied_at) FROM email_threads t WHERE t.supplier_id=s.id) AS last_reply
      FROM supplier_sources ss JOIN suppliers s ON s.id=ss.supplier_id
      WHERE s.name LIKE ? OR s.category LIKE ? OR ss.url LIKE ? OR ss.excerpt LIKE ? OR s.country=?
      ORDER BY (s.country='FR') DESC,ss.checked_at DESC,ss.supplier_id,ss.url LIMIT 21 OFFSET ?`,
      query,query,query,query,text(params.get('q'),100).toUpperCase(),offset);
  }
  if(path==='/sourcing'&&get) {
    const settings=await row(env,'SELECT * FROM settings WHERE id=1');
    return {paused:!!settings.automation_paused,next:nextSearch(settings,new Date(),env),
      running:!!await row(env,"SELECT 1 FROM leases WHERE id='sourcing' AND expires_at>?",now()),
      sources:await rows(env,`SELECT s.*,nullif(max(coalesce(s.cooldown_until,''),coalesce(b.until_at,'')),'') available_at
      FROM search_strategies s LEFT JOIN source_backoff b ON substr(s.url,9)||'/' LIKE b.host||'/%'
      ORDER BY s.active DESC,s.name LIMIT 60`),
      leads:await rows(env,"SELECT * FROM search_results ORDER BY created_at DESC LIMIT 70"),
      queries:await rows(env,'SELECT * FROM search_queries ORDER BY attempted_at DESC LIMIT 30'),
      runs:await rows(env,"SELECT * FROM agent_runs WHERE kind IN ('Manuel','Planifié') ORDER BY started_at DESC LIMIT 30"),
      registry:env.ENABLE_FR_REGISTRY==='1',
      planned:sourcingQueries(await brandRows(env),list(settings.countries),settings.focus).sort((a,b)=>a.rank-b.rank).slice(0,48)};
  }
  if(path==='/sourcing/lots'&&get){
    const type=text(params.get('type'),30),query=text(params.get('q'),100);
    if(type&&!Object.hasOwn(lotLabels,type))throw new AppError(400,'Type de lot inconnu');
    const items=await rows(env,`SELECT r.*,s.name AS supplier,feed.name AS source_name,feed.url AS source_url FROM search_results r
      LEFT JOIN suppliers s ON s.id=r.supplier_id LEFT JOIN search_strategies feed ON feed.id=r.lot_source_id
      WHERE r.lot_observed_at IS NOT NULL AND (?='' OR EXISTS (SELECT 1 FROM json_each(r.lot_kinds) WHERE value=?))
      AND instr(lower(r.url||' '||coalesce(r.lot_evidence,'')||' '||coalesce(s.name,'')),lower(?))>0
      ORDER BY r.lot_observed_at DESC,r.id LIMIT 26 OFFSET ?`,type,type,query,Math.max(0,Number.parseInt(params.get('offset'))||0));
    return {types:lotLabels,items:items.slice(0,25).map(item=>({...item,lot_kinds:JSON.parse(item.lot_kinds)})),more:items.length>25};
  }
  if(path==='/sourcing/run'&&post) {
    const job=search(env,{manual:true,actor:actor.role});
    ctx.waitUntil(job.catch(()=>{}));
    return job;
  }
  if(path==='/sourcing/source'&&post) {
    admin(actor);
    const name=text(b.name,160),target=approvedSource(env,b.url),kind=text(b.kind,20),permission=text(b.permission,350);
    if(!name||!target||!['html','rss','sitemap','directory'].includes(kind)||!permission)
      throw new AppError(400,'Nom, droit d’accès documenté et URL HTTPS dans SOURCE_HOSTS requis');
    const country=text(b.country,10).toUpperCase();
    if(country&&!/^[A-Z]{2}$/.test(country)) throw new AppError(400,'Code pays ISO invalide');
    const id=validId(b.id)||uuid();
    await run(env,`INSERT INTO search_strategies(id,name,kind,url,permission,active,country) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,permission=excluded.permission,active=excluded.active,
      kind=excluded.kind,url=excluded.url,country=excluded.country,etag=CASE WHEN url=excluded.url THEN etag ELSE NULL END`,
      id,name,kind,target,permission,b.active===false||b.active===0?0:1,country).catch(error=>{
      if(/UNIQUE/i.test(error.message)) throw new AppError(409,'Source déjà enregistrée');throw error;
    });
    await audit(env,actor.role,'sourcing.source',id);
    return {id};
  }
  if(path==='/sourcing/source'&&method==='PATCH') {
    admin(actor);
    await run(env,'UPDATE search_strategies SET active=? WHERE id=?',b.active?1:0,validId(b.id));
    return {ok:true};
  }
  if(path==='/sourcing/lead'&&post) {
    const target=url(b.url),title=text(b.title,220);
    if(!target||!title) throw new AppError(400,'Intitulé et URL HTTPS requis');
    const supplier=validId(b.supplier_id);
    if(supplier) await findSupplier(env,supplier);
    await storeLead(env,{url:target,title,excerpt:text(b.excerpt,500),supplier:supplier||null,source:null,query:null,checked:now()});
    return {ok:true};
  }
  if(path==='/sourcing/lead'&&method==='PATCH') {
    const lead=await row(env,'SELECT * FROM search_results WHERE id=?',validId(b.id));
    if(!lead) throw new AppError(404,'Piste introuvable');
    if(b.action==='supplier'){
      if(lead.supplier_id) return {id:lead.supplier_id};
      const {id}=await saveSupplier(env,{name:lead.title,website:lead.url,details:{notes:lead.excerpt},status:'À vérifier'},
        await brandRows(env),null,true);
      await env.DB.batch([
        q(env,"UPDATE search_results SET state='Transformée',supplier_id=? WHERE id=?",id,lead.id),
        q(env,'INSERT OR IGNORE INTO supplier_sources VALUES (?,?,?,?)',id,lead.url,now(),lead.excerpt),
      ]);
      return {id};
    }
    await run(env,'UPDATE search_results SET state=? WHERE id=?',b.action==='ignore'?'Écartée':'À explorer',lead.id);
    return {ok:true};
  }

  if(path==='/settings/system'&&get) return systemInformation(env,await row(env,'SELECT * FROM settings WHERE id=1'));
  if(path==='/settings'&&get) {
    const settings=await row(env,'SELECT * FROM settings WHERE id=1');
    return {settings,quota:await quotas(env,settings),
    configured:gmailConfigured(env),testRecipientConfigured:Boolean(email(env.GMAIL_TEST_RECIPIENT)),
    connected:Boolean(await row(env,'SELECT id FROM gmail_connection WHERE id=1')),
    allowedSources:list(env.SOURCE_HOSTS),registry:env.ENABLE_FR_REGISTRY==='1',
    suppression:await rows(env,'SELECT * FROM suppression_list ORDER BY created_at DESC LIMIT 100'),
    audit:actor.role==='admin'?await rows(env,'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 30'):[]};
  }
  if(path==='/settings'&&post) return updateSettings(env,b,actor);
  if(path==='/settings/suppression'&&post) {
    const kind=b.kind;
    const value=kind==='email'?email(b.value):text(b.value,240).toLowerCase();
    if(!['email','domain','supplier'].includes(kind)||!value) throw new AppError(400,'Exclusion invalide');
    await suppress(env,kind,value,text(b.reason,200)||'Opposition enregistrée');
    await audit(env,actor.role,'suppression.add',kind);
    return {ok:true};
  }
  if(path==='/gmail/connect'&&post){admin(actor);return {url:await startOAuth(env,actor)};}
  if(path==='/gmail/disconnect'&&post){admin(actor);return disconnect(env,actor.role);}
  if(path==='/gmail/test'&&post){
    admin(actor);
    if(b.authorized!==true) throw new AppError(400,'Confirmer l’envoi à l’adresse de test configurée');
    return testMail(env,actor.role);
  }
  if(path==='/push'&&post)return device(env,b.action,b.subscription,actor.role);
  if(path==='/notifications'&&get)return notificationCenter(env,actor,params);
  if(path==='/notifications'&&post)return updateNotifications(env,actor,b);
  if(path==='/gmail/sync'&&post) return gmailCycle(env,{manual:true});
  if(path==='/gmail/status'&&get) return gmailStatus(env);
  if(path==='/messages'&&get&&params.has('box')) return mailbox(env,params);
  if(path==='/messages/conversation'&&get) return conversation(env,params);
  if(path==='/messages/original'&&get) return originalMessage(env,validId(params.get('id')));
  if(path==='/messages/followup'&&method==='PATCH')return manageFollowup(env,b,actor);
  if(path==='/messages/attachment'&&post){
    const item=await row(env,'SELECT * FROM outreach_queue WHERE id=? AND supplier_id IS NOT NULL',validId(b.id));
    if(!item)throw new AppError(404,'Brouillon introuvable');
    if(!['add','remove','original'].includes(b.action))throw new AppError(400,'Action inconnue');
    if(b.action!=='add'&&(!b.file_id||typeof b.file_id!=='string'))throw new AppError(400,'Identifiant de pièce jointe requis');
    let original=null;
    if(b.action==='original'){
      if(item.status!=='draft'||!item.held||b.version!==item.updated_at)throw new AppError(409,'Le brouillon a changé');
      const file=await row(env,`SELECT f.size,d.name FROM gmail_files f JOIN documents d ON d.id=f.document_id
        WHERE f.document_id=? AND f.message_id=?`,validId(b.file_id),item.source_message);
      if(!file||item.compose_mode!=='forward')throw new AppError(404,'Pièce d’origine introuvable');
      const stored=await outgoingFiles(env,item.id);
      if(stored.length>=3||stored.reduce((total,x)=>total+x.size,0)+file.size>attachmentLimit)
        throw new AppError(413,'Maximum de trois fichiers et 1 Mio au total par message');
      const response=await downloadFile(env,validId(b.file_id));
      const value=b64(await response.arrayBuffer()).replace(/-/g,'+').replace(/_/g,'/');
      original={name:file.name,data:value.padEnd(Math.ceil(value.length/4)*4,'=')};
    }
    return changeOutgoingFile(env,item,b,original);
  }
  if(path==='/messages'&&get) return {
    delivery:await row(env,`SELECT mode,sending_paused,automation_paused,gmail_test_at,send_fault,
      EXISTS(SELECT 1 FROM gmail_connection) AS connected FROM settings WHERE id=1`),
    outgoing:await rows(env,`SELECT o.*,s.name AS supplier FROM outreach_queue o LEFT JOIN suppliers s ON s.id=o.supplier_id
      ORDER BY o.created_at DESC LIMIT 100`),
    files:await rows(env,`SELECT f.message_id,f.size,d.id,d.name,d.state FROM gmail_files f JOIN documents d ON d.id=f.document_id
      WHERE f.message_id IN (SELECT gmail_id FROM email_messages ORDER BY received_at DESC LIMIT 100)`),
    incoming:await rows(env,`SELECT m.*,s.name AS supplier,s.id AS supplier_id FROM email_messages m
      JOIN email_threads t ON m.gmail_thread=t.gmail_id JOIN suppliers s ON t.supplier_id=s.id ORDER BY received_at DESC LIMIT 100`),
  };
  if(path==='/messages/draft'&&post) {
    const supplier=await findSupplier(env,validId(b.supplier_id));
    if(!supplier.email||!supplier.published||BLOCKED_STATUS.includes(supplier.status))
      throw new AppError(409,'Une adresse professionnelle publiée et une fiche active sont requises');
    const settings=await row(env,'SELECT signature FROM settings WHERE id=1');
    const responding=Boolean(b.reply||b.compose);
    const initial=!b.recommendation&&!responding;
    const compose=b.compose??(b.message_id?'reply':null);
    if(compose&&!['reply','reply-all','forward'].includes(compose))throw new AppError(400,'Mode de rédaction inconnu');
    let parent=null,source=null,recipients=null,content=draft(supplier,settings.signature,b.recommendation?'recommendation':'initial');
    if(responding){
      parent=await row(env,"SELECT * FROM outreach_queue WHERE supplier_id=? AND status='sent' AND gmail_thread=? ORDER BY sent_at DESC LIMIT 1",
        supplier.id,validId(b.thread));
      if(!parent) throw new AppError(409,'Conversation Maison Muezza introuvable');
      if(compose){
        source=await row(env,'SELECT * FROM email_messages WHERE gmail_id=? AND gmail_thread=? AND folder<>\'trash\'',validId(b.message_id),parent.gmail_thread);
        if(!source)throw new AppError(404,'Message d’origine introuvable dans ce fil');
        recipients=compose==='forward'?{to:[],cc:[],bcc:[]}:replyRecipients(source,gmailAccount(env),compose,supplier.email);
      }
      content={subject:source?.subject||parent.subject,body:supplier.country==='FR'?
        'Bonjour,\n\nMerci pour votre retour. Pourriez-vous préciser vos conditions professionnelles et la disponibilité des références ?\n\n'+settings.signature:
        'Hi,\n\nThank you for getting back to us. Could you share your wholesale terms and confirm availability?\n\n'+settings.signature};
      if(compose==='forward'){
        content.subject=/^(tr|fwd?):/i.test(content.subject)?content.subject:'Tr: '+content.subject;
        content.body='Bonjour,\n\n\n\n--- Message transféré ---\nDe '+source.sender+'\nReçu le '+source.received_at+
          '\nObjet '+source.subject+'\n\n'+source.body;
      }
    }
    const id=await queue(env,{supplier,kind:initial?'initial':'reply',parent,content,compose,source:source?.gmail_id??null,
      recipients,recipient:recipients?.to[0]??(compose==='forward'?'':undefined)});
    if(!id&&responding){
      const existing=await row(env,`SELECT * FROM outreach_queue WHERE parent_id=? AND kind='reply' AND source_message IS ?
        AND compose_mode IS ? AND status IN ('draft','approved') ORDER BY updated_at DESC,id LIMIT 1`,parent.id,source?.gmail_id??null,compose);
      if(existing){
        const version=draftVersion(existing);
        const held=await run(env,`UPDATE outreach_queue SET held=1,status='draft',approval_at=NULL,updated_at=?
          WHERE id=? AND updated_at=? AND status IN ('draft','approved')`,version,existing.id,existing.updated_at);
        if(held.meta.changes)return {id:existing.id,draft:await row(env,'SELECT * FROM outreach_queue WHERE id=?',existing.id),files:await outgoingFiles(env,existing.id),
          originals:compose==='forward'?await originalFiles(env,source.gmail_id):[]};
      }
      throw new AppError(409,'Une réponse est déjà prise en charge. Actualisez la messagerie.');
    }
    if(!id) throw new AppError(409,'Une prise de contact existe déjà pour ce fournisseur');
    if(initial&&supplier.status!=='À vérifier') await run(env,"UPDATE suppliers SET status='Brouillon prêt' WHERE id=?",supplier.id);
    await audit(env,actor.role,'outreach.draft',id);
    if(responding) return {id,draft:await row(env,'SELECT * FROM outreach_queue WHERE id=?',id),files:[],
      originals:compose==='forward'?await originalFiles(env,source.gmail_id):[]};
    return {id};
  }
  if(path==='/messages/draft'&&method==='PATCH') {
    const id=validId(b.id),item=await row(env,'SELECT * FROM outreach_queue WHERE id=?',id);
    if (!item) throw new AppError(404,'Message introuvable');
    if(b.action==='confirm-without-retry'){
      admin(actor);
      if(!['uncertain','sending'].includes(item.status)||b.authorized!==true)
        throw new AppError(409,'Confirmer la vérification manuelle de la boîte Envoyés');
      if(await row(env,"SELECT id FROM leases WHERE id='gmail' AND expires_at>?",now()))
        throw new AppError(409,'Vérification Gmail en cours');
      await run(env,"UPDATE outreach_queue SET status='cancelled',error='Clôturé sans nouvel envoi après vérification',updated_at=? WHERE id=? AND status IN ('uncertain','sending')",now(),id);
    } else {
      if(!['draft','approved'].includes(item.status)) throw new AppError(409,'Ce message ne peut plus être modifié');
      if(!['hold','save','autosave','approve','cancel','send-now','schedule','unschedule'].includes(b.action))throw new AppError(400,'Action inconnue');
      if(!item.supplier_id)throw new AppError(409,'Message interne');
      if(['send-now','schedule','unschedule'].includes(b.action)){
        admin(actor);
        if(b.authorized!==true||!b.version)throw new AppError(400,'Confirmez l’action sur cette version du message');
      }
      if(b.version&&b.version!==item.updated_at)throw new AppError(409,'Ce brouillon a changé. Actualisez la messagerie.');
      const version=draftVersion(item);
      const recipients=b.recipients===undefined?mailRecipients(item):recipientsFromForm(b.recipients,gmailAccount(env));
      const recipient=recipients.to[0]??'';
      const storedRecipients=b.recipients===undefined?item.recipients:JSON.stringify(recipients);
      if(['approve','schedule','send-now'].includes(b.action)){
        const addresses=allRecipients(recipients);
        if(!recipient||addresses.length>recipientLimit)throw new AppError(400,'Saisissez un destinataire et respectez la limite de cinq adresses.');
        const supplier=await findSupplier(env,item.supplier_id);
        if(supplier.critical)throw new AppError(409,'Envoi bloqué par un risque critique documenté sur la fiche fournisseur.');
        if(!item.compose_mode&&recipient!==supplier.email)throw new AppError(409,'Le premier destinataire doit correspondre à la fiche fournisseur.');
        if(item.compose_mode==='forward'||recipient!==supplier.email||addresses.length>1){
          admin(actor);
          if(b.authorized!==true||!b.version)throw new AppError(400,'Confirmez tous les destinataires de cette version du message.');
        }
        if(await recipientsExcluded(env,supplier,addresses))throw new AppError(409,'Un destinataire ou fournisseur est exclu des envois.');
      }
      if(b.action==='autosave'){
        if(!b.version||typeof b.subject!=='string'||typeof b.body!=='string')throw new AppError(400,'Version et contenu du brouillon requis');
        const saved=await run(env,`UPDATE outreach_queue SET subject=?,body=?,updated_at=?,recipient=?,recipients=?
          WHERE id=? AND updated_at=? AND status='draft' AND held=1`,text(b.subject,150),b.body.slice(0,8000),version,recipient,storedRecipients,id,item.updated_at);
        if(!saved.meta.changes)throw new AppError(409,'Mettez l’envoi en pause avant de modifier cette version');
        return {version};
      }
      if(b.action==='hold'){
        const updated=await run(env,`UPDATE outreach_queue SET held=1,status='draft',approval_at=NULL,updated_at=?
          WHERE id=? AND updated_at=? AND status IN ('draft','approved')`,version,id,item.updated_at);
        if(!updated.meta.changes)throw new AppError(409,'Message déjà pris en charge');
        return {draft:await row(env,'SELECT * FROM outreach_queue WHERE id=?',id),files:await outgoingFiles(env,id),
          originals:item.compose_mode==='forward'?await originalFiles(env,item.source_message):[]};
      }
      const scheduling=b.action==='schedule';
      if(b.action==='unschedule'&&item.dispatch_mode!=='scheduled')throw new AppError(409,'Ce message n’est pas programmé');
      let scheduledAt=item.dispatch_mode==='scheduled'?now():item.scheduled_at;
      if(scheduling){
        const scheduled=typeof b.scheduled_at==='string'?new Date(b.scheduled_at):null;
        if(!scheduled||!Number.isFinite(+scheduled)||+scheduled<=Date.now()||scheduled.toISOString()!==b.scheduled_at)
          throw new AppError(400,'Choisissez une date et une heure futures avec un fuseau horaire');
        const supplier=await findSupplier(env,item.supplier_id);
        if(supplier.risk>=60)throw new AppError(409,'Un risque élevé exige une confirmation pour un envoi manuel immédiat');
        scheduledAt=scheduled.toISOString();
      }
      const status=scheduling||b.action==='approve'?'approved':b.action==='cancel'?'cancelled':'draft';
      const subject=text(b.subject,150)||item.subject,body=text(b.body,8000)||item.body;
      const fr=(await row(env,'SELECT country FROM suppliers WHERE id=?',item.supplier_id))?.country==='FR';
      const optOut=fr?'Pour ne plus être contacté, répondez « stop ».':
        'If you’d prefer not to hear from us again, just reply “stop”.';
      const updatedBody=/\bstop\b/i.test(body)?body:body+'\n\n'+optOut;
      const {signature}=await row(env,'SELECT signature FROM settings WHERE id=1');
      const signed=signedBody(updatedBody,signature);
      if(b.action==='send-now')return sendNow(env,{...item,subject,body:signed,recipient,recipients:storedRecipients},{actor:actor.role,exceptional:b.exceptional,supplierVersion:b.supplier_version});
      const update=await run(env,`UPDATE outreach_queue SET subject=?,body=?,status=?,held=?,updated_at=?,approval_at=?,scheduled_at=?,dispatch_mode=?,recipient=?,recipients=?
        WHERE id=? AND updated_at=? AND status IN ('draft','approved')`,subject,signed,status,Number(status==='draft'),version,
        status==='approved'?now():null,scheduledAt,scheduling?'scheduled':null,recipient,storedRecipients,id,item.updated_at);
      if(!update.meta.changes) throw new AppError(409,'Le statut du message a changé');
    }
    await audit(env,actor.role,'outreach.'+text(b.action,50),id);
    return {ok:true};
  }
  if(path==='/messages/review'&&post){
    if(b.reviewed!==undefined&&typeof b.reviewed!=='boolean') throw new AppError(400,'État de lecture invalide');
    return reviewMessage(env,validId(b.id),b.reviewed!==false);
  }
  if(path==='/messages/organize'&&post)return organizeMessages(env,b.ids,b.action);

  if(path==='/catalogues'&&get) return {documents:await rows(env,'SELECT d.*,f.size FROM documents d LEFT JOIN gmail_files f ON d.id=f.document_id ORDER BY created_at DESC LIMIT 100'),
    quotations:await rows(env,`SELECT q.*,d.supplier_id,d.name AS document,s.name AS supplier FROM quotations q
      JOIN documents d ON d.id=q.document_id LEFT JOIN suppliers s ON s.id=d.supplier_id
      ORDER BY d.created_at DESC,q.name LIMIT 500`)};
  if(path==='/catalogues'&&post) {
    const records=Array.isArray(b.records)?b.records:[];
    if(records.length>24) throw new AppError(400,'Maximum de 24 références par lot');
    const doc=validId(b.document_id);
    if(doc) {
      if(b.import_file){
        if(!Number.isInteger(b.offset)||b.offset<0||b.offset+records.length>100)throw new AppError(400,'Lot invalide');
        const file=await row(env,`SELECT d.state FROM gmail_files f JOIN documents d ON d.id=f.document_id WHERE d.id=?`,doc);
        if(file?.state!=='À importer')throw new AppError(409,'Document déjà importé ou indisponible');
        const writes=records.map((item,index)=>quoteWrite(env,doc,doc+'-'+(b.offset+index),item));
        if(b.final)writes.push(q(env,'UPDATE documents SET state=?,excerpt=? WHERE id=?',
          b.offset+records.length?'Extrait':'Analyse manuelle requise',text(b.excerpt,10000),doc));
        if(writes.length)await env.DB.batch(writes);
        return {id:doc};
      }
      if(!await row(env,'SELECT id FROM documents WHERE id=?',doc)) throw new AppError(404,'Document introuvable');
      if(records.length)await env.DB.batch(records.map(item=>quoteWrite(env,doc,uuid(),item)));
      return {id:doc};
    }
    if(!text(b.name,180)) throw new AppError(400,'Nom de document requis');
    const id=uuid(),supplier=validId(b.supplier_id);
    if(supplier) await findSupplier(env,supplier);
    await env.DB.batch([q(env,'INSERT INTO documents VALUES (?,?,?,?,?,?,?)',
      id,supplier||null,text(b.name,180),text(b.kind,24),records.length?'Extrait':'Analyse manuelle requise',text(b.excerpt,10000),now()),
      ...records.map(item=>quoteWrite(env,id,uuid(),item))]);
    await audit(env,actor.role,'catalogue.add',id);
    return {id};
  }
  if(path==='/catalogues/quote'&&post){
    const id=validId(b.id)||uuid(),doc=validId(b.document_id);
    if(!await row(env,'SELECT id FROM documents WHERE id=?',doc)) throw new AppError(404,'Document introuvable');
    await quoteWrite(env,doc,id,b).run();
    return {id};
  }

  if(path==='/opportunities/suggestions'&&get) {
    return rows(env,`SELECT q.id,q.name,q.brand,q.unit_price,q.currency,q.quantity,q.moq,q.reference,d.name AS document,
      s.id AS supplier_id,s.name AS supplier,s.category,s.details,s.score,st.target_price
      FROM quotations q JOIN documents d ON d.id=q.document_id JOIN suppliers s ON s.id=d.supplier_id
      JOIN settings st ON st.id=1 WHERE q.unit_price IS NOT NULL AND s.status NOT IN ('Exclu','Ne plus contacter','Non intéressé')
      AND ((q.currency='EUR' AND st.target_price IS NOT NULL AND q.unit_price<=st.target_price) OR
      s.category='Déstockeur' OR json_extract(s.details,'$.recurrence')<>'')
      AND NOT EXISTS (SELECT 1 FROM opportunities o WHERE o.supplier_id=s.id AND json_extract(o.facts,'$.quote_id')=q.id)
      ORDER BY s.score DESC,q.unit_price ASC LIMIT 15`);
  }
  if(path==='/opportunities'&&get){
    const all=await rows(env,`SELECT o.*,s.name AS supplier,a.risk,
      (SELECT count(*) FROM compliance_checks c WHERE c.owner_type='opportunity' AND c.owner_id=o.id AND c.state='verified') AS verified,
      (SELECT count(*) FROM compliance_checks c WHERE c.owner_type='opportunity' AND c.owner_id=o.id AND c.state='risk') AS issues,
      (SELECT count(*) FROM compliance_checks c WHERE c.owner_type='supplier' AND c.owner_id=s.id AND c.state='risk') AS supplier_issues
      FROM opportunities o JOIN suppliers s ON s.id=o.supplier_id JOIN supplier_assessments a ON a.id=s.id
      ORDER BY o.confirmed DESC,o.updated_at DESC LIMIT 100`);
    return all.map(o=>({...o,facts:JSON.parse(o.facts),
      purchaseReady:Boolean(o.confirmed&&o.verified===CHECKS.length&&!o.issues&&!o.supplier_issues&&o.risk<60)}));
  }
  if(path==='/opportunities'&&post){
    const id=validId(b.id)||uuid(),supplier=validId(b.supplier_id),title=text(b.title,200);
    if(!title||!['lot','partner'].includes(b.kind)) throw new AppError(400,'Intitulé et catégorie requis');
    await findSupplier(env,supplier);
    const facts={};
    for(const field of ['price','rarity','quantity','moq','delivery','authenticity','provenance','invoice','margin','recurrence','channels','evidence','quote_id'])
      facts[field]=text(b.facts?.[field],450);
    if(b.confirmed&&!facts.evidence) throw new AppError(400,'Documenter la confirmation de cette offre');
    await run(env,`INSERT INTO opportunities VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      title=excluded.title,kind=excluded.kind,confirmed=excluded.confirmed,facts=excluded.facts,updated_at=excluded.updated_at`,
      id,supplier,title,b.kind,b.confirmed?1:0,JSON.stringify(facts),now());
    await audit(env,actor.role,'opportunity.save',id);
    return {id};
  }
  if(path==='/compliance'&&get)
    return rows(env,'SELECT * FROM compliance_checks WHERE owner_type=? AND owner_id=?',
      text(params.get('type'),30),validId(params.get('id')));
  if(path==='/compliance'&&post) {
    const type=b.owner_type,id=validId(b.owner_id),state=b.state,item=b.item,evidence=text(b.evidence,700);
    if(!['supplier','opportunity'].includes(type)||!CHECKS.includes(item)||!['unknown','verified','risk'].includes(state)||
      (state==='verified'&&!evidence)) throw new AppError(400,'Contrôle invalide ou justificatif manquant');
    if(!await row(env,'SELECT id FROM '+(type==='supplier'?'suppliers':'opportunities')+' WHERE id=?',id))
      throw new AppError(404,'Fiche introuvable');
    await run(env,`INSERT INTO compliance_checks VALUES (?,?,?,?,?,?)
       ON CONFLICT(owner_type,owner_id,item) DO UPDATE SET state=excluded.state,evidence=excluded.evidence,updated_at=excluded.updated_at`,
      type,id,item,state,evidence,now());
    await audit(env,actor.role,'compliance.update',id);
    return {ok:true};
  }
  if(path==='/reports'&&get) return (await rows(env,'SELECT * FROM reports ORDER BY created_at DESC LIMIT 40'))
    .map(r=>({...r,payload:JSON.parse(r.payload)}));
  if(path==='/reports/run'&&post){await reports(env,new Date());return {ok:true};}
  throw new AppError(404,'Route introuvable');
}

function quoteWrite(env,doc,id,b) {
  return q(env,`INSERT INTO quotations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET brand=excluded.brand,name=excluded.name,reference=excluded.reference,ean=excluded.ean,
    capacity=excluded.capacity,quantity=excluded.quantity,unit_price=excluded.unit_price,currency=excluded.currency,
    vat=excluded.vat,moq=excluded.moq,freight=excluded.freight,expires=excluded.expires,terms=excluded.terms`,
    id,doc,text(b.brand,120),text(b.name,230),text(b.reference,100),text(b.ean,32),text(b.capacity,70),
    numeric(b.quantity),numeric(b.unit_price),text(b.currency,8).toUpperCase(),numeric(b.vat),
    numeric(b.moq),numeric(b.freight),text(b.expires,42),text(b.terms,900));
}

export default {
  async fetch(request,env,ctx){
    const target=new URL(request.url);
    if(!target.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const path=target.pathname.slice(4);
    try {
      if(request.method!=='GET') sameOrigin(env,request);
      if(path==='/health') return json({ready:Boolean(await row(env,'SELECT id FROM settings WHERE id=1')),
        local:isLocal(request)});
      if(path==='/login'&&request.method==='POST') {
        return json({ok:true},200,{'Set-Cookie':await signIn(env,request,await readBody(request,4096))});
      }
      if(request.method==='POST'&&['/passkeys/login/options','/passkeys/login/verify'].includes(path)){
        const result=await passkeyAction(env,request,path,null,await readBody(request,32768));
        return result.cookie?json({ok:true},200,{'Set-Cookie':result.cookie}):json(result);
      }
      const actor=await session(env,request);
      if(path==='/session'&&request.method==='GET') return json({role:actor?.role??null,canReturn:!!actor?.canReturn,
        passkeys:Boolean(relyingParty(env)),configured:Boolean(env.SESSION_SECRET&&(env.ADMIN_KEY||env.MANAGER_KEY))});
      if(!actor) throw new AppError(401,'Connexion requise');
      if(path==='/session/access'&&request.method==='GET')return json(await listAccess(env,actor));
      if(path==='/session/revoke'&&request.method==='POST'){
        const result=await revokeAccess(env,request,actor,await readBody(request,4096));
        return json(result,200,result.signedOut?{'Set-Cookie':sessionCookie(request,'',0)}:{});
      }
      if(request.method==='POST'&&['/passkeys/register/options','/passkeys/register/verify'].includes(path))
        return json(await passkeyAction(env,request,path,actor,await readBody(request,32768)));
      if(path==='/gmail/file'&&request.method==='POST'){
        const {id}=await readBody(request,1024);
        return await downloadFile(env,validId(id));
      }
      if(path==='/session/admin'&&request.method==='POST') {
        if(!actor.canReturn)throw new AppError(403,'Clé administrateur requise');
        await run(env,"UPDATE sessions SET actor='admin' WHERE id=? AND actor='manager'",await sha64(actor.nonce));
        await audit(env,'admin','session.admin','');
        return json({ok:true});
      }
      if(path==='/session/gestion'&&request.method==='POST') {
        admin(actor);
        await run(env,"UPDATE sessions SET actor='manager' WHERE id=?",await sha64(actor.nonce));
        await audit(env,'admin','session.gestion','');
        return json({ok:true});
      }
      if(path==='/logout'&&request.method==='POST') {
        await run(env,'DELETE FROM sessions WHERE id=?',await sha64(actor.nonce));
        return json({ok:true},200,{'Set-Cookie':sessionCookie(request,'',0)});
      }
      if(path==='/gmail/callback'&&request.method==='GET') {
        try {
          await completeOAuth(env,actor,target.searchParams);
          return new Response(null,{status:303,headers:{...headers,Location:'/parametres?gmail=connected'}});
        } catch {
          return new Response(null,{status:303,headers:{...headers,Location:'/parametres?gmail=error'}});
        }
      }
      return json(await api(env,request,path,target.searchParams,actor,ctx));
    } catch(error) {
      if(error instanceof AppError) return json({error:error.message},error.status);
      return json({error:'Erreur interne. Consultez le journal local de l’environnement.'},500);
    }
  },
  async scheduled(event,env){
    const date=new Date(event.scheduledTime), settings=await row(env,'SELECT * FROM settings WHERE id=1');
    if(event.cron==='*/5 * * * *')return deliver(env);
    const extraSource=event.cron===EXTRA_CRON&&env.ENABLE_EXTRA_SOURCE_SLOTS==='1'&&due(date,settings.source_minutes,5);
    const extraGmail=event.cron===EXTRA_CRON&&env.ENABLE_EXTRA_GMAIL_SLOTS==='1'&&due(date,settings.gmail_minutes,10);
    if(!settings.automation_paused&&((event.cron===SOURCE_CRON&&due(date,settings.source_minutes))||extraSource)) {
      const roundStart=new Date(date.getTime()-(extraSource?300000:0)).toISOString();
      await search(env,{slot:'sourcing:'+date.toISOString().slice(0,16),roundStart});
    } else if(!settings.automation_paused&&event.cron==='30 18 * * *') {
      await reports(env,date,{scheduled:true});
      await env.DB.batch([
        q(env,"DELETE FROM notifications WHERE created_at<?",new Date(date.getTime()-30*86400000).toISOString()),
        q(env,'DELETE FROM oauth_states WHERE expires_at<?',now()),
        q(env,"DELETE FROM quota_usage WHERE (unit LIKE 'login:%' OR unit LIKE 'passkey:%') AND day<?",date.toISOString().slice(0,10)),
      ]);
    } else if((event.cron===GMAIL_CRON&&due(date,settings.gmail_minutes,1))||extraGmail) await gmailCycle(env,{slot:'gmail:'+date.toISOString().slice(0,16)});
    await deliver(env);
  },
};
