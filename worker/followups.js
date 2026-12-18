import {AppError,audit,row,rows,run} from './db.js';
import {text} from './domain.js';
import {draftVersion} from './mail-compose.js';
import {unixDayParis} from './operations.js';

export const followupKinds="('follow7','follow21')";
const dayMs=86400000;
const calendarDay=date=>new Date(unixDayParis(new Date(date))+'T00:00:00Z');
const weekend=date=>date.getUTCDay()===0||date.getUTCDay()===6;

export function businessDaysSince(from,to=new Date()){
  if(!from)return 0;
  let day=calendarDay(from);
  const remaining=Math.max(0,Math.round((calendarDay(to)-day)/dayMs));
  const weeks=Math.floor(remaining/7);
  let result=weeks*5;
  for(let i=0;i<remaining%7;i++){
    day=new Date(+day+dayMs);
    if(!weekend(day))result++;
  }
  return result;
}

function businessCutoff(days,today=new Date()){
  let day=calendarDay(today);
  while(weekend(day))day=new Date(+day-dayMs);
  while(days>0){
    day=new Date(+day-dayMs);
    if(!weekend(day))days--;
  }
  // A contact sent over the following weekend starts counting on Monday, just like Friday's contact.
  if(day.getUTCDay()===5)day=new Date(+day+2*dayMs);
  const tomorrow=new Date(+day+dayMs);
  const localDay=tomorrow.toISOString().slice(0,10);
  return [2,1].map(hour=>new Date(+tomorrow-hour*3600000)).find(at=>unixDayParis(at)===localDay).toISOString();
}

export const followupAllowed=`s.published=1 AND s.country<>'' AND s.email<>'' AND s.email=o.recipient
  AND EXISTS (SELECT 1 FROM supplier_assessments rating WHERE rating.id=s.id AND rating.risk<60)
  AND s.status NOT IN ('Exclu','Ne plus contacter','Non intéressé','À vérifier')
  AND coalesce(json_extract(s.details,'$.outreachBasis'),'')<>''
  AND NOT EXISTS (SELECT 1 FROM json_each(s.reasons) WHERE value='Restrictions de revente à vérifier')
  AND NOT EXISTS (SELECT 1 FROM compliance_checks c WHERE c.owner_type='supplier' AND c.owner_id=s.id AND c.state='risk')
  AND NOT EXISTS (SELECT 1 FROM suppression_list x WHERE (x.kind='supplier' AND x.value=s.id)
    OR (x.kind='email' AND x.value=s.email) OR (x.kind='domain' AND x.value IN (s.domain,substr(s.email,instr(s.email,'@')+1))))`;

export function followupCandidates(env,settings){
  return rows(env,`SELECT o.*,first.sent_at first_sent_at,second.id second_id
    FROM outreach_queue o JOIN email_threads t ON t.gmail_id=o.gmail_thread AND t.supplier_id=o.supplier_id
    JOIN suppliers s ON s.id=o.supplier_id
    LEFT JOIN outreach_queue first ON first.supplier_id=s.id AND first.kind='follow7'
    LEFT JOIN outreach_queue second ON second.supplier_id=s.id AND second.kind='follow21'
    WHERE o.kind='initial' AND o.status='sent' AND t.replied_at IS NULL AND ${followupAllowed}
    AND ((first.id IS NULL AND second.status IS NOT 'sent' AND o.sent_at<?)
      OR (first.status='sent' AND first.sent_at<? AND (second.id IS NULL OR
        (second.status='cancelled' AND second.error='Deuxième relance à recréer après le premier envoi'))))
    ORDER BY coalesce(first.sent_at,o.sent_at),o.id LIMIT 2`,
  businessCutoff(settings.followup_first_days),businessCutoff(settings.followup_second_days));
}

export async function followupTiming(env,item,parent,settings){
  if(item.kind==='follow7')return businessDaysSince(parent?.sent_at)>=settings.followup_first_days;
  const first=await row(env,"SELECT sent_at FROM outreach_queue WHERE parent_id=? AND kind='follow7' AND status='sent'",item.parent_id);
  return businessDaysSince(first?.sent_at)>=settings.followup_second_days;
}

export async function manageFollowup(env,b,actor){
  const item=await row(env,`SELECT * FROM outreach_queue WHERE id=? AND kind IN ${followupKinds}`,text(b.id,120));
  if(!item)throw new AppError(404,'Relance introuvable');
  if(!['postpone','abandon'].includes(b.action))throw new AppError(400,'Action de relance inconnue');
  if(item.updated_at!==b.version||!['draft','approved'].includes(item.status))throw new AppError(409,'La relance a changé. Actualisez la messagerie.');
  let date=item.scheduled_at;
  const abandon=b.action==='abandon';
  if(!abandon){
    const value=typeof b.scheduled_at==='string'?new Date(b.scheduled_at):null;
    if(!value||!Number.isFinite(+value)||value.toISOString()!==b.scheduled_at||+value<=Math.max(Date.now(),Date.parse(date)))
      throw new AppError(400,'Choisissez une échéance ultérieure.');
    date=value.toISOString();
  }
  const result=await run(env,`UPDATE outreach_queue SET scheduled_at=?,updated_at=?,status=?,error=?
    WHERE id=? AND updated_at=? AND status IN ('draft','approved')`,date,draftVersion(item),abandon?'cancelled':item.status,
    abandon?'Suivi abandonné':null,item.id,item.updated_at);
  if(!result.meta.changes)throw new AppError(409,'La relance a changé');
  await audit(env,actor.role,'followup.'+b.action,item.id);
  return {ok:true};
}
