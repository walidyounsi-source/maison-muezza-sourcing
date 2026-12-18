import {AppError,row,rows} from './db.js';
import {text} from './domain.js';
import {unixDayParis} from './operations.js';
import {businessDaysSince,followupAllowed,followupKinds} from './followups.js';

const pending="o.supplier_id IS NOT NULL AND o.status IN ('draft','approved')";
const needsReview=`o.status='draft' AND (o.held=1 OR o.kind='reply' OR (SELECT mode FROM settings WHERE id=1)<>'automatic'
  OR (o.kind IN ${followupKinds} AND (SELECT followup_auto FROM settings WHERE id=1)=0))`;
const boxes={
  drafts:pending,
  review:pending+' AND '+needsReview,
  queued:pending+' AND NOT ('+needsReview+')',
  scheduled:pending+" AND o.status='approved' AND o.dispatch_mode='scheduled'",
  followups:pending+` AND o.kind IN ${followupKinds} AND EXISTS (SELECT 1 FROM suppliers s
    JOIN outreach_queue initial ON initial.id=o.parent_id JOIN email_threads t ON t.gmail_id=initial.gmail_thread
    WHERE s.id=o.supplier_id AND t.replied_at IS NULL AND ${followupAllowed})`,
  sent:"o.supplier_id IS NOT NULL AND o.status='sent'",
  internal:"o.supplier_id IS NULL AND o.status NOT IN ('uncertain','sending','cancelled')",
  incidents:"o.status IN ('uncertain','sending','cancelled')"
};
const incomingBoxes={inbox:"m.folder='inbox'",unread:"m.folder='inbox' AND m.reviewed=0",
  archive:"m.folder='archive'",trash:"m.folder='trash'",starred:"m.folder<>'trash' AND m.starred=1"};

export function delivery(env){
  return row(env,`SELECT mode,coalesce(outreach_mail,max_mail) AS max_mail,coalesce(outreach_new,max_new) AS max_new,
    signature,simulation,gmail_minutes,opportunity_threshold,sending_paused,automation_paused,gmail_test_at,send_fault,gmail_checked_at,followup_auto,
    EXISTS(SELECT 1 FROM gmail_connection) AS connected FROM settings WHERE id=1`);
}

export function mailCounts(env){
  return row(env,`SELECT ${Object.entries(boxes).map(([name,condition])=>'count(*) FILTER (WHERE '+condition+') AS '+name).join(',')},
    ${['manual','scheduled','automatic'].map(mode=>`count(*) FILTER (WHERE ${boxes.sent} AND dispatch_mode='${mode}') AS sent_${mode}`).join(',')},
    count(*) FILTER (WHERE ${boxes.sent} AND dispatch_day=?) AS today,
    count(*) FILTER (WHERE dispatch_day=? AND kind='initial') AS used_initial,
    coalesce(sum(recipient_count) FILTER (WHERE dispatch_day=?),0) AS used_total,
    ${Object.entries(incomingBoxes).map(([name,condition])=>`(SELECT count(*) FROM email_messages m WHERE ${condition}) AS ${name}`).join(',')}
    FROM outreach_queue o`,...Array(3).fill(unixDayParis()));
}

