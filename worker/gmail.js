import {AppError,audit,lease,q,reserve,row,rows,run} from './db.js';
import {afterDays,BLOCKED_STATUS,MARKET,classifyReply,draft,email,now,sendingWindow,text,url,uuid} from './domain.js';
import {unb64,b64,decode,encode,open,seal,sha64} from './security.js';
import {nextScheduledSlot,sendLimits,unixDayParis} from './operations.js';
import {allRecipients,mailRecipients,outgoingFiles,recipientLimit,replyHeaders} from './mail-compose.js';
import {followupCandidates,followupTiming} from './followups.js';

const API='https://gmail.googleapis.com/gmail/v1/users/me';
export const gmailAccount = env => email(env.GMAIL_ACCOUNT);
const MODIFY_SCOPE='https://www.googleapis.com/auth/gmail.modify';
const TOKEN_URL='https://oauth2.googleapis.com/token';
export const gmailConfigured = env=>Boolean(gmailAccount(env)&&env.GMAIL_CLIENT_ID&&env.GMAIL_CLIENT_SECRET&&env.APP_ORIGIN&&env.TOKEN_SECRET);
const redirectURI = env=>new URL('/api/gmail/callback',env.APP_ORIGIN).href;

async function google(endpoint,init={}) {
  const response=await fetch(endpoint,{...init,redirect:'manual',signal:AbortSignal.timeout(10000)});
  if(!response.ok) {
    await response.body?.cancel();
    const error=new Error('Gmail HTTP '+response.status);
    error.status=response.status;
    throw error;
  }
  return response.status===204?{}:response.json();
}

const tokens=(env,input)=>google(TOKEN_URL,{method:'POST',body:new URLSearchParams({
  client_id:env.GMAIL_CLIENT_ID,client_secret:env.GMAIL_CLIENT_SECRET,...input,
})});

export async function startOAuth(env,actor) {
  if(!gmailConfigured(env)) throw new AppError(409,'Renseigner la configuration OAuth Gmail');
  if(!await reserve(env,'gmail-oauth',10)) throw new AppError(429,'Limite quotidienne OAuth');
  const state=b64(crypto.getRandomValues(new Uint8Array(30)));
  const verifier=b64(crypto.getRandomValues(new Uint8Array(48)));
  const id=await sha64(state);
  await run(env,'INSERT INTO oauth_states VALUES (?,?,?)',
    id,await seal(env,{verifier,actor:actor.role,nonce:actor.nonce}),new Date(Date.now()+600000).toISOString());
  await audit(env,actor.role,'gmail.oauth','');
  return 'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
    client_id:env.GMAIL_CLIENT_ID,redirect_uri:redirectURI(env),response_type:'code',scope:MODIFY_SCOPE,
    access_type:'offline',prompt:'consent',login_hint:gmailAccount(env),state,code_challenge:await sha64(verifier),code_challenge_method:'S256',
  });
}

export async function completeOAuth(env,actor,params) {
  const id=await sha64(text(params.get('state'),200));
  const item=await q(env,'DELETE FROM oauth_states WHERE id=? AND expires_at>? RETURNING ciphertext',id,now()).first();
  if(!actor||!item||!params.has('code')) throw new AppError(400,'Autorisation OAuth expirée ou refusée');
  const {verifier,nonce}=await open(env,item.ciphertext);
  if(actor.nonce!==nonce||actor.role!=='admin') throw new AppError(403,'Session OAuth invalide');
  const grant=await tokens(env,{code:text(params.get('code'),2000),code_verifier:verifier,
    redirect_uri:redirectURI(env),grant_type:'authorization_code'});
  if(!grant.refresh_token||!grant.scope?.split(' ').includes(MODIFY_SCOPE)) throw new AppError(400,'Autorisations Gmail incomplètes');
  const user=await gmail(env,grant.access_token,'/profile');
  if(user.emailAddress?.toLowerCase()!==gmailAccount(env)) {
    try {await google('https://oauth2.googleapis.com/revoke',{method:'POST',body:new URLSearchParams({token:grant.refresh_token})});}
    catch { /* The unaccepted credential is never stored. */ }
    throw new AppError(403,'Le compte Gmail autorisé ne correspond pas à Maison Muezza');
  }
  await env.DB.batch([
    q(env,'INSERT OR REPLACE INTO gmail_connection VALUES (1,?,?,?)',gmailAccount(env),await seal(env,{refresh:grant.refresh_token,modify:true}),now()),
    q(env,'UPDATE email_threads SET history_id=NULL,checked_at=NULL'),
    q(env,"UPDATE settings SET mode='manual',sending_paused=1,gmail_test_at=NULL,send_fault=NULL WHERE id=1"),
  ]);
  await audit(env,actor.role,'gmail.connect',gmailAccount(env));
}

export async function disconnect(env,actor) {
  const record=await row(env,'SELECT ciphertext FROM gmail_connection WHERE id=1');
  await env.DB.batch([q(env,'DELETE FROM gmail_connection'),q(env,"UPDATE settings SET mode='manual',sending_paused=1,gmail_test_at=NULL WHERE id=1")]);
  await audit(env,actor,'gmail.disconnect',gmailAccount(env));
  if(record) {
    try {
      const {refresh}=await open(env,record.ciphertext);
      const response=await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',
        body:new URLSearchParams({token:refresh}),signal:AbortSignal.timeout(5000),redirect:'manual'});
      return {revoked:response.ok};
    } catch {return {revoked:false};}
  }
  return {revoked:true};
}

async function gmailConnection(env) {
  const record=await row(env,'SELECT ciphertext,account FROM gmail_connection WHERE id=1');
  if(record&&(!gmailAccount(env)||record.account!==gmailAccount(env))) throw new AppError(409,'Vérifier le compte Gmail configuré');
  return record?{...record,credentials:await open(env,record.ciphertext)}:null;
}

export async function gmailStatus(env) {
  const status=await row(env,`SELECT gmail_checked_at AS last_success,
    (SELECT count(*) FROM email_messages) AS synchronized,
    (SELECT detail FROM agent_runs WHERE kind='Gmail' AND state='Erreur' ORDER BY started_at DESC LIMIT 1) AS last_error,
    (SELECT started_at FROM agent_runs WHERE kind='Gmail' AND state='Erreur' ORDER BY started_at DESC LIMIT 1) AS last_error_at
    FROM settings WHERE id=1`);
  try{
    const connection=await gmailConnection(env);
    return {...status,connected:!!connection,modify:connection?.credentials.modify===true};
  }catch{
    return {...status,connected:false,modify:false,connection_error:'Vérifiez le compte Gmail configuré et la clé de chiffrement.'};
  }
}

async function access(env,connection) {
  if(connection===undefined)connection=await gmailConnection(env);
  if(!connection) return '';
  const credentials=connection.credentials;
  const grant=await tokens(env,{grant_type:'refresh_token',refresh_token:credentials.refresh});
  if(grant.refresh_token && grant.refresh_token!==credentials.refresh) {
    await run(env,'UPDATE gmail_connection SET ciphertext=? WHERE ciphertext=?',
      await seal(env,{...credentials,refresh:grant.refresh_token}),connection.ciphertext);
  }
  return grant.access_token;
}

