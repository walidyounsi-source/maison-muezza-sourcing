import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from '@simplewebauthn/server';
import {AppError,audit,q,row,rows,run} from './db.js';
import {now,text,uuid} from './domain.js';
import {b64,checkAccessKey,issueSession,limitAccess,sha64,unb64} from './security.js';

export function relyingParty(env){
  let origin;
  try {origin=new URL(env.APP_ORIGIN);}catch {return null;}
  if(origin.origin!==env.APP_ORIGIN)return null;
  if(origin.protocol!=='https:'&&!(origin.protocol==='http:'&&['localhost','127.0.0.1'].includes(origin.hostname)))return null;
  return {origin:origin.origin,rpID:origin.hostname};
}

const userID=role=>new TextEncoder().encode('maison-muezza:'+role);
const expiry=()=>new Date(Date.now()+300000).toISOString();
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,2048}$/.test(id);
const roleForManagement=actor=>{
  if(actor.ownerRole!==actor.role)throw new AppError(403,'Revenez dans votre espace d’origine pour gérer vos accès.');
  return actor.role;
};

export async function listAccess(env,actor){
  const role=roleForManagement(actor), current=await sha64(actor.nonce);
  return {
    passkeys:await rows(env,'SELECT id,name,created_at,last_used_at FROM passkeys WHERE role=? ORDER BY created_at DESC',role),
    sessions:await rows(env,`SELECT s.id,s.id=? AS current,s.created_at,s.expires_at,s.persistent,
      p.name AS passkey FROM sessions s LEFT JOIN passkeys p ON p.id=s.passkey_id
      WHERE s.owner_role=? AND s.expires_at>? ORDER BY current DESC,s.expires_at DESC LIMIT 50`,current,role,now()),
  };
}

export async function revokeAccess(env,request,actor,input){
  const role=roleForManagement(actor),current=await sha64(actor.nonce);
  if(input.action==='session'&&validId(input.id)){
    await run(env,'DELETE FROM sessions WHERE id=? AND owner_role=?',input.id,role);
    await audit(env,role,'session.revoke','');
    return {signedOut:input.id===current};
  }
  if(!['all','passkey'].includes(input.action)||input.action==='passkey'&&!validId(input.id))
    throw new AppError(400,'Accès à révoquer invalide.');
  await checkAccessKey(env,request,role,input.key);
  if(input.action==='all'){
    // Legacy sessions carry the original role only in their signed cookie.
    await run(env,'DELETE FROM sessions WHERE owner_role=? OR owner_role IS NULL',role);
    await audit(env,role,'session.revoke-all','');
    return {signedOut:true};
  }
  const result=await run(env,'DELETE FROM passkeys WHERE id=? AND role=?',input.id,role);
  if(!result.meta.changes)throw new AppError(404,'Passkey introuvable.');
  await audit(env,role,'passkey.remove','');
  return {signedOut:actor.passkeyId===input.id};
}

