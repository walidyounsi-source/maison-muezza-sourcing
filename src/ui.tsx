import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDownToLine, ArrowUpRight, ChevronRight, CircleAlert, LoaderCircle, Search, X } from 'lucide-react';

export type Data = Record<string, any>;
export const deliveryReady=(d?:Data)=>Boolean(d?.connected&&!d.sending_paused&&!d.automation_paused&&d.mode!=='manual'&&!d.send_fault&&d.gmail_test_at);
export type Role = 'admin' | 'manager';
export const STATUS = ['Découvert','À vérifier','Qualifié','À contacter','Brouillon prêt','Contacté','En attente','Relance programmée','Réponse reçue','En discussion','Catalogue reçu','Devis reçu','Opportunité intéressante','Fournisseur validé','Fournisseur actif','Non intéressé','Sans réponse','Exclu','Ne plus contacter'];
export const CATEGORIES = ['Grossiste','Distributeur officiel','Déstockeur','Importateur / exportateur','Pharmacie / parapharmacie','Parfumerie','Hôtel / spa','Fabricant','Centrale / groupement','Salon / institut','Vente aux enchères','Plateforme B2B','Intermédiaire','Autre'];
export const CHECKS = ['Authenticité','Facture professionnelle','Provenance','Traçabilité','Numéros de lots','Étiquetage','Dates de durabilité','Stockage','Restrictions de revente','Testeurs et mentions Not for resale','Importation et règlement (CE) 1223/2009','Justificatifs marketplace'];
export const countries = new Intl.DisplayNames(['fr'], { type:'region' });
export const country = (code?:string) => code && /^[A-Z]{2}$/.test(code) ? countries.of(code) : 'Pays à vérifier';
export const formatDate = (at?:string, time=false) => at ? new Intl.DateTimeFormat('fr-FR',{
  day:'numeric', month:'short', ...(time ? {hour:'2-digit',minute:'2-digit'} : {}), timeZone:'Europe/Paris',
}).format(new Date(at)): '—';
export const euro = (value:number) => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(value);
export const str = (value:FormDataEntryValue|null) => String(value??'');

export async function api<T = Data>(path:string,method='GET',body?:unknown):Promise<T> {
  const request = await fetch('/api'+path,{
    method,credentials:'same-origin',headers:body!==undefined?{'Content-Type':'application/json'}:undefined,
    body:body===undefined?undefined:JSON.stringify(body),
  });
  const result=await request.json().catch(()=>({error:'Le serveur ne répond pas.'}));
  if(!request.ok) throw new Error(result.error||'La requête a échoué.');
  return result as T;
}

