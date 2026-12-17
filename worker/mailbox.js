import {row,rows} from './db.js';
import {text} from './domain.js';
import {unixDayParis} from './operations.js';

const pending="o.supplier_id IS NOT NULL AND o.status IN ('draft','approved')";
const needsReview="o.status='draft' AND (o.held=1 OR o.kind='reply' OR (SELECT mode FROM settings WHERE id=1)<>'automatic')";
const boxes={
  drafts:pending,
  review:pending+' AND '+needsReview,
  queued:pending+' AND NOT ('+needsReview+')',
  sent:"o.supplier_id IS NOT NULL AND o.status='sent'",
  internal:"o.supplier_id IS NULL AND o.status NOT IN ('uncertain','sending','cancelled')",
  incidents:"o.status IN ('uncertain','sending','cancelled')"
};

export function delivery(env){
  return row(env,`SELECT mode,coalesce(outreach_mail,max_mail) AS max_mail,coalesce(outreach_new,max_new) AS max_new,
    signature,simulation,gmail_minutes,opportunity_threshold,sending_paused,automation_paused,gmail_test_at,send_fault,gmail_checked_at,
    EXISTS(SELECT 1 FROM gmail_connection) AS connected FROM settings WHERE id=1`);
}

export function mailCounts(env){
  return row(env,`SELECT ${Object.entries(boxes).map(([name,condition])=>'count(*) FILTER (WHERE '+condition+') AS '+name).join(',')},
    count(*) FILTER (WHERE ${boxes.sent} AND dispatch_day=?) AS today,
    count(*) FILTER (WHERE dispatch_day=? AND kind='initial') AS used_initial,
    count(*) FILTER (WHERE dispatch_day=?) AS used_total,
    (SELECT count(*) FROM email_messages) AS inbox,
    (SELECT count(*) FROM email_messages WHERE reviewed=0) AS unread
    FROM outreach_queue o`,...Array(3).fill(unixDayParis()));
}

export async function mailbox(env,params){
  const box=params.get('box');
  const received=box==='inbox'||box==='unread';
  const condition=received?(box==='unread'?'m.reviewed=0':'1'):Object.hasOwn(boxes,box)?boxes[box]:boxes.drafts;
  const query=text(params.get('q'),150);
  const supplier=text(params.get('supplier'),80);
  const offset=Math.max(0,parseInt(params.get('offset'))||0);
  const supplierFields='s.name AS supplier,s.risk AS supplier_risk,s.reasons AS supplier_reasons,s.updated_at AS supplier_version';
  const source=received?
    `m.*,s.id AS supplier_id,${supplierFields} FROM email_messages m JOIN email_threads t ON m.gmail_thread=t.gmail_id JOIN suppliers s ON t.supplier_id=s.id`:
    `o.*,${supplierFields} FROM outreach_queue o LEFT JOIN suppliers s ON s.id=o.supplier_id`;
  const fields=received?'m.sender||m.subject':'o.recipient||o.subject';
  const order=received?'m.received_at DESC,m.gmail_id':box==='sent'?'o.sent_at DESC,o.id':'o.created_at DESC,o.id';
  const items=await rows(env,`SELECT ${source} WHERE ${condition}
    AND (?='' OR s.id=?) AND instr(lower(coalesce(s.name,'')||' '||${fields}),lower(?))>0
    ORDER BY ${order} LIMIT 26 OFFSET ?`,supplier,supplier,query,offset);
  const list=items.slice(0,25).map(item=>({...item,supplier_reasons:JSON.parse(item.supplier_reasons??'[]')}));
  const files=received&&list.length?await rows(env,`SELECT f.message_id,f.size,d.id,d.name,d.state FROM gmail_files f
    JOIN documents d ON d.id=f.document_id WHERE f.message_id IN (${list.map(()=>'?').join(',')})`,...list.map(m=>m.gmail_id)):[];
  return {list,files,more:items.length>25,counts:await mailCounts(env),delivery:await delivery(env)};
}
