import {mailCounts} from './mailbox.js';
import {afterDays,day,now} from './domain.js';
import {q,row,rows,run} from './db.js';
import {gmailAccount,queue} from './gmail.js';
import {nextScheduledSlot,quotas,scheduledCapacity} from './operations.js';

export async function metrics(env,from=day()) {
  const today=day();
  const values=await env.DB.batch([
    q(env,`SELECT count(*) total,coalesce(sum(created_at>=?),0) today,
      coalesce(sum(created_at>=?),0) week,coalesce(sum(created_at>=?),0) period,
      coalesce(sum(status IN ('Qualifié','À contacter','Brouillon prêt','Contacté','Fournisseur actif','Fournisseur validé')),0) qualified,
      coalesce(sum(status IN ('À contacter','Brouillon prêt')),0) to_contact FROM suppliers`,today,afterDays(today,-6),from),
    q(env,`SELECT coalesce(sum(kind='initial' AND status='sent'),0) contacted,
      coalesce(sum(status='sent' AND supplier_id IS NOT NULL),0) sent,
      coalesce(sum(status='sent' AND sent_at>=? AND supplier_id IS NOT NULL),0) sent_period,
      coalesce(sum(kind='initial' AND status='sent' AND sent_at>=?),0) contacted_period,
      coalesce(sum(kind IN ('follow7','follow21') AND status IN ('draft','approved')),0) followups,
      coalesce(sum(status='draft'),0) drafts,coalesce(sum(status='uncertain'),0) uncertain FROM outreach_queue`,from,from),
    q(env,`SELECT count(DISTINCT CASE WHEN t.replied_at IS NOT NULL THEN t.supplier_id END) replied,
      count(DISTINCT CASE WHEN t.replied_at>=? THEN t.supplier_id END) replied_period,
      (SELECT count(*) FROM email_messages WHERE reviewed=0 AND classification='Réponse à analyser manuellement') review FROM email_threads t`,from),
    q(env,`SELECT (SELECT count(*) FROM documents) catalogues,(SELECT count(*) FROM documents WHERE created_at>=?) documents_period,
      (SELECT count(*) FROM opportunities) opportunities,(SELECT count(*) FROM opportunities WHERE kind='partner') partners,
      (SELECT count(*) FROM search_results WHERE state='À explorer') leads,
      (SELECT count(*) FROM agent_runs WHERE state='Erreur' AND started_at>=?) errors,
      (SELECT count(*) FROM search_queries WHERE attempted_at>=?) queries,
      (SELECT count(*) FROM supplier_opportunity_scores WHERE opportunity_score>=65) high_potential,
      (SELECT count(*) FROM outreach_queue WHERE status='sent' AND kind IN ('follow7','follow21') AND sent_at>=?) followups_today,
      (SELECT count(*) FROM email_messages WHERE classification='Fournisseur intéressé' AND received_at>=?) positive_today,
      (SELECT count(*) FROM email_messages WHERE classification='Catalogue reçu' AND received_at>=?) catalogues_today,
      (SELECT count(*) FROM email_messages WHERE classification='Devis reçu' AND received_at>=?) quotes_today,
      (SELECT count(*) FROM search_strategies WHERE active=1 AND coalesce(cooldown_until,'')<=?) sources_ready,
      (SELECT count(*) FROM search_strategies WHERE active=0 OR coalesce(cooldown_until,'')>?) sources_paused`,
      from,from,from,today,today,today,today,now(),now()),
  ]);
  return Object.assign({},...values.map(v=>v.results[0]));
}

export function nextSearch(settings,date=new Date(),env={}) {
  return settings.automation_paused?null:nextScheduledSlot(date,settings.source_minutes,0,5,env.ENABLE_EXTRA_SOURCE_SLOTS==='1');
}

export async function overview(env) {
  const settings=await row(env,'SELECT * FROM settings WHERE id=1');
  return {
    settings,counts:await mailCounts(env),metrics:await metrics(env),next:nextSearch(settings,new Date(),env),capacity:scheduledCapacity(settings,env),
    nextGmail:settings.automation_paused?null:nextScheduledSlot(new Date(),settings.gmail_minutes,1,10,env.ENABLE_EXTRA_GMAIL_SLOTS==='1'),
    quota:await quotas(env,settings),
    runs:await rows(env,"SELECT * FROM agent_runs WHERE kind IN ('Manuel','Planifié') ORDER BY started_at DESC LIMIT 8"),
    lastSuccess:await row(env,"SELECT finished_at FROM agent_runs WHERE state='Terminé' AND kind IN ('Manuel','Planifié') ORDER BY finished_at DESC LIMIT 1"),
    recent:await rows(env,"SELECT id,name,country,category,status,score,created_at FROM suppliers ORDER BY created_at DESC LIMIT 6"),
    connected:Boolean(await row(env,'SELECT id FROM gmail_connection WHERE id=1')),
  };
}

export async function reports(env,date,{scheduled=false}={}) {
  const end=date.toISOString(), dayString=end.slice(0,10);
  const periods=[['daily',scheduled?afterDays(end,-1):dayString]];
  if(date.getUTCDay()===0) periods.push(['weekly',afterDays(end,-7)]);
  const settings=await row(env,'SELECT * FROM settings WHERE id=1');
  for(const [period,from] of periods){
    const summary=await metrics(env,from);
    const payload={metrics:summary,quota:await rows(env,"SELECT unit,count FROM quota_usage WHERE day=? AND unit IN ('source','gmail-api')",dayString),
      runs:await rows(env,"SELECT kind,state,detail,started_at FROM agent_runs WHERE started_at>=? AND started_at<=? ORDER BY started_at DESC LIMIT 25",from,end),
      leads:await rows(env,"SELECT title,url FROM search_results WHERE created_at>=? ORDER BY created_at DESC LIMIT 6",from),
      gems:await rows(env,"SELECT title,kind,confirmed FROM opportunities ORDER BY confirmed DESC,updated_at DESC LIMIT 5"),
      recommendation:summary.leads?'Examiner les nouvelles pistes et ajouter les sources pertinentes.':
        'Ajouter une source autorisée ou diversifier les catégories et pays suivis.',limits:{source:settings.source_limit,'gmail-api':settings.gmail_limit}};
    const id=period+':'+dayString;
    await run(env,`INSERT INTO reports VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      from_at=excluded.from_at,through_at=excluded.through_at,payload=excluded.payload,created_at=excluded.created_at
      WHERE excluded.through_at>reports.through_at`, id,period,from,end,JSON.stringify(payload),now());
    if(scheduled&&settings.report_mail&&gmailAccount(env)) {
      await queue(env,{kind:'report',reportId:id,recipient:gmailAccount(env),content:{
        subject:'Maison Muezza · Rapport '+(period==='daily'?'quotidien':'hebdomadaire'),
        body:['Requêtes : '+summary.queries,'Nouveaux fournisseurs : '+summary.period,
          'E-mails envoyés : '+summary.sent_period,'Réponses : '+summary.replied_period,
          'Relances : '+summary.followups,'Documents : '+summary.documents_period,
          'Pistes à explorer : '+summary.leads,'Incidents : '+summary.errors,payload.recommendation].join('\n'),
      }});
    }
  }
}