export async function passkeyAction(env,request,path,actor,input){
  const rp=relyingParty(env);
  if(!rp)throw new AppError(409,'Configurez l’origine HTTPS de Maison Muezza pour utiliser les passkeys.');
  await limitAccess(env,request,'passkey',40);
  if(path==='/passkeys/login/options'){
    const options=await generateAuthenticationOptions({rpID:rp.rpID,userVerification:'required',timeout:300000});
    const id=uuid();
    await env.DB.batch([
      q(env,'DELETE FROM passkey_challenges WHERE expires_at<=?',now()),
      q(env,"INSERT INTO passkey_challenges(id,purpose,challenge,expires_at) VALUES (?,'login',?,?)",id,options.challenge,expiry()),
    ]);
    return {id,options};
  }
  if(path==='/passkeys/login/verify'){
    if(!validId(input.id)||!validId(input.response?.id))throw new AppError(400,'Réponse de passkey invalide.');
    const saved=await row(env,"DELETE FROM passkey_challenges WHERE id=? AND purpose='login' AND expires_at>? RETURNING challenge",input.id,now());
    if(!saved)throw new AppError(401,'Demande de connexion expirée. Recommencez.');
    const key=await row(env,'SELECT * FROM passkeys WHERE id=?',input.response.id);
    if(!key)throw new AppError(401,'Passkey non reconnue.');
    const userHandle=input.response.response?.userHandle;
    if(userHandle&&userHandle!==b64(userID(key.role)))throw new AppError(401,'Passkey non reconnue.');
    let result;
    try{
      result=await verifyAuthenticationResponse({
        response:input.response,
        expectedChallenge:saved.challenge,
        expectedOrigin:rp.origin,
        expectedRPID:rp.rpID,
        credential:{id:key.id,publicKey:unb64(key.public_key),counter:key.sign_count,transports:JSON.parse(key.transports)},
        requireUserVerification:true,
      });
    }catch{throw new AppError(401,'Impossible de vérifier cette passkey.');}
    if(!result.verified)throw new AppError(401,'Impossible de vérifier cette passkey.');
    const updated=await run(env,'UPDATE passkeys SET sign_count=?,last_used_at=? WHERE id=? AND sign_count=?',
      result.authenticationInfo.newCounter,now(),key.id,key.sign_count);
    if(!updated.meta.changes)throw new AppError(409,'La passkey a changé. Recommencez.');
    return {cookie:await issueSession(env,request,key.role,input.remember===true,key.id)};
  }
  if(!actor)throw new AppError(401,'Connexion requise');
  const role=roleForManagement(actor),sessionID=await sha64(actor.nonce);
  if(path==='/passkeys/register/options'){
    const name=text(input.name,60);
    if(!name)throw new AppError(400,'Donnez un nom à cette passkey.');
    await checkAccessKey(env,request,role,input.key);
    const credentials=await rows(env,'SELECT id,transports FROM passkeys WHERE role=? LIMIT 20',role);
    if(credentials.length>=20)throw new AppError(409,'Retirez une passkey avant d’en ajouter une.');
    const nameForRole=role==='admin'?'Administration Maison Muezza':'Gestion Maison Muezza';
    const options=await generateRegistrationOptions({
      rpName:'Maison Muezza Sourcing',rpID:rp.rpID,userID:userID(role),userName:role,userDisplayName:nameForRole,
      timeout:300000,attestationType:'none',authenticatorSelection:{residentKey:'required',userVerification:'required'},
      excludeCredentials:credentials.map(key=>({id:key.id,transports:JSON.parse(key.transports)})),
    });
    const id=uuid();
    await env.DB.batch([
      q(env,"DELETE FROM passkey_challenges WHERE expires_at<=? OR (session_id=? AND purpose='register')",now(),sessionID),
      q(env,`INSERT INTO passkey_challenges(id,purpose,challenge,session_id,role,name,expires_at)
        VALUES (?,'register',?,?,?,?,?)`,id,options.challenge,sessionID,role,name,expiry()),
    ]);
    return {id,options};
  }
  if(path==='/passkeys/register/verify'){
    if(!validId(input.id)||!validId(input.response?.id))throw new AppError(400,'Réponse de passkey invalide.');
    const saved=await row(env,`DELETE FROM passkey_challenges WHERE id=? AND purpose='register' AND session_id=? AND role=?
      AND expires_at>? RETURNING challenge,name`,input.id,sessionID,role,now());
    if(!saved)throw new AppError(409,'Demande de création expirée. Recommencez.');
    let result;
    try{
      result=await verifyRegistrationResponse({response:input.response,expectedChallenge:saved.challenge,expectedOrigin:rp.origin,
        expectedRPID:rp.rpID,requireUserVerification:true});
    }catch{throw new AppError(400,'Impossible de vérifier la création de cette passkey.');}
    if(!result.verified)throw new AppError(400,'Impossible de vérifier la création de cette passkey.');
    const credential=result.registrationInfo.credential;
    const added=await run(env,`INSERT INTO passkeys(id,role,public_key,sign_count,transports,name,created_at)
      SELECT ?,?,?,?,?,?,? WHERE (SELECT count(*) FROM passkeys WHERE role=?)<20
      AND EXISTS (SELECT 1 FROM sessions WHERE id=? AND actor=? AND expires_at>?) ON CONFLICT(id) DO NOTHING`,
    credential.id,role,b64(credential.publicKey),credential.counter,JSON.stringify(credential.transports??[]),saved.name,now(),role,sessionID,role,now());
    if(!added.meta.changes)throw new AppError(409,'Cette passkey existe déjà ou l’accès a changé.');
    await audit(env,role,'passkey.add','');
    return {ok:true};
  }
  throw new AppError(404,'Route de passkey inconnue.');
}