async function gmail(env,token,path,method='GET',body,beforeRequest) {
  const settings=await row(env,'SELECT gmail_limit FROM settings WHERE id=1');
  if(!await reserve(env,'gmail-api',settings.gmail_limit)) throw new AppError(429,'Quota interne de messagerie atteint');
  if(beforeRequest&&!await beforeRequest())return null;
  return google(API+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined});
}

const messageID=id=>id+'@muezza-sourcing.invalid';
export function signedBody(body,signature='L’équipe Maison Muezza') {
  const clean=body.split('\n').filter(line=>![signature,'Prénom - Co-founder de Maison Muezza','L’équipe Maison Muezza'].includes(line.trim())).join('\n').trim();
  return clean+'\n\n'+signature;
}

export function mime(item,parent,sender,signature,source=null,files=[]) {
  const iso64=value=>encode(value).replace(/-/g,'+').replace(/_/g,'/');
  const encoded=value=>{const s=iso64(value);return s+'='.repeat((4-s.length%4)%4);};
  const subject=text(item.subject,150).replace(/[\r\n]/g,' ');
  const wrap=value=>(value.match(/.{1,76}/g)||[]).join('\r\n');
  const recipients=mailRecipients(item);
  const headers=['From: Maison Muezza <'+email(sender)+'>',...Object.entries({To:recipients.to,Cc:recipients.cc,Bcc:recipients.bcc})
    .filter(([,values])=>values.length).map(([field,values])=>field+': '+values.map(email).join(',\r\n ')),
    'Subject: '+(subject.match(/.{1,12}/gu)??['']).map(chunk=>'=?UTF-8?B?'+encoded(chunk)+'?=').join('\r\n '),
    'Message-ID: <'+messageID(item.id)+'>','MIME-Version: 1.0'];
  if(parent&&item.compose_mode!=='forward'){
    const metadata=source?.reply_headers?JSON.parse(source.reply_headers):null;
    const target=metadata?.id??'<'+messageID(parent.id)+'>';
    const references=[...new Set([...(metadata?.references??[]),target])];
    headers.push('In-Reply-To: '+target,'References: '+references.join('\r\n '));
  }
  const plain=['Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap(encoded(signedBody(item.body,signature)))];
  if(!files.length)return encode([...headers,...plain].join('\r\n'));
  const boundary='muezza-'+uuid();
  return encode([...headers,'Content-Type: multipart/mixed; boundary="'+boundary+'"','','--'+boundary,...plain,
    ...files.flatMap(file=>['--'+boundary,'Content-Type: application/octet-stream','Content-Transfer-Encoding: base64',
      'Content-Disposition: attachment;'," filename*=UTF-8''"+encodeURIComponent(file.name).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16)),
      '',wrap(file.data)]),'--'+boundary+'--',''].join('\r\n'));
}

export async function queue(env,{supplier,kind='initial',parent=null,content,recipient,reportId=null,at=now(),source=null,compose=null,recipients=null}) {
  const id=uuid(), created=now();
  const {signature}=await row(env,'SELECT signature FROM settings WHERE id=1');
  const result=await run(env,`INSERT INTO outreach_queue
    (id,supplier_id,parent_id,recipient,kind,subject,body,status,scheduled_at,created_at,updated_at,report_id,held,source_message,compose_mode,recipients)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ?=0 OR NOT EXISTS
    (SELECT 1 FROM outreach_queue WHERE parent_id=? AND kind='reply' AND source_message IS ? AND compose_mode IS ?
      AND status IN ('draft','approved','sending','uncertain'))
    ON CONFLICT DO NOTHING`,
    id,supplier?.id??null,parent?.id??null,recipient??supplier.email,kind,text(content.subject,150),signedBody(text(content.body,8000),signature),
    'draft',at,created,created,reportId,Number(kind==='reply'&&!!parent),source,compose,recipients?JSON.stringify(recipients):null,
    Number(kind==='reply'&&!!parent),parent?.id??null,source,compose);
  return result.meta.changes?id:null;
}

export async function suppress(env,kind,value,reason) {
  await env.DB.batch([
    q(env,'INSERT OR IGNORE INTO suppression_list VALUES (?,?,?,?)',kind,value,reason,now()),
    q(env,`UPDATE outreach_queue SET status='cancelled',error=?,updated_at=? WHERE status IN ('draft','approved')
      AND (recipient=? OR supplier_id IN (SELECT id FROM suppliers WHERE id=? OR domain=?))`,reason,now(),value,value,value),
    q(env,`UPDATE suppliers SET status='Ne plus contacter',updated_at=? WHERE id=? OR email=? OR domain=?`,
      now(),value,value,value),
  ]);
}

async function stopSending(env,message) {
  await run(env,'UPDATE settings SET sending_paused=1,send_fault=? WHERE id=1',text(message,200));
}

function headersOf(payload) {
  return Object.fromEntries((payload?.headers??[]).map(h=>[h.name.toLowerCase(),h.value]));
}

