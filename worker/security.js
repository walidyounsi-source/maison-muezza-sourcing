import {AppError,audit,q,reserve,row} from './db.js';
import {text} from './domain.js';

const encoder=new TextEncoder(), decoder=new TextDecoder();
export function b64(bytes) {
  let raw='';
  for(const byte of new Uint8Array(bytes)) raw+=String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export function unb64(value) {
  return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
}
export const encode = value=>b64(encoder.encode(value));
export const decode = value=>decoder.decode(unb64(value));
const sha = value=>crypto.subtle.digest('SHA-256',encoder.encode(value));
export const sha64=async value=>b64(await sha(value));

function secret(env,name) {
  if(typeof env[name]!=='string'||env[name].length<40) throw new AppError(503,'Secret serveur '+name+' manquant');
  return env[name];
}
export const cookie = (request,name) => request.headers.get('Cookie')?.split(';').map(s=>s.trim())
  .find(s=>s.startsWith(name+'='))?.slice(name.length+1)??'';

async function signing(env) {
  return crypto.subtle.importKey('raw',await sha(secret(env,'SESSION_SECRET')),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
const cookieName=(request)=>new URL(request.url).protocol==='https:'?'__Host-muezza':'muezza-local';
export const sessionCookie = (request,value,age) =>
  `${cookieName(request)}=${value}; Path=/; HttpOnly; SameSite=Lax`+(age===undefined?'':`; Max-Age=${age}`)+
  (new URL(request.url).protocol==='https:'?'; Secure':'');

export async function session(env,request) {
  try {
    const [claims,signature]=cookie(request,cookieName(request)).split('.');
    if(!claims||!signature) return null;
    if(!await crypto.subtle.verify('HMAC',await signing(env),unb64(signature),encoder.encode(claims))) return null;
    const value=JSON.parse(decode(claims));
    if(value.exp<=Date.now()||!['admin','manager'].includes(value.role)) return null;
    const id=await sha64(value.nonce);
    const record=await row(env,'SELECT actor,owner_role,passkey_id FROM sessions WHERE id=? AND expires_at>?',id,new Date().toISOString());
    if(!record||(record.owner_role&&record.owner_role!==value.role))return null;
    if(!record.owner_role)await row(env,'UPDATE sessions SET owner_role=? WHERE id=? AND owner_role IS NULL RETURNING id',value.role,id);
    // Only the signed original admin session can switch back without a new key.
    if(record.actor==='manager' && value.role==='admin') return {...value,role:'manager',ownerRole:value.role,passkeyId:record.passkey_id,canReturn:true};
    return record.actor===value.role?{...value,ownerRole:value.role,passkeyId:record.passkey_id}:null;
  } catch {return null;}
}

export async function limitAccess(env,request,scope,limit){
  const address=request.headers.get('CF-Connecting-IP')||'local';
  const unit=scope+':'+await sha64(address+'|'+secret(env,'SESSION_SECRET'));
  const hour=new Date().toISOString().slice(0,13);
  if(!await reserve(env,unit,limit,hour))throw new AppError(429,'Limite de connexion atteinte. Réessayez à la prochaine heure.');
}

export async function checkAccessKey(env,request,role,key) {
  if(!['admin','manager'].includes(role)) throw new AppError(401,'Accès refusé');
  const pin=secret(env,role==='admin'?'ADMIN_KEY':'MANAGER_KEY');
  await limitAccess(env,request,'login',12);
  const denied=await sha(text(key,256)), expected=await sha(pin);
  if(!crypto.subtle.timingSafeEqual && !constantEqual(new Uint8Array(denied),new Uint8Array(expected))) throw new AppError(401,'Accès refusé');
  if(crypto.subtle.timingSafeEqual&&!crypto.subtle.timingSafeEqual(denied,expected)) throw new AppError(401,'Accès refusé');
}

export async function issueSession(env,request,role,remember=false,passkey=null){
  const age=remember?30*86400:8*3600;
  const exp=Date.now()+age*1000, nonce=crypto.randomUUID(), created=new Date().toISOString();
  const claims=encode(JSON.stringify({role,exp,nonce}));
  const signature=b64(await crypto.subtle.sign('HMAC',await signing(env),encoder.encode(claims)));
  const [,inserted]=await env.DB.batch([
    q(env,'DELETE FROM sessions WHERE expires_at<=?',created),
    q(env,`INSERT INTO sessions(id,actor,expires_at,owner_role,passkey_id,created_at,persistent)
      SELECT ?,?,?,?,?,?,? WHERE ? IS NULL OR EXISTS (SELECT 1 FROM passkeys WHERE id=? AND role=?)`,
    await sha64(nonce),role,new Date(exp).toISOString(),role,passkey,created,Number(remember),passkey,passkey,role),
  ]);
  if(!inserted.meta.changes)throw new AppError(401,'Accès révoqué.');
  await audit(env,role,passkey?'session.passkey':'session.login','');
  return sessionCookie(request,claims+'.'+signature,remember?age:undefined);
}

export async function signIn(env,request,input) {
  await checkAccessKey(env,request,input.role,input.key);
  return issueSession(env,request,input.role,input.remember===true);
}

function constantEqual(left,right) {
  let diff=0;
  for(let i=0;i<left.length;i++) diff|=left[i]^right[i];
  return diff===0;
}

async function cipher(env) {
  return crypto.subtle.importKey('raw',await sha(secret(env,'TOKEN_SECRET')),'AES-GCM',false,['encrypt','decrypt']);
}
export async function seal(env,data) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},await cipher(env),encoder.encode(JSON.stringify(data)));
  return b64(iv)+'.'+b64(encrypted);
}
export async function open(env,ciphertext) {
  const [iv,encrypted]=ciphertext.split('.');
  const result=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv)},await cipher(env),unb64(encrypted));
  return JSON.parse(decoder.decode(result));
}

export function sameOrigin(env,request) {
  const actual=request.headers.get('origin');
  const requestOrigin=new URL(request.url).origin;
  if(!actual||actual!==(env.APP_ORIGIN||requestOrigin)) throw new AppError(403,'Origine de la requête refusée');
}
