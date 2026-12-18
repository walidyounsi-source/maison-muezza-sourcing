import {buildPushPayload} from '@block65/webcrypto-web-push';
import {AppError,lease,reserve,row,rows,run} from './db.js';
import {email,now} from './domain.js';
import {b64,open,seal,sha64,unb64} from './security.js';
import {notificationKinds,notificationPreferences} from './notifications.js';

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

export async function device(env,action,sub,role){
  if(action==='key')return {key:(await identity(env)).public_key};
  if(!valid(sub))throw new AppError(400,'Abonnement push non reconnu.');
  const id=await sha64(sub.endpoint);
  if(action==='remove'){
    await run(env,'DELETE FROM push_devices WHERE id=? AND (role=? OR role IS NULL)',id,role);
    return {active:false};
  }
  if(action==='status'){
    // Associate pre-P3 subscriptions when the browser presents their endpoint.
    await run(env,'UPDATE push_devices SET role=? WHERE id=? AND role IS NULL',role,id);
    const stored=await row(env,'SELECT role,last_status,last_at,retry_at FROM push_devices WHERE id=?',id);
    return stored?.role===role?{active:true,lastStatus:stored.last_status,lastAt:stored.last_at,retryAt:stored.retry_at}:
      {active:false,otherRole:Boolean(stored)};
  }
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
  await run(env,`INSERT INTO push_devices(id,encrypted_subscription,cursor,registered_at,role,last_status,last_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    cursor=CASE WHEN push_devices.role=excluded.role THEN push_devices.cursor ELSE excluded.cursor END,
    encrypted_subscription=excluded.encrypted_subscription,registered_at=excluded.registered_at,role=excluded.role,
    last_status=excluded.last_status,last_at=excluded.last_at,retry_at=NULL,failures=0`,id,await seal(env,sub),cursor,now(),role,String(status),now());
  return {active:true};
}

export async function deliver(env){
  const pending=`FROM push_devices WHERE role IS NOT NULL AND coalesce(retry_at,'')<=?
    AND cursor<(SELECT max(id) FROM notifications)`;
  if(!await row(env,'SELECT 1 '+pending+' LIMIT 1',now()))return;
  await lease(env,'push',180,async()=>{
    const devices=await rows(env,'SELECT * '+pending+' ORDER BY cursor LIMIT 5',now());
    const enabled=new Map();
    for(const d of devices){
      if(!enabled.has(d.role))enabled.set(d.role,new Set((await notificationPreferences(env,d.role)).filter(p=>p.enabled).map(p=>p.kind)));
      const events=await rows(env,'SELECT * FROM notifications WHERE id>? ORDER BY id LIMIT 50',d.cursor);
      let cursor=d.cursor,sent=0,status=null,failed=false;
      try{
        for(const e of events){
          // Keep the lock screen free of addresses, subjects and supplier names.
          const body=enabled.get(d.role).has(e.kind)?notificationKinds[e.kind]?.[1]:null;
          if(body){
            if(sent++>=4)break;
            if(!await row(env,'SELECT 1 FROM push_devices WHERE id=? AND role=?',d.id,d.role))break;
            status=await send(env,await open(env,d.encrypted_subscription),{body,route:e.route,tag:'mz-'+e.id});
            if([404,410].includes(status)){
              await run(env,'DELETE FROM push_devices WHERE id=? AND role=?',d.id,d.role);
              break;
            }
            if(status<200||status>=300){failed=true;break;}
          }
          cursor=e.id;
        }
      }catch{status='network';failed=true;}
      if(status!==null){
        const failures=failed?d.failures+1:0;
        const retry=failed?new Date(Date.now()+Math.min(360,5*2**Math.min(d.failures,7))*60000).toISOString():null;
        await run(env,`UPDATE push_devices SET cursor=?,last_status=?,last_at=?,failures=?,retry_at=?
          WHERE id=? AND role=? AND cursor=?`,cursor,String(status),now(),failures,retry,d.id,d.role,d.cursor);
      }else if(cursor>d.cursor)await run(env,'UPDATE push_devices SET cursor=? WHERE id=? AND role=? AND cursor=?',cursor,d.id,d.role,d.cursor);
    }
  });
}