export function useData<T=Data>(path:string,enabled=true,poll=0) {
  const [response,setData]=useState<{path:string;value:T}>();
  const data=response?.path===path?response.value:undefined;
  const [error,setError]=useState('');
  const [version,setVersion]=useState(0);
  useEffect(()=>{
    if(!enabled||!poll)return;
    const refresh=()=>{if(!document.hidden)setVersion(v=>v+1);};
    const timer=setInterval(refresh,poll);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[enabled,poll]);
  useEffect(()=>{
    if(!enabled) return;
    let current=true;
    api<T>(path).then(value=>{if(current){setData({path,value});setError('');}})
      .catch(cause=>{if(current)setError(cause.message);});
    return ()=>{current=false;};
  },[path,version,enabled]);
  return {data,error,refresh:()=>setVersion(v=>v+1)};
}

export function useAction() {
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  async function act<T>(fn:()=>Promise<T>,message='') {
    setError('');setNotice('');setBusy(true);
    try {const result=await fn();setNotice(message);return result;}
    catch(cause){setError(cause instanceof Error?cause.message:'Une erreur est survenue.');}
    finally{setBusy(false);}
  }
  return {act,error,notice,busy};
}

export function Feedback({error,notice}:{error?:string;notice?:string}) {
  return <>{error&&<div className="feedback error" role="alert"><CircleAlert size={16}/>{error}</div>}
    {notice&&<div className="feedback success" role="status">{notice}</div>}</>;
}
export function Loading(){return <div className="empty"><LoaderCircle className="spin" size={22}/> Chargement…</div>}
export function Empty({children,icon}:{children:ReactNode;icon?:ReactNode}){
  return <div className="empty">{icon&&<span className="empty-icon">{icon}</span>}{children}</div>;
}
export function Badge({children,tone='neutral'}:{children:ReactNode;tone?:string}){
  return <span className={'badge '+tone}>{children}</span>;
}
export function statusTone(status:string){
  if(['Qualifié','Contacté','Réponse reçue','Fournisseur actif','Terminé','Vérifié','Catalogue reçu','sent'].includes(status))return 'green';
  if(['À vérifier','À contacter','Brouillon prêt','Reporté','draft','approved'].includes(status))return 'gold';
  if(['Exclu','Ne plus contacter','Erreur','Interrompu','uncertain'].includes(status))return 'red';
  return 'neutral';
}

export function Section({title,children,action,className=''}:{title:string;children:ReactNode;action?:ReactNode;className?:string}){
  return <section className={'panel '+className}><div className="panel-head"><h2>{title}</h2>{action}</div>{children}</section>;
}
export function PageHead({title,subtitle,actions}:{title:string;subtitle:string;actions?:ReactNode}){
  return <div className="page-head"><div><h1>{title}</h1><p>{subtitle}</p></div>{actions&&<div className="page-actions">{actions}</div>}</div>;
}
export function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const dialog=useRef<HTMLElement>(null);
  const onClose=useRef(close);
  useEffect(()=>{onClose.current=close;},[close]);
  useEffect(()=>{
    const element=dialog.current;
    if(!element)return;
    const opener=document.activeElement;
    const overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    element.focus();
    const onKey=(event:KeyboardEvent)=>{
      if(Array.from(document.querySelectorAll('[aria-modal="true"]')).at(-1)!==element)return;
      if(event.key==='Escape'){event.preventDefault();onClose.current();return;}
      if(event.key!=='Tab')return;
      const controls=Array.from(element.querySelectorAll<HTMLElement>(
        'a[href],button,input,textarea,select,summary,[tabindex]',
      )).filter(control=>control.tabIndex>=0&&!control.matches(':disabled')&&control.getClientRects().length);
      const first=controls[0],last=controls.at(-1),active=document.activeElement;
      if(!first){event.preventDefault();return;}
      if(active===element||!element.contains(active)||(event.shiftKey?active===first:active===last)){
        event.preventDefault();
        (event.shiftKey?last:first)?.focus();
      }
    };
    document.addEventListener('keydown',onKey);
    return ()=>{
      document.body.style.overflow=overflow;
      document.removeEventListener('keydown',onKey);
      if(opener instanceof HTMLElement&&opener.isConnected)opener.focus();
    };
  },[]);
  return <div className="modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)close();}}>
    <section ref={dialog} className="modal" aria-modal="true" role="dialog" aria-label={title} tabIndex={-1}>
      <div className="panel-head"><h2>{title}</h2><button className="icon-btn" onClick={close} aria-label="Fermer"><X size={20}/></button></div>
      <div className="modal-body">{children}</div>
    </section>
  </div>;
}
export function Form({children,onSubmit,busy,label='Enregistrer'}:{children:ReactNode;onSubmit:(form:FormData)=>void;busy?:boolean;label?:string}){
  const submit=(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();onSubmit(new FormData(event.currentTarget));};
  return <form className="form" onSubmit={submit}>{children}<div className="form-actions"><button className="btn primary" disabled={busy}>{label}</button></div></form>;
}
export function Field({label,name,value,placeholder,type='text',required=false,min,max,step,maxLength,autoComplete}:{label:string;name:string;value?:string|number;placeholder?:string;type?:string;required?:boolean;min?:number;max?:number;step?:number|string;maxLength?:number;autoComplete?:string}){
  return <label className="field">{label}<input name={name} defaultValue={value} placeholder={placeholder} type={type} required={required} min={min} max={max} step={step} maxLength={maxLength} autoComplete={autoComplete}/></label>;
}
export function Area({label,name,value,placeholder}:{label:string;name:string;value?:string;placeholder?:string}){
  return <label className="field">{label}<textarea name={name} defaultValue={value} placeholder={placeholder} rows={3}/></label>;
}
export function Select({label,name,value,children}:{label:string;name:string;value?:string|number;children:ReactNode}){
  return <label className="field">{label}<select name={name} defaultValue={value}>{children}</select></label>;
}
export function Options({values}:{values:string[]}){
  return <>{values.map(value=><option key={value} value={value}>{value}</option>)}</>;
}
export function Filter({value,placeholder,change}:{value:string;placeholder:string;change:(value:string)=>void}){
  return <label className="search-field"><Search size={16}/><input aria-label={placeholder} value={value} placeholder={placeholder} onChange={event=>change(event.target.value)} /></label>;
}
export function LinkOut({href,children}:{href:string;children:ReactNode}){
  if(!href?.startsWith('https://'))return <span>{children}</span>;
  return <a className="text-link" href={href} target="_blank" rel="noreferrer noopener">{children}<ArrowUpRight size={13}/></a>;
}
export function More({href,children,navigate}:{href:string;children:ReactNode;navigate:(href:string)=>void}){
  return <a className="text-link" href={href} onClick={event=>{if(!event.metaKey&&!event.ctrlKey){event.preventDefault();navigate(href);}}}>{children}<ChevronRight size={14}/></a>;
}
export function download(name:string,contents:string,mime:string){
  const link=document.createElement('a');
  const address=URL.createObjectURL(new Blob([contents],{type:mime}));
  link.href=address;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(address),2000);
}
export function DownloadIcon(){return <ArrowDownToLine size={16}/>;}
