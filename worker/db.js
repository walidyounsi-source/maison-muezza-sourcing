import {day,now,uuid} from './domain.js';

export const q = (env,sql,...params) => env.DB.prepare(sql).bind(...params);
export const row = (env,sql,...params) => q(env,sql,...params).first();
export const rows = async (env,sql,...params) => (await q(env,sql,...params).all()).results;
export const run = (env,sql,...params) => q(env,sql,...params).run();
export const supplierScores=`p.opportunity_score AS assessed_score,a.confidence AS assessed_confidence,a.risk AS assessed_risk,
  a.level AS reliability,a.auto_verified,a.critical,a.concerns,a.verified_count,a.identity_verified,a.contact_verified`;
export const supplierAssessmentJoins='JOIN supplier_assessments a ON a.id=s.id JOIN supplier_opportunity_scores p ON p.id=s.id';
export function parseSupplier(s) {
  const {assessed_score,assessed_confidence,assessed_risk,...supplier}=s;
  return {...supplier,score:assessed_score??supplier.score,confidence:assessed_confidence??supplier.confidence,
    risk:assessed_risk??supplier.risk,details:JSON.parse(s.details),reasons:JSON.parse(s.reasons)};
}
export const audit = (env,actor,action,target) =>
  run(env,'INSERT INTO audit_logs VALUES (?,?,?,?,?)',uuid(),actor,action,target,now());

export async function reserve(env,unit,limit,date=day()) {
  const result = await run(env,`INSERT INTO quota_usage (day,unit,count) VALUES (?,?,1)
    ON CONFLICT(day,unit) DO UPDATE SET count=count+1 WHERE count<?`,date,unit,limit);
  return result.meta.changes>0;
}

export async function lease(env,id,seconds,fn) {
  const token=uuid();
  const expires=new Date(Date.now()+seconds*1000).toISOString();
  const claimed=await run(env,`INSERT INTO leases VALUES (?,?,?)
    ON CONFLICT(id) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at WHERE expires_at<=?`,
    id,token,expires,now());
  if (!claimed.meta.changes) return null;
  try { return await fn(); }
  finally { await run(env,'DELETE FROM leases WHERE id=? AND token=?',id,token); }
}

export async function readBody(request,max=380000) {
  if (Number(request.headers.get('content-length'))>max) throw new AppError(413,'Import trop volumineux');
  const reader=request.body?.getReader();
  if (!reader) throw new AppError(400,'Corps JSON requis');
  const decoder=new TextDecoder();
  let length=0, contents='';
  for (;;) {
    const {done,value}=await reader.read();
    if (done) break;
    length+=value.byteLength;
    if (length>max) { await reader.cancel(); throw new AppError(413,'Import trop volumineux'); }
    contents+=decoder.decode(value,{stream:true});
  }
  let body;
  try { body=JSON.parse(contents+decoder.decode()); }
  catch { throw new AppError(400,'JSON invalide'); }
  if (!body||typeof body!=='object'||Array.isArray(body)) throw new AppError(400,'Objet JSON requis');
  return body;
}

export class AppError extends Error {
  constructor(status,message) { super(message); this.status=status; }
}