export async function mailbox(env,params){
  const box=params.get('box');
  const received=Object.hasOwn(incomingBoxes,box);
  const condition=received?incomingBoxes[box]:Object.hasOwn(boxes,box)?boxes[box]:boxes.drafts;
  const query=text(params.get('q'),150);
  const supplier=text(params.get('supplier'),80);
  const offset=Math.max(0,parseInt(params.get('offset'))||0);
  const supplierFields=`s.name AS supplier,s.email AS supplier_email,p.opportunity_score AS supplier_score,a.confidence AS supplier_confidence,
    a.risk AS supplier_risk,a.critical AS supplier_critical,s.reasons AS supplier_reasons,a.version AS supplier_version,
    (SELECT json_group_array(note) FROM supplier_verification_evidence v WHERE v.supplier_id=s.id AND v.state IN ('concern','critical')) AS supplier_alerts`;
  const assessments='LEFT JOIN supplier_assessments a ON a.id=s.id LEFT JOIN supplier_opportunity_scores p ON p.id=s.id';
  const followupFields=box==='followups'?`,CASE WHEN o.kind='follow7' THEN (SELECT sent_at FROM outreach_queue WHERE id=o.parent_id)
    ELSE (SELECT sent_at FROM outreach_queue WHERE parent_id=o.parent_id AND kind='follow7' AND status='sent') END AS last_contact`:'';
  const source=received?
    `m.*,s.id AS supplier_id,${supplierFields} FROM email_messages m JOIN email_threads t ON m.gmail_thread=t.gmail_id JOIN suppliers s ON t.supplier_id=s.id ${assessments}`:
    `o.*,${supplierFields}${followupFields},coalesce(o.gmail_thread,(SELECT parent.gmail_thread FROM outreach_queue parent WHERE parent.id=o.parent_id)) AS conversation
      FROM outreach_queue o LEFT JOIN suppliers s ON s.id=o.supplier_id ${assessments}`;
  const fields=received?"m.sender||' '||m.subject||' '||m.body":"o.recipient||' '||o.subject||' '||o.body";
  const direction=params.get('direction')==='asc'?'ASC':'DESC';
  const dateField=received?'m.received_at':box==='sent'?'o.sent_at':['scheduled','followups'].includes(box)?'o.scheduled_at':'o.created_at';
  const order=`${dateField} ${box==='followups'&&!params.has('direction')?'ASC':direction},${received?'m.gmail_id':'o.id'}`;
  const date=(name)=>{const value=params.get(name);return /^\d{4}-\d{2}-\d{2}$/.test(value??'')?value:'';};
  const properties=['status','category'].flatMap(name=>Array(2).fill(text(params.get(name),90)));
  const read=params.get('read');
  const filesOnly=received&&params.get('files')==='1'?'AND EXISTS (SELECT 1 FROM gmail_files f WHERE f.message_id=m.gmail_id)':'';
  const readFilter=received&&read==='read'?'AND m.reviewed=1':received&&read==='unread'?'AND m.reviewed=0':'';
  const items=await rows(env,`SELECT ${source} WHERE ${condition}
    AND (?='' OR s.id=?) AND instr(lower(coalesce(s.name,'')||' '||${fields}),lower(?))>0
    AND (?='' OR s.status=?) AND (?='' OR s.category=?)
    AND (?='' OR ${dateField}>=?) AND (?='' OR ${dateField}<date(?,'+1 day')) ${filesOnly} ${readFilter}
    ORDER BY ${order} LIMIT 26 OFFSET ?`,supplier,supplier,query,...properties,...Array(2).fill(date('from')),...Array(2).fill(date('to')),offset);
  const list=items.slice(0,25).map(item=>({...item,supplier_reasons:[...JSON.parse(item.supplier_alerts??'[]'),...JSON.parse(item.supplier_reasons??'[]')],
    ...(box==='followups'?{business_wait:businessDaysSince(item.last_contact),followups_sent:item.kind==='follow21'?1:0}:{})}));
  const files=received&&list.length?await rows(env,`SELECT f.message_id,f.size,d.id,d.name,d.state FROM gmail_files f
    JOIN documents d ON d.id=f.document_id WHERE f.message_id IN (${list.map(()=>'?').join(',')})`,...list.map(m=>m.gmail_id)):[];
  return {list,files,more:items.length>25,counts:await mailCounts(env),delivery:await delivery(env)};
}

export async function conversation(env,params){
  const thread=text(params.get('thread'),120);
  const supplier=await row(env,`SELECT s.id,s.name FROM email_threads t JOIN suppliers s ON s.id=t.supplier_id WHERE t.gmail_id=?`,thread);
  if(!supplier)throw new AppError(404,'Conversation Maison Muezza introuvable');
  const offset=Math.max(0,Number.parseInt(params.get('offset'))||0);
  const messages=await rows(env,`SELECT gmail_id AS id,'in' AS direction,sender AS address,subject,body,received_at AS date
    FROM email_messages WHERE gmail_thread=?
    UNION ALL SELECT id,'out' AS direction,recipient AS address,subject,body,sent_at AS date FROM outreach_queue
    WHERE gmail_thread=? AND supplier_id=? AND status='sent'
    ORDER BY date DESC,id LIMIT 21 OFFSET ?`,thread,thread,supplier.id,offset);
  return {supplier,messages:messages.slice(0,20),more:messages.length>20};
}