function mailContent(payload) {
  if(!payload||payload.filename) return '';
  if(payload.mimeType==='text/plain'&&payload.body?.data) {
    try {return text(decode(payload.body.data.slice(0,22000)),14000);} catch {return '';}
  }
  for(const part of payload.parts??[]) {
    const body=mailContent(part);
    if(body) return body;
  }
  if(payload.mimeType==='text/html'&&payload.body?.data) {
    try {return text(decode(payload.body.data.slice(0,22000)).replace(/<[^>]*>/g,' '),14000);} catch {return '';}
  }
  return '';
}
function attachments(payload) {
  const files=[];
  function walk(part) {
    if(!part||files.length>=12)return;
    if(part.filename){
      const name=text(part.filename,180).replace(/[\\/\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,'_');
      if(name)files.push({name,size:Number(part.body?.size)||0,body:part.body});
      return;
    }
    for(const child of part.parts??[])walk(child);
  }
  walk(payload);
  return files;
}

function htmlPart(part,depth=0){
  if(!part||part.filename||depth>12)return null;
  if(part.mimeType==='text/html')return part.body;
  for(const child of part.parts??[]){
    const match=htmlPart(child,depth+1);
    if(match)return match;
  }
  return null;
}

export async function originalMessage(env,id){
  const saved=await row(env,`SELECT m.gmail_id,m.gmail_thread FROM email_messages m
    JOIN email_threads t ON t.gmail_id=m.gmail_thread WHERE m.gmail_id=? AND t.supplier_id IS NOT NULL`,id);
  if(!saved)throw new AppError(404,'Message introuvable.');
  const token=await access(env);
  if(!token)throw new AppError(409,'Gmail déconnecté');
  const path='/messages/'+encodeURIComponent(id);
  const mail=await gmail(env,token,path+'?format=full&fields=id,threadId,payload');
  if(mail.id!==id||saved.gmail_thread!==mail.threadId)throw new AppError(409,'Le message ne correspond plus au fil Gmail.');
  const part=htmlPart(mail.payload);
  if(!part)return {html:null};
  if(part.size>250000)throw new AppError(413,'Le rendu HTML dépasse 250 Ko. Utilisez la version texte.');
  const {data}=part.attachmentId?await gmail(env,token,path+'/attachments/'+encodeURIComponent(part.attachmentId)):part;
  if(!data)return {html:null};
  if(data.length>333336)throw new AppError(413,'Le rendu HTML dépasse 250 Ko. Utilisez la version texte.');
  const html=decode(data);
  if(html.length>250000)throw new AppError(413,'Le rendu HTML dépasse 250 Ko. Utilisez la version texte.');
  return {html};
}

export async function downloadFile(env,id) {
  const file=await row(env,`SELECT f.*,d.name,m.gmail_thread FROM gmail_files f
    JOIN documents d ON d.id=f.document_id JOIN email_messages m ON m.gmail_id=f.message_id
    JOIN email_threads t ON t.gmail_id=m.gmail_thread AND t.supplier_id=d.supplier_id WHERE f.document_id=?`,id);
  if(!file)throw new AppError(404,'Pièce jointe introuvable');
  if(!/\.(pdf|xlsx|csv|png|jpe?g|docx|txt)$/i.test(file.name))throw new AppError(415,'Format non pris en charge');
  if(file.size>5*1024*1024)throw new AppError(413,'Fichier supérieur à 5 Mo');
  const token=await access(env);
  if(!token)throw new AppError(409,'Gmail déconnecté');
  const path='/messages/'+encodeURIComponent(file.message_id);
  const mail=await gmail(env,token,path+'?format=full');
  const part=attachments(mail.payload)[file.part_index];
  if(mail.id!==file.message_id||mail.threadId!==file.gmail_thread||!part||part.name!==file.name||part.size!==file.size)
    throw new AppError(409,'La pièce jointe ne correspond plus au message');
  const {data}=part.body.attachmentId?
    await gmail(env,token,path+'/attachments/'+encodeURIComponent(part.body.attachmentId)):part.body;
  if(!data||data.length>7000000)throw new AppError(422,'Fichier absent ou trop volumineux');
  const bytes=unb64(data);
  if(bytes.length!==file.size)throw new AppError(422,'Fichier incomplet');
  return new Response(bytes,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name)}});
}
function gmailLabels(mail){
  const labels=new Set(mail.labelIds??[]);
  return {reviewed:Number(!labels.has('UNREAD')),folder:labels.has('TRASH')?'trash':labels.has('INBOX')?'inbox':'archive',
    starred:Number(labels.has('STARRED'))};
}

export async function reviewMessage(env,id,reviewed) {
  const result=await lease(env,'gmail',120,async()=>{
    const message=await row(env,`SELECT m.gmail_id,m.gmail_thread FROM email_messages m
      JOIN email_threads t ON t.gmail_id=m.gmail_thread WHERE m.gmail_id=?`,id);
    if(!message)throw new AppError(404,'Message introuvable');
    const connection=await gmailConnection(env);
    const synchronized=connection?.credentials.modify===true;
    if(synchronized){
      let updated;
      try{
        const token=await access(env,connection);
        if(!token)throw new AppError(409,'Reconnectez Gmail');
        updated=await gmail(env,token,'/messages/'+encodeURIComponent(id)+'/modify','POST',
          reviewed?{removeLabelIds:['UNREAD']}:{addLabelIds:['UNREAD']});
      }catch(error){
        if(error instanceof AppError)throw error;
        throw new AppError(502,'Gmail n’a pas confirmé le changement de lecture. Réessayez ou reconnectez le compte.');
      }
      if(updated.id!==id||updated.threadId!==message.gmail_thread||gmailLabels(updated).reviewed!==Number(reviewed))
        throw new AppError(502,'Gmail a renvoyé un état de lecture différent. Synchronisez la boîte de réception.');
    }
    await run(env,'UPDATE email_messages SET reviewed=? WHERE gmail_id=?',Number(reviewed),id);
    return {ok:true,synchronized};
  });
  if(!result)throw new AppError(409,'Une synchronisation Gmail est en cours. Réessayez dans un instant.');
  return result;
}

const folderActions={
  archive:{folder:'archive',body:{removeLabelIds:['INBOX']}},
  trash:{folder:'trash',path:'/trash'},
  restore:{folder:'inbox',body:{addLabelIds:['INBOX']}},
  star:{starred:1,body:{addLabelIds:['STARRED']}},
  unstar:{starred:0,body:{removeLabelIds:['STARRED']}}
};

export async function organizeMessages(env,ids,action) {
  if(!Object.hasOwn(folderActions,action)||!Array.isArray(ids)||ids.length===0||ids.length>8||
    ids.some(id=>typeof id!=='string'||!id||id.length>120))throw new AppError(400,'Sélectionnez de 1 à 8 messages et une action valide');
  const command=folderActions[action];
  const result=await lease(env,'gmail',120,async()=>{
    const connection=await gmailConnection(env);
    const synchronized=connection?.credentials.modify===true;
    let token;
    if(synchronized){
      try{token=await access(env,connection);}catch{throw new AppError(502,'Reconnectez Gmail avant de classer les messages.');}
      if(!token)throw new AppError(409,'Reconnectez Gmail avant de classer les messages.');
    }
    const updated=[],failed=[];
    for(const id of new Set(ids)){
      const current=await row(env,`SELECT m.* FROM email_messages m
        JOIN email_threads t ON t.gmail_id=m.gmail_thread WHERE m.gmail_id=?`,id);
      if(!current){failed.push(id);continue;}
      if(action==='archive'&&current.folder==='trash'){failed.push(id);continue;}
      let labels={folder:command.folder??current.folder,starred:command.starred??current.starred,reviewed:current.reviewed};
      if(synchronized){
        const path=action==='restore'&&current.folder==='trash'?'/untrash':command.path??'/modify';
        try{
          const message=await gmail(env,token,'/messages/'+encodeURIComponent(id)+path,'POST',path==='/modify'?command.body:undefined);
          if(message.id!==id||message.threadId!==current.gmail_thread)throw new Error('Résultat Gmail inattendu');
          labels=gmailLabels(message);
          if(action!=='restore'&&(labels.folder!==(command.folder??labels.folder)||labels.starred!==(command.starred??labels.starred)))
            throw new Error('Libellé Gmail non confirmé');
        }catch{failed.push(id);continue;}
      }
      await run(env,'UPDATE email_messages SET folder=?,starred=?,reviewed=? WHERE gmail_id=?',labels.folder,labels.starred,labels.reviewed,id);
      updated.push(id);
    }
    return {updated,failed,synchronized};
  });
  if(!result)throw new AppError(409,'Une synchronisation Gmail est en cours. Réessayez dans un instant.');
  return result;
}

