import {AppError,q,row,rows,run} from './db.js';

export const notificationKinds={
  reply:['Réponses fournisseurs','Nouvelle réponse fournisseur'],
  catalogue:['Catalogues','Catalogue fournisseur reçu'],
  quote:['Devis','Devis fournisseur reçu'],
  supplier:['Fournisseurs intéressants','Fournisseur à examiner'],
  risk:['Risques fournisseurs','Risque fournisseur à vérifier'],
  followup:['Relances','Fournisseur à relancer'],
  draft:['Brouillons à traiter','Un brouillon attend votre validation'],
  contact:['Adresses introuvables','Adresse fournisseur à vérifier'],
  sent:['Envois confirmés','E-mail fournisseur envoyé'],
  send_error:['Incidents d’envoi','Envoi Gmail à vérifier'],
  gmail_error:['Synchronisation Gmail','Connexion ou synchronisation Gmail à vérifier'],
  scheduled_error:['Envois programmés en échec','Envoi programmé à vérifier'],
  automation:['Incidents de sourcing','Incident de sourcing à consulter'],
  activity:['Autre activité','Nouvelle activité Maison Muezza'],
};
const quietDefaults=new Set(['activity','sent']);

export async function notificationPreferences(env,role){
  const existing=new Map((await rows(env,'SELECT kind,enabled FROM notification_preferences WHERE role=?',role)).map(p=>[p.kind,Boolean(p.enabled)]));
  return Object.entries(notificationKinds).map(([kind,[label]])=>({kind,label,enabled:existing.get(kind)??!quietDefaults.has(kind)}));
}

export async function notificationCenter(env,actor,params){
  const preferences=await notificationPreferences(env,actor.role);
  const enabled=JSON.stringify(preferences.filter(p=>p.enabled).map(p=>p.kind));
  const view=params.get('view');
  const summary=await row(env,`SELECT count(*) AS unread,max(id) AS latest FROM notifications n
    WHERE n.kind IN (SELECT value FROM json_each(?)) AND NOT EXISTS
    (SELECT 1 FROM notification_reads r WHERE r.notification_id=n.id AND r.role=?)`,enabled,actor.role);
  if(view==='summary')return summary;
  const cursor=params.get('before');
  const before=cursor===null?null:Number(cursor);
  if(before!==null&&(!Number.isSafeInteger(before)||before<=0))throw new AppError(400,'Page de notifications invalide.');
  const items=await rows(env,`SELECT n.*,r.notification_id IS NOT NULL AS seen FROM notifications n
    LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.role=?
    WHERE (? IS NULL OR n.id<?) AND (?=0 OR (r.notification_id IS NULL AND n.kind IN (SELECT value FROM json_each(?))))
    ORDER BY n.id DESC LIMIT 51`,actor.role,before,before,Number(view==='unread'),enabled);
  return {events:items.slice(0,50),more:items.length>50,preferences,...summary};
}

export async function updateNotifications(env,actor,b){
  if(b.action==='preferences'){
    const values=Object.entries(b.enabled??{});
    if(!b.enabled||typeof b.enabled!=='object'||Array.isArray(b.enabled)||!values.length||values.length>Object.keys(notificationKinds).length||
      values.some(([key,value])=>!Object.hasOwn(notificationKinds,key)||typeof value!=='boolean'))throw new AppError(400,'Préférences de notification invalides.');
    await env.DB.batch(values.map(([key,value])=>q(env,`INSERT INTO notification_preferences(role,kind,enabled) VALUES (?,?,?)
      ON CONFLICT(role,kind) DO UPDATE SET enabled=excluded.enabled`,actor.role,key,Number(value))));
    return {ok:true};
  }
  if(!['read','read-through'].includes(b.action)||!Number.isSafeInteger(b.id)||b.id<=0)throw new AppError(400,'Notification invalide.');
  if(b.action==='read'){
    await run(env,'INSERT OR IGNORE INTO notification_reads SELECT ?,id FROM notifications WHERE id=?',actor.role,b.id);
  }else{
    const enabled=JSON.stringify((await notificationPreferences(env,actor.role)).filter(p=>p.enabled).map(p=>p.kind));
    await run(env,`INSERT OR IGNORE INTO notification_reads SELECT ?,id FROM notifications
      WHERE id<=? AND kind IN (SELECT value FROM json_each(?))`,actor.role,b.id,enabled);
  }
  return {ok:true};
}
