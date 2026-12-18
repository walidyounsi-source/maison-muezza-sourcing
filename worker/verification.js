import {AppError,audit,row,rows,run} from './db.js';
import {now,text,url} from './domain.js';

export const verificationCriteria={
  registry:'Immatriculation officielle',
  legal:'Mentions légales et ancienneté',
  vat:'TVA intracommunautaire',
  contact:'Correspondance du domaine et de l’adresse',
  trustpilot:'Trustpilot',
  google:'Google Reviews',
  b2b:'Réputation professionnelle B2B',
  delivery:'Livraison, litiges et remboursements',
  authenticity:'Authenticité et provenance',
  fraud:'Signalement de fraude ou d’illégalité',
};
const states=['unknown','unavailable','verified','concern','critical'];

export async function verificationSubject(env,id,criterion,version=null){
  const binding={registry:'registry_subject',contact:'contact_subject',vat:'vat_subject'}[criterion]??'subject';
  return (await row(env,`SELECT x.${binding} AS subject FROM supplier_verification_subjects x JOIN suppliers s ON s.id=x.id
    WHERE x.id=? AND (? IS NULL OR s.updated_at=?)`,id,version,version))?.subject;
}

export function evidenceFor(env,id){
  return rows(env,`SELECT criterion,provider,state,source_url,note,observed_on,checked_at,occurrences,current
    FROM supplier_verification_evidence WHERE supplier_id=? ORDER BY criterion,checked_at DESC,provider`,id);
}

export async function writeVerification(env,id,criterion,evidence,subject,mayResolveCritical=false){
  return run(env,`INSERT INTO supplier_verifications(supplier_id,criterion,provider,state,source_url,note,observed_on,checked_at,occurrences,subject)
    VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(supplier_id,criterion,provider) DO UPDATE SET
    state=excluded.state,source_url=excluded.source_url,note=excluded.note,observed_on=excluded.observed_on,
    checked_at=excluded.checked_at,occurrences=excluded.occurrences,subject=excluded.subject
    WHERE supplier_verifications.state<>'critical' OR ?=1`,
  id,criterion,evidence.provider,evidence.state,evidence.source_url,evidence.note,evidence.observed_on,now(),evidence.occurrences??1,subject,Number(mayResolveCritical));
}

export async function saveManualVerification(env,supplier,b,actor){
  const criterion=text(b.criterion,30),state=text(b.state,30);
  if(!Object.hasOwn(verificationCriteria,criterion)||!states.includes(state))throw new AppError(400,'Critère ou résultat invalide.');
  if(state==='critical'){
    if(actor.role!=='admin')throw new AppError(403,'Une décision critique exige le rôle Admin.');
    if(!['fraud','authenticity'].includes(criterion))throw new AppError(400,'Documentez une fraude, une illégalité ou une contrefaçon dans le contrôle correspondant.');
  }
  const source=url(b.source_url), note=text(b.note,700), observed=text(b.observed_on,12);
  const critical=await row(env,`SELECT 1 FROM supplier_verifications WHERE supplier_id=? AND criterion=? AND provider='manual' AND state='critical'`,supplier.id,criterion);
  if(critical&&actor.role!=='admin')throw new AppError(403,'Une décision critique exige le rôle Admin.');
  const dated=new Date(observed+'T00:00:00Z');
  const currentDay=now().slice(0,10);
  if(((critical||['verified','concern','critical'].includes(state))&&(!source||!note||!observed))||(b.source_url&&!source)||
    (observed&&(!Number.isFinite(+dated)||dated.toISOString().slice(0,10)!==observed||observed>currentDay)))
    throw new AppError(400,'Renseignez le lien HTTPS, le constat et la date réelle de l’observation.');
  if(state==='verified'&&((criterion==='registry'&&(!supplier.country||!supplier.registry))||
    (criterion==='vat'&&!supplier.details.vat)||(criterion==='contact'&&(!supplier.published||!supplier.email))))
    throw new AppError(409,'Complétez la fiche avant de valider ce contrôle.');
  const occurrences=Number(b.occurrences||1);
  if(!Number.isInteger(occurrences)||occurrences<1||occurrences>100)throw new AppError(400,'Nombre de signalements invalide.');
  const subject=await verificationSubject(env,supplier.id,criterion,supplier.updated_at);
  if(!subject)throw new AppError(409,'La fiche a changé. Actualisez-la avant d’enregistrer le contrôle.');
  const result=await writeVerification(env,supplier.id,criterion,{provider:'manual',state,source_url:source,note,observed_on:observed||currentDay,occurrences},subject,actor.role==='admin');
  if(!result.meta.changes)throw new AppError(403,'Une décision critique exige le rôle Admin.');
  await audit(env,actor.role,'supplier.verify.'+criterion+'.'+state,supplier.id);
  return {ok:true};
}