const inboundGmail=mail=>!mail.labelIds?.includes('SENT')&&!mail.labelIds?.includes('DRAFT');

async function updateGmailLabels(env,thread,previous,messages){
  const changed=messages.filter(mail=>{
    const current=previous.get(mail.id);
    return current&&Object.entries(gmailLabels(mail)).some(([key,value])=>current[key]!==value);
  });
  if(!changed.length)return;
  const updates=JSON.stringify(changed.map(mail=>({id:mail.id,...gmailLabels(mail)})));
  await run(env,`WITH labels AS (SELECT json_extract(value,'$.id') id,json_extract(value,'$.reviewed') reviewed,
    json_extract(value,'$.folder') folder,json_extract(value,'$.starred') starred FROM json_each(?))
    UPDATE email_messages AS m SET reviewed=labels.reviewed,folder=labels.folder,starred=labels.starred
    FROM labels WHERE m.gmail_thread=? AND m.gmail_id=labels.id`,updates,thread);
}

async function readThread(env,token,thread,syncLabels) {
  const path='/threads/'+encodeURIComponent(thread.gmail_id);
  let current;
  if(thread.history_id&&thread.compose_headers_checked) {
    current=await gmail(env,token,path+'?format=minimal&fields=historyId'+(syncLabels?',messages(id,labelIds)':''));
    if(current.historyId===thread.history_id) {
      await run(env,'UPDATE email_threads SET checked_at=? WHERE gmail_id=?',now(),thread.gmail_id);
      return true;
    }
  }
  const previous=new Map((await rows(env,'SELECT gmail_id,reviewed,folder,starred FROM email_messages WHERE gmail_thread=?',thread.gmail_id)).map(r=>[r.gmail_id,r]));
  if(syncLabels&&current?.messages?.length&&current.messages.every(mail=>!inboundGmail(mail)||previous.has(mail.id))){
    await updateGmailLabels(env,thread.gmail_id,previous,current.messages);
    await run(env,'UPDATE email_threads SET checked_at=?,history_id=? WHERE gmail_id=?',now(),current.historyId??null,thread.gmail_id);
    return true;
  }
  const response=await gmail(env,token,path+'?format=full&fields=historyId,messages(id,internalDate,labelIds,snippet,payload)');
  const messages=response.messages??[];
  if(syncLabels)await updateGmailLabels(env,thread.gmail_id,previous,messages);
  if(!thread.compose_headers_checked){
    const updates=messages.filter(mail=>previous.has(mail.id)).map(mail=>({id:mail.id,headers:replyHeaders(headersOf(mail.payload))}));
    for(let i=0;i<updates.length;i+=40){
      await run(env,`UPDATE email_messages AS m SET reply_headers=json_extract(v.value,'$.headers')
        FROM json_each(?) v WHERE m.gmail_thread=? AND m.gmail_id=json_extract(v.value,'$.id') AND m.reply_headers IS NULL`,
      JSON.stringify(updates.slice(i,i+40)),thread.gmail_id);
    }
  }
  const incoming=messages.filter(mail=>inboundGmail(mail)&&!previous.has(mail.id));
  for (const mail of incoming.slice(0,2)) {
    const headers=headersOf(mail.payload);
    if (email(headers.from?.match(/<([^>]+)>/)?.[1]??headers.from)===gmailAccount(env)) continue;
    const files=attachments(mail.payload);
    const message=mailContent(mail.payload)||text(mail.snippet,800);
    const classification=classifyReply(headers.subject||'',message,headers,files.length>0);
    const meaningful=!['Absence temporaire','Réponse automatique'].includes(classification);
    const received=new Date(Number(mail.internalDate)||Date.now()).toISOString();
    const rejected=['Refus','Désinscription','Adresse invalide'].includes(classification);
    const statuses={'Catalogue reçu':'Catalogue reçu','Devis reçu':'Devis reçu','Refus':'Non intéressé',
      'Désinscription':'Ne plus contacter','Adresse invalide':'À vérifier'};
    const metadata=JSON.stringify(files.map(({name,size})=>({id:uuid(),name,size})));
    const labels=syncLabels?gmailLabels(mail):{reviewed:0,folder:'inbox',starred:0};
    const documents=files.length?[
      q(env,`INSERT INTO documents SELECT json_extract(value,'$.id'),?,json_extract(value,'$.name'),'Gmail','À importer',
        'Pièce jointe du fournisseur. Vérifiez son origine avant de l’ouvrir.',? FROM json_each(?)`,thread.supplier_id,now(),metadata),
      q(env,`INSERT INTO gmail_files SELECT json_extract(value,'$.id'),?,key,json_extract(value,'$.size') FROM json_each(?)`,
        mail.id,metadata),
    ]:[];
    await env.DB.batch([
      q(env,`INSERT OR IGNORE INTO email_messages(gmail_id,gmail_thread,sender,subject,body,classification,received_at,reviewed,folder,starred,reply_headers)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`,mail.id,thread.gmail_id,
        text(headers.from,300),text(headers.subject,250),message,classification,received,labels.reviewed,labels.folder,labels.starred,JSON.stringify(replyHeaders(headers))),
      ...documents,
      q(env,'UPDATE email_threads SET updated_at=? WHERE gmail_id=?',now(),thread.gmail_id),
      ...(meaningful?[
        q(env,'UPDATE email_threads SET replied_at=coalesce(replied_at,?) WHERE gmail_id=?',received,thread.gmail_id),
        q(env,`UPDATE outreach_queue SET status='cancelled',error='Réponse reçue',updated_at=? WHERE kind IN ('follow7','follow21')
          AND status IN ('draft','approved') AND parent_id IN (SELECT id FROM outreach_queue WHERE gmail_thread=? AND supplier_id=?)`,now(),thread.gmail_id,thread.supplier_id),
        q(env,"UPDATE suppliers SET status=?,updated_at=? WHERE id=? AND status NOT IN ('Exclu','Ne plus contacter')",statuses[classification]||'Réponse reçue',now(),thread.supplier_id),
      ]:[]),
    ]);
    if(rejected) await suppress(env,'supplier',thread.supplier_id,classification);
    if(classification==='Recommandation d’un autre fournisseur') {
      const referrals=[...new Set((message.match(/https:\/\/[^\s<>()[\]"]+/g)??[])
        .map(link=>url(link.replace(/[.,;]+$/,''))).filter(Boolean))].slice(0,4);
      for(const link of referrals) {
        await run(env,`INSERT OR IGNORE INTO search_results(id,url,title,excerpt,created_at)
          VALUES (?,?,?,?,?)`,uuid(),link,new URL(link).hostname,'Recommandation fournisseur, adresse à vérifier',received);
      }
    }
    if(classification==='Adresse invalide') {
      const contact=await row(env,'SELECT email FROM suppliers WHERE id=?',thread.supplier_id);
      if(contact?.email) await suppress(env,'email',contact.email,classification);
      const failures=await row(env,"SELECT count(*) AS n FROM email_messages WHERE classification='Adresse invalide' AND received_at>=?",afterDays(now(),-2));
      if(failures.n>=2) await stopSending(env,'Erreurs de distribution répétées');
    }
  }
  await run(env,'UPDATE email_threads SET checked_at=?,history_id=?,compose_headers_checked=1 WHERE gmail_id=?',now(),
    incoming.length<=2?response.historyId??null:null,thread.gmail_id);
  return incoming.length<=2;
}

async function finalize(env,item,result) {
  if(!result.id||!result.threadId) throw new Error('Résultat Gmail incomplet');
  const at=now();
  const statements=[q(env,"UPDATE outreach_queue SET status='sent',sent_at=?,gmail_id=?,gmail_thread=?,error=NULL,updated_at=? WHERE id=?",
    at,result.id,result.threadId,at,item.id)];
  if (item.supplier_id) {
    statements.push(q(env,'INSERT OR IGNORE INTO email_threads(gmail_id,supplier_id,updated_at) VALUES (?,?,?)',
      result.threadId,item.supplier_id,at));
    if(item.kind==='initial') statements.push(q(env,"UPDATE suppliers SET status='Contacté',updated_at=? WHERE id=? AND status NOT IN ('Exclu','Ne plus contacter')",at,item.supplier_id));
  }
  if (item.kind==='test') statements.push(q(env,'UPDATE settings SET gmail_test_at=? WHERE id=1',at));
  await env.DB.batch(statements);
}

async function reconcile(env,token,item) {
  const query=new URLSearchParams({q:'in:sent rfc822msgid:'+messageID(item.id),maxResults:'2'});
  const data=await gmail(env,token,'/messages?'+query);
  if(data.messages?.length===1) {
    await finalize(env,item,data.messages[0]);
    return true;
  }
  await stopSending(env,'Envoi incertain. Vérifiez la boîte Envoyés avant reprise.');
  return false;
}

const automaticThreshold=settings=>Math.max(35,settings.opportunity_threshold);
const automaticEligibility=`s.status IN ('Qualifié','À contacter','Brouillon prêt')
  AND s.website<>'' AND s.country<>'' AND s.category<>'' AND s.category<>'Autre'
  AND (s.registry<>'' OR s.legal_name<>'')
  AND trim(coalesce(json_extract(s.details,'$.contactEvidence'),''))<>''
  AND trim(coalesce(json_extract(s.details,'$.outreachBasis'),''))<>''
  AND (trim(coalesce(json_extract(s.details,'$.products'),''))<>''
    OR trim(coalesce(json_extract(s.details,'$.terms'),''))<>'')
  AND NOT EXISTS (SELECT 1 FROM compliance_checks c
    WHERE c.owner_type='supplier' AND c.owner_id=s.id AND c.state='risk')`;

function automaticallyQualified(env,settings,id){
  return row(env,`SELECT s.id FROM suppliers s JOIN supplier_opportunity_scores points ON points.id=s.id
    JOIN supplier_assessments assessment ON assessment.id=s.id
    WHERE s.id=? AND assessment.auto_verified=1 AND points.opportunity_score>=? AND ${automaticEligibility}`,id,automaticThreshold(settings));
}

async function dispatch(env,token,item,settings,supplier,parent,manual,syncLabels=false) {
  const scheduled=manual?.mode==='scheduled';
  const mode=scheduled?'scheduled':manual?'manual':'automatic';
  const followup=item.kind.startsWith('follow');
  const date=unixDayParis();
  const recipients=mailRecipients(item);
  const addresses=allRecipients(recipients);
  if(!recipients.to.length||addresses.length>recipientLimit){
    if(mode==='manual')throw new AppError(400,'Saisissez un destinataire et respectez la limite de cinq adresses.');
    return false;
  }
  const {n,initial}=await row(env,`SELECT coalesce(sum(recipient_count),0) n,coalesce(sum(kind='initial'),0) initial FROM outreach_queue WHERE dispatch_day=?`,date);
  if(settings.simulation) return false;
  const limits=sendLimits(settings);
  if(n+addresses.length>limits.sent||(item.kind==='initial'&&initial>=limits['first-contact'])) return false;
  if(followup){
    const thread=parent?.gmail_thread?await row(env,'SELECT * FROM email_threads WHERE gmail_id=?',parent.gmail_thread):null;
    if(!thread||thread.replied_at||!await followupTiming(env,item,parent,settings)||!await readThread(env,token,thread,syncLabels))return false;
  }
  const claim=await run(env,`UPDATE outreach_queue SET status='sending',dispatch_day=?,updated_at=?,subject=?,body=?,dispatch_mode=?,
    recipient=?,recipients=?,recipient_count=? WHERE id=? AND status=? AND updated_at=? AND (held=0 OR ?=1)`,date,now(),item.subject,item.body,mode,
    item.recipient,item.recipients??null,addresses.length,item.id,item.status,item.updated_at,Number(mode==='manual'));
  if(!claim.meta.changes) return false;
  const release=()=>run(env,"UPDATE outreach_queue SET status=?,dispatch_day=NULL,updated_at=?,dispatch_mode=? WHERE id=? AND status='sending'",item.status,now(),item.dispatch_mode,item.id);
  const gate=await row(env,'SELECT * FROM settings WHERE id=1');
  let error='';
  if(gate.simulation) error='Simulation sans envoi';
  const temporarilyPaused=item.kind!=='test'&&(scheduled?gate.automation_paused:
    !manual&&(gate.automation_paused||gate.sending_paused||gate.mode==='manual'||gate.send_fault));
  if(temporarilyPaused)error='Envois automatiques suspendus';
  if(followup&&!manual&&item.status==='draft'&&!gate.followup_auto){await release();return false;}
  if(manual&&(gate.send_fault||!gate.gmail_test_at))error='Effectuez le test Gmail et résolvez les incidents d’envoi';
  if(!manual&&!temporarilyPaused&&item.supplier_id&&item.status==='draft'&&gate.mode!=='automatic')error='Validation requise';
  if(item.kind==='report'&&(!gate.report_mail||item.recipient!==gmailAccount(env))) error='Rapports Gmail désactivés';
  if(supplier) {
    const current=await row(env,`SELECT s.*,a.risk effective_risk,a.critical,a.auto_verified,a.version AS assessment_version FROM suppliers s
      JOIN supplier_assessments a ON a.id=s.id WHERE s.id=?`,supplier.id);
    const reasons=JSON.parse(current.reasons);
    const compliance=await row(env,"SELECT 1 FROM compliance_checks WHERE owner_type='supplier' AND owner_id=? AND state='risk' LIMIT 1",current.id);
    const excluded=await recipientsExcluded(env,current,addresses);
    if(excluded||((item.kind==='initial'||followup)&&(current.status==='À vérifier'||!current.country))||BLOCKED_STATUS.includes(current.status)||!current.published||!email(current.email)||
        (!item.compose_mode&&current.email!==item.recipient)||
        !JSON.parse(current.details).outreachBasis) error='Prospection non autorisée pour cette fiche';
    if(compliance||reasons.includes('Restrictions de revente à vérifier'))error='Contrôles de conformité ou restrictions de revente à résoudre sur la fiche fournisseur';
    if(current.critical)error='Envoi bloqué par un risque critique documenté sur la fiche fournisseur';
    if(current.effective_risk>=60&&!error){
      if(!manual||scheduled)error='Risque élevé · envoi automatique ou programmé bloqué';
      else if(manual.exceptional!==true||manual.supplierVersion!==current.assessment_version)error='Revoyez le risque sur la fiche et confirmez le contact exceptionnel';
      else await audit(env,manual.actor,'outreach.exceptional-contact',item.id);
    }
    if(!manual&&!error&&item.status==='draft'&&(!current.auto_verified||item.kind==='initial'&&!await automaticallyQualified(env,gate,current.id)))
      error='Qualification automatique insuffisante';
    if (followup) {
      const thread=parent?.gmail_thread?await row(env,'SELECT replied_at FROM email_threads WHERE gmail_id=?',parent.gmail_thread):null;
      if(!thread||thread.replied_at) error='Relance interrompue';
    }
  }
  if(!error&&supplier&&/spécialisée dans la revente de cosmétiques via la vente en live|reselling beauty products through live shopping/i.test(item.body)){
    error='Ancien modèle commercial. Modifiez le brouillon avant de l’envoyer.';
    await run(env,"UPDATE outreach_queue SET status='draft',held=1,dispatch_day=NULL,approval_at=NULL,error=?,updated_at=? WHERE id=?",error,now(),item.id);
    if(mode==='manual')throw new AppError(409,error);
    return false;
  }
  if(error) {
    if(mode==='manual'||temporarilyPaused||error==='Qualification automatique insuffisante'||gate.simulation||
      scheduled&&(gate.send_fault||!gate.gmail_test_at))await release();
    else await run(env,"UPDATE outreach_queue SET status='cancelled',dispatch_day=NULL,error=? WHERE id=?",error,item.id);
    if(mode==='manual')throw new AppError(409,error);
    return false;
  }
  if(mode==='manual')await audit(env,manual.actor,'outreach.manual-request',item.id);
  try {
    const source=item.source_message?await row(env,'SELECT reply_headers FROM email_messages WHERE gmail_id=?',item.source_message):null;
    const files=supplier?await outgoingFiles(env,item.id,true):[];
    const reference=item.kind==='follow21'?await row(env,"SELECT id FROM outreach_queue WHERE parent_id=? AND kind='follow7' AND status='sent'",item.parent_id):parent;
    const response=await gmail(env,token,'/messages/send','POST',{raw:mime(item,reference,gmailAccount(env),gate.signature,source,files),
      ...(parent?.gmail_thread&&item.compose_mode!=='forward'?{threadId:parent.gmail_thread}:{})},async()=>{
      if(supplier&&await recipientsExcluded(env,supplier,addresses))return false;
      if(supplier){
        const assessment=await row(env,'SELECT critical,risk,auto_verified,compliance_risk,version FROM supplier_assessments WHERE id=?',supplier.id);
        if(!assessment||assessment.critical||assessment.compliance_risk||
          (assessment.risk>=60&&(!manual||scheduled||!manual.exceptional||manual.supplierVersion!==assessment.version))||
          (!manual&&item.status==='draft'&&!assessment.auto_verified))return false;
      }
      const current=await row(env,`SELECT automation_paused,sending_paused,simulation,mode,send_fault,gmail_test_at,followup_auto,
        EXISTS(SELECT 1 FROM gmail_connection WHERE account=?) AS connected FROM settings WHERE id=1`,gmailAccount(env));
      if(!current.connected||current.simulation||current.send_fault)return false;
      if(manual)return Boolean(current.gmail_test_at)&&(!scheduled||!current.automation_paused);
      if(followup&&item.status==='draft'&&!current.followup_auto)return false;
      return item.kind==='test'||(!current.automation_paused&&!current.sending_paused&&current.mode!=='manual'&&Boolean(current.gmail_test_at));
    });
    if(!response){await release();return false;}
    if(item.kind==='test') await gmail(env,token,'/messages/'+encodeURIComponent(response.id)+'?format=minimal');
    await finalize(env,item,response);
    return true;
  } catch(error) {
    if(error.status===429&&item.kind!=='test') {
      await release();
      if(mode==='manual')throw new AppError(429,'Limite Gmail atteinte. Réessayez plus tard.');
      return false;
    }
    await run(env,"UPDATE outreach_queue SET status='uncertain',error=?,updated_at=? WHERE id=?",
      'Résultat Gmail à vérifier',now(),item.id);
    await stopSending(env,'Résultat d’envoi Gmail incertain');
    return false;
  }
}

export function recipientsExcluded(env,supplier,addresses){
  return row(env,`SELECT 1 FROM suppression_list WHERE (kind='supplier' AND value=?) OR
    (kind='email' AND (value=? OR value IN (SELECT value FROM json_each(?)))) OR
    (kind='domain' AND (value=? OR value IN (SELECT value FROM json_each(?)))) LIMIT 1`,
    supplier.id,supplier.email,JSON.stringify(addresses),supplier.domain,JSON.stringify([...addresses,supplier.email].map(address=>address.split('@')[1])));
}

export async function sendNow(env,item,manual) {
  const result=await lease(env,'gmail',120,async()=>{
    const settings=await row(env,'SELECT * FROM settings WHERE id=1');
    if(settings.simulation||settings.send_fault||!settings.gmail_test_at)
      throw new AppError(409,'Vérifiez la simulation, le test Gmail et les incidents avant d’envoyer');
    if(await row(env,"SELECT 1 FROM outreach_queue WHERE status IN ('sending','uncertain') LIMIT 1"))
      throw new AppError(409,'Vérifiez les envois Gmail en cours ou incertains avant de réessayer');
    const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',item.supplier_id);
    if(!supplier)throw new AppError(409,'Fiche fournisseur introuvable');
    const parent=item.parent_id?await row(env,'SELECT * FROM outreach_queue WHERE id=?',item.parent_id):null;
    const connection=await gmailConnection(env);
    const token=await access(env,connection);
    if(!token)throw new AppError(409,'Connectez Gmail avant d’envoyer');
    const sent=await dispatch(env,token,item,settings,supplier,parent,manual,connection.credentials.modify===true);
    if(!sent){
      const current=await row(env,'SELECT status FROM outreach_queue WHERE id=?',item.id);
      throw new AppError(409,current?.status==='uncertain'?'Résultat Gmail incertain. Vérifiez la boîte Envoyés avant toute nouvelle tentative.':
        'Envoi indisponible. Vérifiez les quotas, l’état de Gmail et la version du brouillon.');
    }
    return {sent:true};
  });
  if(!result)throw new AppError(409,'Une opération Gmail est déjà en cours. Réessayez dans un instant.');
  return result;
}

export async function testMail(env,actor) {
  const valid=email(env.GMAIL_TEST_RECIPIENT);
  if(!valid) throw new AppError(409,'Adresse de test autorisée absente de la configuration');
  return lease(env,'gmail',120,async()=>{
    const settings=await row(env,'SELECT * FROM settings WHERE id=1');
    if(settings.simulation) throw new AppError(409,'Test d’envoi désactivé en simulation');
    const token=await access(env);
    if(!token) throw new AppError(409,'Connecter Gmail avant le test');
    if(settings.send_fault) throw new AppError(409,'Incident Gmail à vérifier');
    if(!await reserve(env,'gmail-test',2)) throw new AppError(429,'Limite de deux tests Gmail par jour');
    const id=await queue(env,{kind:'test',recipient:valid,content:{subject:'Test Gmail — Maison Muezza',
      body:'Vérification technique de la connexion Gmail de Muezza Sourcing. Aucune action nécessaire.'}});
    const item=await row(env,'SELECT * FROM outreach_queue WHERE id=?',id);
    const sent=await dispatch(env,token,item,settings);
    await audit(env,actor,'gmail.test',id);
    return {sent};
  });
}

// Start only the first contact for the supplier just added or qualified.
export async function firstContact(env,id,ctx){
  const settings=await row(env,'SELECT * FROM settings WHERE id=1');
  if(settings.mode==='manual'||settings.automation_paused)return;
  const supplier=await row(env,`SELECT * FROM suppliers s WHERE id=? AND published=1 AND email<>''
    AND status IN ('Découvert','Qualifié','À contacter') AND risk<60 AND country<>''
    AND json_extract(details,'$.contactEvidence')<>'' AND json_extract(details,'$.outreachBasis')<>''
    AND NOT EXISTS (SELECT 1 FROM suppression_list x WHERE (x.kind='supplier' AND x.value=s.id)
      OR (x.kind='email' AND x.value=s.email) OR (x.kind='domain' AND x.value=s.domain))`,id);
  if(!supplier)return;
  const message=await queue(env,{supplier,content:draft(supplier,settings.signature)});
  if(message)await run(env,"UPDATE suppliers SET status='Brouillon prêt' WHERE id=? AND status=?",id,supplier.status);
  if(settings.mode==='automatic'&&!settings.simulation&&sendingWindow(supplier.country,JSON.parse(supplier.details).timezone)){
    ctx.waitUntil(lease(env,'gmail',120,async()=>{
      const gate=await row(env,'SELECT * FROM settings WHERE id=1');
      if(gate.mode!=='automatic'||gate.simulation||gate.automation_paused||gate.sending_paused||gate.send_fault||!gate.gmail_test_at)return;
      if(await row(env,"SELECT 1 FROM outreach_queue WHERE status IN ('uncertain','sending') LIMIT 1"))return;
      const item=await row(env,"SELECT * FROM outreach_queue WHERE supplier_id=? AND kind='initial' AND status='draft' AND held=0",id);
      if(!item||!await automaticallyQualified(env,gate,supplier.id))return;
      const token=await access(env);
      if(token)await dispatch(env,token,item,gate,supplier);
    }).catch(async error=>{
      if(error.status!==429)await stopSending(env,'Gmail requiert une vérification');
    }));
  }
}

async function prepare(env,settings) {
  const suppliers=await rows(env,`SELECT s.* FROM suppliers s JOIN supplier_opportunity_scores points ON points.id=s.id
    JOIN supplier_assessments assessment ON assessment.id=s.id
    WHERE points.opportunity_score>=? AND s.status='À contacter' AND s.published=1 AND assessment.risk<60 AND s.country<>''
    AND json_extract(s.details,'$.outreachBasis')<>'' AND
    NOT EXISTS (SELECT 1 FROM outreach_queue o WHERE o.supplier_id=s.id AND o.kind='initial')
    AND NOT EXISTS (SELECT 1 FROM suppression_list x WHERE (x.kind='supplier' AND x.value=s.id)
    OR (x.kind='email' AND x.value=s.email) OR (x.kind='domain' AND x.value=s.domain))
    ORDER BY points.opportunity_score DESC,s.score DESC,s.created_at LIMIT 2`,settings.opportunity_threshold);
  for(const supplier of suppliers) {
    if(await queue(env,{supplier,content:draft(supplier,settings.signature)}))
      await run(env,"UPDATE suppliers SET status='Brouillon prêt' WHERE id=? AND status='À contacter'",supplier.id);
  }
}

async function prepareFollowups(env,settings) {
  const parents=await followupCandidates(env,settings);
  for (const parent of parents) {
    const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',parent.supplier_id);
    const kind=parent.first_sent_at?'follow21':'follow7';
    if(kind==='follow21'&&parent.second_id){
      await run(env,`UPDATE outreach_queue SET status='draft',held=1,error=NULL,dispatch_mode=NULL,approval_at=NULL,scheduled_at=?,updated_at=?
        WHERE id=? AND status='cancelled' AND error='Deuxième relance à recréer après le premier envoi'`,now(),now(),parent.second_id);
      continue;
    }
    const content={...draft(supplier,settings.signature,kind),subject:parent.subject};
    await queue(env,{supplier,kind,parent,content,recipient:parent.recipient});
  }
}

function dueMessages(env,settings,at){
  return rows(env,`SELECT o.*,s.country,json_extract(s.details,'$.timezone') zone
    FROM outreach_queue o JOIN suppliers s ON s.id=o.supplier_id
    LEFT JOIN supplier_opportunity_scores points ON points.id=s.id
    JOIN supplier_assessments assessment ON assessment.id=s.id
    WHERE o.held=0 AND o.dispatch_mode IS NOT 'scheduled' AND o.scheduled_at<=? AND (o.status='approved' OR (?='automatic' AND o.status='draft'
      AND assessment.auto_verified=1
      AND ((?=1 AND o.kind IN ('follow7','follow21')) OR (o.kind='initial' AND points.opportunity_score>=? AND ${automaticEligibility}))))
    AND (o.kind<>'initial' OR s.status<>'À vérifier') AND s.published=1
    AND s.status NOT IN ('Non intéressé','Exclu','Ne plus contacter') AND (s.email=o.recipient OR o.compose_mode IS NOT NULL)
    AND json_extract(s.details,'$.outreachBasis')<>'' AND assessment.risk<60
    AND NOT EXISTS (SELECT 1 FROM suppression_list x WHERE (x.kind='supplier' AND x.value=s.id)
      OR (x.kind='email' AND x.value=s.email) OR (x.kind='domain' AND x.value=s.domain))
    AND (o.kind NOT IN ('follow7','follow21') OR EXISTS (SELECT 1 FROM outreach_queue initial JOIN email_threads t ON t.gmail_id=initial.gmail_thread
      WHERE initial.id=o.parent_id AND t.replied_at IS NULL))
    ORDER BY (o.kind='reply') DESC,o.scheduled_at,o.id LIMIT 20`,at,settings.mode,settings.followup_auto,automaticThreshold(settings));
}

// Reuse the Gmail dispatch filter. Never reserve a slot or mutate the queue for a forecast.
export async function estimateContact(env,item,settings){
  if(!item||!['draft','approved'].includes(item.status)||item.held||settings.simulation||settings.mode==='manual'||
    (item.status==='draft'&&settings.mode!=='automatic')||!settings.connected||!settings.gmail_test_at||
    settings.send_fault||settings.automation_paused||settings.sending_paused)return null;
  if(await row(env,"SELECT 1 FROM outreach_queue WHERE status IN ('sending','uncertain') LIMIT 1"))
    return {reason:'Vérification d’un envoi Gmail en cours'};
  const current=new Date();
  const waiting=await dueMessages(env,settings,current.toISOString());
  const target=waiting.find(m=>m.id===item.id);
  if(!target)return {reason:'Créneau indisponible · vérifier la file et les exclusions'};
  const costs=new Map(waiting.map(message=>[message.id,allRecipients(mailRecipients(message)).length]));
  const usage=await row(env,"SELECT coalesce(sum(recipient_count),0) n,count(*) FILTER(WHERE kind='initial') contacts FROM outreach_queue WHERE dispatch_day=?",unixDayParis());
  const full=usage.n+costs.get(item.id)>settings.max_mail||usage.contacts>=settings.max_new;
  if(!full&&item.status==='draft'&&current-Date.parse(item.created_at)<15000&&sendingWindow(target.country,target.zone,current))
    return {immediate:true};
  const paris=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit'});
  let day=paris.format(current);
  const local=new Map();
  function available(m,at){
    const zone=m.zone||MARKET[m.country]?.[1];
    if(!zone)return false;
    if(!local.has(zone)){
      try{local.set(zone,new Intl.DateTimeFormat('en-GB',{timeZone:zone,weekday:'short',hour:'2-digit',hourCycle:'h23'}));}
      catch{local.set(zone,null);}
    }
    const parts=local.get(zone)?.formatToParts(at);
    const hour=Number(parts?.find(v=>v.type==='hour')?.value);
    return hour>=9&&hour<17&&!['Sat','Sun'].includes(parts.find(v=>v.type==='weekday').value);
  }
  const next=at=>new Date(nextScheduledSlot(at,settings.gmail_minutes,1,10,env.ENABLE_EXTRA_GMAIL_SLOTS==='1'));
  const stop=+current+8*86400000;
  for(let at=next(current);+at<stop;at=next(at)){
    const nextDay=paris.format(at);
    if(day!==nextDay){
      day=nextDay;usage.n=0;usage.contacts=0;
    }
    if(usage.n>=settings.max_mail)continue;
    const index=waiting.findIndex(m=>usage.n+costs.get(m.id)<=settings.max_mail&&(m.kind!=='initial'||usage.contacts<settings.max_new)&&available(m,at));
    if(index<0)continue;
    const [next]=waiting.splice(index,1);
    if(next.id===item.id)return {at:at.toISOString(),full};
    usage.n+=costs.get(next.id);
    if(next.kind==='initial')usage.contacts++;
  }
  return {reason:'Créneau à confirmer · vérifier le fuseau horaire et la file'};
}

export async function gmailCycle(env,{manual=false,slot}={}) {
  return lease(env,'gmail',120,async()=>{
    const settings=await row(env,'SELECT * FROM settings WHERE id=1');
    const id=slot||uuid(), started=now();
    if(slot&&await row(env,'SELECT id FROM agent_runs WHERE id=?',slot)) return null;
    await env.DB.batch([
      q(env,"UPDATE agent_runs SET state='Interrompu',finished_at=? WHERE kind='Gmail' AND state='En cours' AND started_at<?",started,
        new Date(Date.now()-120000).toISOString()),
      q(env,'INSERT INTO agent_runs(id,kind,state,started_at) VALUES (?,?,?,?)',id,'Gmail','En cours',started),
    ]);
    let state='Terminé', detail='Brouillons préparés. Gmail déconnecté.',connected=false;
    try {
      if(!settings.automation_paused)await prepare(env,settings);
      const connection=await gmailConnection(env);
      const token=await access(env,connection);
      if(token) {
        connected=true;
        const uncertain=await row(env,"SELECT * FROM outreach_queue WHERE status IN ('sending','uncertain') ORDER BY updated_at LIMIT 1");
        if(uncertain) await reconcile(env,token,uncertain);
        const threads=await rows(env,`SELECT * FROM email_threads ORDER BY coalesce(checked_at,''),updated_at DESC LIMIT 3`);
        for(const thread of threads) await readThread(env,token,thread,connection.credentials.modify===true);
        if(!settings.automation_paused)await prepareFollowups(env,settings);
        await run(env,'UPDATE settings SET gmail_checked_at=? WHERE id=1',now());
        detail='Conversations Maison Muezza consultées.';
        const allowed=!manual&&!uncertain&&!settings.automation_paused&&!settings.simulation&&settings.gmail_test_at&&!settings.send_fault;
        const scheduled=allowed?await row(env,`SELECT * FROM outreach_queue WHERE dispatch_mode='scheduled' AND status='approved'
          AND held=0 AND scheduled_at<=? ORDER BY scheduled_at,id LIMIT 1`,now()):null;
        if(scheduled){
          const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',scheduled.supplier_id);
          const parent=scheduled.parent_id?await row(env,'SELECT * FROM outreach_queue WHERE id=?',scheduled.parent_id):null;
          if(supplier&&await dispatch(env,token,scheduled,settings,supplier,parent,{mode:'scheduled'},connection.credentials.modify===true))detail+=' Un message programmé a été envoyé.';
        }else if(allowed&&!settings.sending_paused&&settings.mode!=='manual') {
          const candidates=await dueMessages(env,settings,now());
          const report=await row(env,"SELECT * FROM outreach_queue WHERE kind='report' AND status='draft' ORDER BY created_at LIMIT 1");
          if(report&&settings.report_mail&&await dispatch(env,token,report,settings)) {
            detail+=' Rapport interne envoyé.';
            candidates.length=0;
          }
          for(const item of candidates) {
            const supplier=await row(env,'SELECT * FROM suppliers WHERE id=?',item.supplier_id);
            if(!sendingWindow(supplier.country,JSON.parse(supplier.details).timezone)) continue;
            const parent=item.parent_id?await row(env,'SELECT * FROM outreach_queue WHERE id=?',item.parent_id):null;
            if(item.kind.startsWith('follow')&&!await followupTiming(env,item,parent,settings))continue;
            if(await dispatch(env,token,item,settings,supplier,parent,undefined,connection.credentials.modify===true))detail+=' Un message envoyé.';
            break;
          }
        }
      }
    } catch(error) {
      state='Erreur';detail=text(error.message,200);
      if(!(error instanceof AppError&&error.status===429)) await stopSending(env,'Gmail requiert une vérification');
    }
    await run(env,'UPDATE agent_runs SET state=?,detail=?,finished_at=? WHERE id=?',state,detail,now(),id);
    return {state,detail,connected};
  });
}
