import {dateInZone} from './domain.js';
import {row,rows} from './db.js';

export const SOURCE_CRON = '*/15 * * * *';
export const GMAIL_CRON = '1,16,31,46 * * * *';
export const EXTRA_CRON = '5,10,20,25,35,40,50,55 * * * *';
export const TIERS = [[5,10],[10,20],[20,40],[30,60],[50,100]];

export function nextSlot(date,minutes,offset=0) {
  const phase=offset*60000, step=minutes*60000;
  return new Date((Math.floor((date.getTime()-phase)/step)+1)*step+phase).toISOString();
}

export function nextScheduledSlot(date,minutes,base,extra,enabled) {
  const regular=nextSlot(date,minutes,base);
  if(!enabled)return regular;
  const additional=nextSlot(date,minutes,extra);
  return regular<additional?regular:additional;
}

export function due(date,minutes,offset=0) {
  return (Math.floor(date.getTime()/60000)-offset)%minutes===0;
}

export function unixDayParis(date=new Date()) {
  const {year,month,day}=dateInZone(date,'Europe/Paris');
  return [year,month,day].join('-');
}

export function scheduledCapacity(settings,env={}) {
  const sourcingCycles=1440/settings.source_minutes;
  const sourceSlots=sourcingCycles*(env.ENABLE_EXTRA_SOURCE_SLOTS==='1'?2:1);
  const gmailSlots=480/settings.gmail_minutes*(env.ENABLE_EXTRA_GMAIL_SLOTS==='1'?2:1);
  return {
    sourcingCycles,sourceSlots,sourceLimit:settings.source_limit,
    productiveSourceRequests:settings.automation_paused?0:Math.min(settings.source_limit,sourceSlots*2),
    scheduledSourceRequests:settings.automation_paused?0:Math.min(settings.source_limit,sourceSlots*4),
    sendsPerLocalWindow:settings.automation_paused||settings.sending_paused||settings.simulation||settings.mode==='manual'||settings.send_fault||!settings.gmail_test_at?0:
      Math.min(sendLimits(settings).sent,gmailSlots),
  };
}

export function sendLimits(settings) {
  return {
    'first-contact':settings.outreach_new??settings.max_new,
    sent:settings.outreach_mail??settings.max_mail,
  };
}

function parisReset(date) {
  const tomorrow=new Date(Date.parse(unixDayParis(date)+'T00:00:00Z')+86400000);
  const localHour=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',hour:'numeric',hourCycle:'h23'});
  for(const hours of [2,1,0]) {
    const candidate=new Date(tomorrow.getTime()-hours*3600000);
    if(localHour.format(candidate)==='00') return candidate.toISOString();
  }
  return tomorrow.toISOString();
}

export async function quotas(env,settings,date=new Date()) {
  const usage=await rows(env,"SELECT unit,count FROM quota_usage WHERE day=? AND unit IN ('source','gmail-api')",date.toISOString().slice(0,10));
  const mail=await row(env,`SELECT coalesce(sum(recipient_count),0) reserved,coalesce(sum(kind='initial'),0) first_reserved,
    coalesce(sum(recipient_count) FILTER (WHERE status='sent'),0) sent,coalesce(sum(status='sent' AND kind='initial'),0) first_sent
    FROM outreach_queue WHERE dispatch_day=?`,unixDayParis(date));
  const limits={source:settings.source_limit,'gmail-api':settings.gmail_limit,...sendLimits(settings)};
  const utc=new Date(date);
  utc.setUTCHours(24,0,0,0);
  return Object.entries(limits).map(([unit,limit])=>{
    const used=unit==='sent'?mail.reserved:unit==='first-contact'?mail.first_reserved:usage.find(x=>x.unit===unit)?.count??0;
    const confirmed=unit==='sent'?mail.sent:unit==='first-contact'?mail.first_sent:used;
    return {unit,limit,count:used,confirmed,reset:unit==='sent'||unit==='first-contact'?parisReset(date):utc.toISOString()};
  });
}
