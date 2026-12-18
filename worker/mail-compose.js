import {addressParser} from 'postal-mime';
import {AppError,q,row,rows} from './db.js';
import {email,text,uuid} from './domain.js';

export const recipientLimit=5;
export const attachmentLimit=1048576;
const extension=/\.(pdf|xlsx|csv|png|jpe?g|docx|txt)$/i;
const messageIds=value=>(String(value??'').slice(0,8192).match(/<[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+>/gi)??[])
  .filter(id=>id.length<=254);
const addresses=value=>[...new Set(addressParser(String(value??'').slice(0,8192),{flatten:true})
  .map(entry=>email(entry.address)).filter(Boolean))].slice(0,30);

export function replyHeaders(headers){
  return {
    id:messageIds(headers['message-id'])[0]??null,
    references:messageIds(headers.references||headers['in-reply-to']).slice(-12),
    from:addresses(headers.from),
    replyTo:addresses(headers['reply-to']),
    to:addresses(headers.to),
    cc:addresses(headers.cc),
  };
}

export function replyRecipients(source,account,mode,fallback){
  const metadata=source?.reply_headers?JSON.parse(source.reply_headers):replyHeaders({from:source?.sender});
  const first=(metadata.replyTo.length?metadata.replyTo:metadata.from).filter(value=>value!==account);
  const candidates=mode==='reply-all'?[first.length?first:[fallback],metadata.to,metadata.cc]:[[first[0]??fallback],[],[]];
  const seen=new Set([account,'']);
  const unique=value=>!seen.has(value)&&!!seen.add(value);
  const to=[...candidates[0],...candidates[1]].filter(unique);
  const cc=candidates[2].filter(unique);
  return {to,cc,bcc:[]};
}

export function mailRecipients(item){
  return item.recipients?JSON.parse(item.recipients):{to:item.recipient?[item.recipient]:[],cc:[],bcc:[]};
}

export function recipientsFromForm(value,account){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new AppError(400,'Destinataires invalides');
  const seen=new Set();
  const result={};
  for(const field of ['to','cc','bcc']){
    if(typeof value[field]!=='string'||value[field].length>1800)throw new AppError(400,'Destinataires invalides');
    result[field]=value[field].split(/[,;]+/).map(entry=>entry.trim()).filter(Boolean).map(entry=>{
      const address=email(entry);
      if(!address||entry.length>254||address!==entry.toLowerCase()||address===account)
        throw new AppError(400,'Utilisez des adresses valides, différentes du compte Gmail connecté.');
      return address;
    }).filter(address=>{
      if(seen.has(address))return false;
      seen.add(address);return true;
    });
  }
  if(seen.size>recipientLimit)throw new AppError(400,'Maximum de cinq destinataires par message.');
  return result;
}

export const allRecipients=({to,cc,bcc})=>[...to,...cc,...bcc];

export function draftVersion(item){
  return new Date(Math.max(Date.now(),Date.parse(item.updated_at)+1)).toISOString();
}

export function outgoingFiles(env,id,withContent=false){
  return rows(env,`SELECT id,name,size${withContent?',data':''} FROM outgoing_files WHERE message_id=? ORDER BY rowid`,id);
}

export function originalFiles(env,source){
  return rows(env,`SELECT d.id,d.name,f.size FROM gmail_files f JOIN documents d ON d.id=f.document_id
    WHERE f.message_id=? ORDER BY f.part_index`,source);
}

export async function changeOutgoingFile(env,item,b,originFile){
  if(item.status!=='draft'||!item.held||b.version!==item.updated_at)
    throw new AppError(409,'Mettez en pause et actualisez le brouillon pour modifier les pièces jointes.');
  const version=draftVersion(item);
  const editable="id=? AND updated_at=? AND status='draft' AND held=1";
  if(b.action==='remove'){
    const existing=await row(env,'SELECT 1 FROM outgoing_files WHERE id=? AND message_id=?',b.file_id,item.id);
    if(!existing)throw new AppError(404,'Pièce jointe introuvable');
    const [changed]=await env.DB.batch([
      q(env,`DELETE FROM outgoing_files WHERE id=? AND message_id=? AND EXISTS
        (SELECT 1 FROM outreach_queue WHERE ${editable})`,b.file_id,item.id,item.id,item.updated_at),
      q(env,'UPDATE outreach_queue SET updated_at=? WHERE '+editable,version,item.id,item.updated_at),
    ]);
    if(!changed.meta.changes)throw new AppError(409,'Le brouillon a changé');
  }else{
    const file=originFile??b;
    const name=typeof file.name==='string'?text(file.name,120).replace(/[\\/\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,'_'):'';
    if(!extension.test(name))throw new AppError(415,'Format de pièce jointe non pris en charge');
    const data=file.data;
    if(typeof data!=='string'||!data.length||data.length>Math.ceil(attachmentLimit/3)*4)
      throw new AppError(413,'Maximum de 1 Mio de pièces jointes par message');
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(data)||data.length%4!==0)
      throw new AppError(400,'Pièce jointe invalide');
    const size=data.length/4*3-(data.endsWith('==')?2:data.endsWith('=')?1:0);
    const id=uuid();
    const [inserted]=await env.DB.batch([
      q(env,`INSERT INTO outgoing_files(id,message_id,name,size,data) SELECT ?,id,?,?,? FROM outreach_queue
        WHERE ${editable} AND (SELECT count(*) FROM outgoing_files WHERE message_id=?)<3
        AND (SELECT coalesce(sum(size),0) FROM outgoing_files WHERE message_id=?)+?<=?`,
      id,name,size,data,item.id,item.updated_at,item.id,item.id,size,attachmentLimit),
      q(env,'UPDATE outreach_queue SET updated_at=? WHERE '+editable+' AND EXISTS (SELECT 1 FROM outgoing_files WHERE id=?)',
        version,item.id,item.updated_at,id),
    ]);
    if(!inserted.meta.changes){
      const current=await row(env,'SELECT updated_at FROM outreach_queue WHERE '+editable,item.id,item.updated_at);
      if(!current)throw new AppError(409,'Le brouillon a changé');
      throw new AppError(413,'Maximum de trois fichiers et 1 Mio au total par message');
    }
  }
  return {version,files:await outgoingFiles(env,item.id)};
}
