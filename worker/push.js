import {buildPushPayload} from '@block65/webcrypto-web-push';
import {AppError,lease,reserve,row,rows,run} from './db.js';
import {email,now} from './domain.js';
import {b64,open,seal,sha64,unb64} from './security.js';

async function identity(env){
  const read=()=>row(env,'SELECT * FROM push_identity WHERE id=1');
  const current=await read();
  if(current)return current;
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  await run(env,'INSERT OR IGNORE INTO push_identity VALUES(1,?,?)',
    b64(await crypto.subtle.exportKey('raw',pair.publicKey)),await seal(env,await crypto.subtle.exportKey('jwk',pair.privateKey)));
  return read();
}

function valid(sub){
  try{
    const u=new URL(sub.endpoint);
    return sub.endpoint.length<2048&&u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&
      ['web.push.apple.com','fcm.googleapis.com','updates.push.services.mozilla.com'].includes(u.hostname)&&
      u.pathname.length>1&&sub.keys.p256dh.length===87&&sub.keys.auth.length===22&&
      unb64(sub.keys.p256dh).length===65&&unb64(sub.keys.auth).length===16;
  }catch{return false;}
}

async function send(env,subscription,payload){
  const key=await identity(env);
  const {d:privateKey}=await open(env,key.encrypted_key);
  const account=email(env.GMAIL_ACCOUNT);
  const subject=account?'mailto:'+account:env.APP_ORIGIN;
  if(!account&&!subject?.startsWith('https://'))throw new AppError(409,'Le Web Push exige une origine HTTPS ou une adresse de contact Gmail configurée.');
  const request=await buildPushPayload({data:payload,options:{ttl:43200,urgency:'high'}},subscription,
    {subject,privateKey,publicKey:key.public_key});
  const result=await fetch(subscription.endpoint,{...request,redirect:'manual',signal:AbortSignal.timeout(6000)});
  return result.status;
}

export async function device(env,action,sub){
  if(action==='key')return {key:(await identity(env)).public_key};
  if(!valid(sub))throw new AppError(400,'Abonnement push non reconnu.');
  const id=await sha64(sub.endpoint);
  if(action==='remove'){
    await run(env,'DELETE FROM push_devices WHERE id=?',id);
    return {active:false};
  }
  if(action==='status')return {active:Boolean(await row(env,'SELECT 1 FROM push_devices WHERE id=?',id))};
  if(action!=='subscribe')throw new AppError(400,'Action inconnue');
  if(!await reserve(env,'push-test',30))throw new AppError(429,'Limite de tests atteinte.');
  const {cursor}=await row(env,'SELECT coalesce(max(id),0) cursor FROM notifications');
  let status;
  try{
    status=await send(env,sub,{body:'Message de test Maison Muezza.',route:'/',tag:'test'});
  }catch(error){
    if(error instanceof AppError)throw error;
    throw new AppError(502,'Impossible de préparer ou de transmettre le test Web Push. Vérifiez la configuration serveur et la connexion au service push.');
  }
  if([404,410].includes(status)){
    await run(env,'DELETE FROM push_devices WHERE id=?',id);
    return {active:false,expired:true};
  }
  if(status<200||status>=300)throw new AppError(502,`Le service Web Push a refusé le test (HTTP ${status}).`);
  await run(env,`INSERT INTO push_devices VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    encrypted_subscription=excluded.encrypted_subscription,registered_at=excluded.registered_at`,id,await seal(env,sub),cursor,now());
  return {active:true};
}

// No subject, address, supplier name or message content on the lock screen.
function alert(event){
  const route=event.route;
  if(route==='/messagerie?vue=inbox')return 'Nouvelle réponse fournisseur';
  if(route==='/messagerie?vue=followups')return 'Fournisseur à relancer';
  if(route==='/messagerie?vue=sent')return 'E-mail fournisseur envoyé';
  if(route==='/messagerie?vue=incidents'&&event.title==='Envoi programmé à vérifier')return event.title;
  if(event.title.startsWith('À valider'))return 'Un brouillon attend votre validation';
  if(event.title.startsWith('E-mail introuvable'))return 'Adresse introuvable · fiche à compléter';
  if(route.includes('section=gmail'))return 'Vérifiez la connexion Gmail';
  if(route==='/sourcing'&&event.title.startsWith('Recherche ·')&&/Résultats [1-9]/.test(event.title))return 'Nouvelles pistes fournisseurs';
}

export async function deliver(env){
  const devices=await rows(env,'SELECT * FROM push_devices WHERE cursor<(SELECT max(id) FROM notifications) ORDER BY cursor LIMIT 5');
  if(!devices.length)return;
  await lease(env,'push',180,async()=>{
    for(const d of devices){
      const current=await row(env,'SELECT cursor FROM push_devices WHERE id=?',d.id);
      if(!current||current.cursor!==d.cursor)continue;
      const events=await rows(env,'SELECT * FROM notifications WHERE id>? ORDER BY id LIMIT 50',d.cursor);
      let cursor=d.cursor,sent=0;
      try{
        for(const e of events){
          const body=alert(e);
          if(body){
            if(sent++>=4)break;
            const status=await send(env,await open(env,d.encrypted_subscription),{body,route:e.route,tag:'mz-'+e.id});
            if([404,410].includes(status)){
              await run(env,'DELETE FROM push_devices WHERE id=?',d.id);
              break;
            }
            if(status<200||status>=300)break;
          }
          cursor=e.id;
        }
      }catch{console.warn('Notification à réessayer');}
      if(cursor>d.cursor)await run(env,'UPDATE push_devices SET cursor=? WHERE id=? AND cursor=?',cursor,d.id,d.cursor);
    }
  });
}
