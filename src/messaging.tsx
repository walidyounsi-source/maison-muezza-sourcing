import { GmailFile } from './commercial';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CirclePause, Mail, RefreshCw } from 'lucide-react';
import { api, Badge, CATEGORIES, type Data, deliveryReady, Empty, Filter, Feedback, Field, Form, formatDate, Loading, Modal, Options, PageHead, Section, Select, STATUS, statusTone, useAction, useData } from './ui';
import {BudgetStatus,demoQuota,QuotaCards} from './quotas';
import {MailPreview} from './mail-preview';

const statuses:Record<string,string>={draft:'Brouillon',approved:'Validé',sent:'Envoyé',cancelled:'Annulé',uncertain:'À vérifier',sending:'En cours'};
const tabs:Record<string,string>={inbox:'Boîte de réception',drafts:'Brouillons',followups:'Fournisseurs à relancer',scheduled:'Programmés',sent:'Envoyés',archive:'Archivés',starred:'Favoris',trash:'Corbeille',incidents:'Incidents',internal:'Internes'};
const draftBoxes=['drafts','queued','review','scheduled','followups'];
const recipientFields={to:'À',cc:'CC',bcc:'CCI'};
type RecipientFields=Record<keyof typeof recipientFields,string>;
type DraftFields={subject:string;body:string;recipients:RecipientFields};
const storedRecipients=(m:Data):RecipientFields=>{
  const saved=m.recipients?JSON.parse(m.recipients):{to:[m.recipient||''],cc:[],bcc:[]};
  return {to:saved.to.join(', '),cc:saved.cc.join(', '),bcc:saved.bcc.join(', ')};
};
const formRecipients=(fields:Record<string,FormDataEntryValue>):RecipientFields=>({to:String(fields.to??''),cc:String(fields.cc??''),bcc:String(fields.bcc??'')});
const recipientSummary=(fields:RecipientFields)=>Object.entries(recipientFields).map(([field,label])=>
  fields[field as keyof RecipientFields].trim()?`${label} · ${fields[field as keyof RecipientFields]}`:'').filter(Boolean).join('\n');
function fileBase64(file:File){
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(new Error('Impossible de lire ce fichier.'));
    reader.readAsDataURL(file);
  });
}
const localInput=(date:Date)=>new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
function businessSlot(hour:number){
  const date=new Date();
  date.setHours(hour,0,0,0);
  if(+date<=Date.now())date.setDate(date.getDate()+1);
  while([0,6].includes(date.getDay()))date.setDate(date.getDate()+1);
  return localInput(date);
}
async function syncGmail(refresh:()=>void){
  const result=await api('/gmail/sync','POST',{});
  refresh();
  if(result?.state!=='Terminé'||!result.connected)throw new Error(result?.detail||'Une synchronisation Gmail est déjà en cours.');
}
function ThreadHistory({thread}:{thread:string}){
  const [offset,setOffset]=useState(0);
  const history=useData('/messages/conversation?'+new URLSearchParams({thread,offset:String(offset)}));
  return <section className="stack" aria-label="Historique des échanges">
    <h3>Historique des échanges</h3>
    <Feedback error={history.error}/>
    {!history.data&&!history.error&&<Loading/>}
    <div className="stack thread-history" tabIndex={0} aria-label="Messages de la conversation">
      {history.data?.messages.map((message:Data)=><details key={message.direction+message.id} className="record">
        <summary>{message.direction==='in'?'Reçu de ':'Envoyé à '}{message.address} · {formatDate(message.date,true)} · {message.subject||'Sans objet'}</summary>
        <MailPreview body={message.body} id={message.direction==='in'?message.id:undefined}/>
      </details>)}
    </div>
    {(offset>0||history.data?.more)&&<div className="page-actions">
      {offset>0&&<button className="btn" onClick={()=>setOffset(offset-20)}>Messages plus récents</button>}
      {history.data?.more&&<button className="btn" onClick={()=>setOffset(offset+20)}>Messages plus anciens</button>}
    </div>}
  </section>;
}
export function Messaging({initial,supplier,isDemo,isAdmin,navigate}:{initial:string|null;supplier:string;isDemo:boolean;isAdmin:boolean;navigate:(p:string)=>void}){
  const [tab,setTab]=useState(initial&&([...Object.keys(tabs),'unread','queued','review'].includes(initial))?initial:'inbox');
  const [edit,setEdit]=useState<Data|null>(null),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[page,setPage]=useState(0);
  const [filters,setFilters]=useState<Record<string,string>>({}),[selected,setSelected]=useState<string[]>([]);
  const [sendAt,setSendAt]=useState('');
  const [postpone,setPostpone]=useState<Data|null>(null);
  const [pendingDraft,setPendingDraft]=useState<DraftFields|null>(null);
  const [autoSaveError,setAutoSaveError]=useState(''),[saveStatus,setSaveStatus]=useState('');
  const saving=useRef(false);
  useEffect(()=>{
    const timer=setTimeout(()=>setSearch(query.trim()),250);
    return ()=>clearTimeout(timer);
  },[query]);
  const group=['queued','review'].includes(tab)?'drafts':tab==='unread'?'inbox':tab;
  const drafting=draftBoxes.includes(tab);
  const inbound=['inbox','archive','starred','trash'].includes(group);
  function switchTab(box:string){setTab(box);setPage(0);setSelected([]);}
  function filter(name:string,value:string){setFilters(previous=>({...previous,[name]:value}));setPage(0);setSelected([]);}
  const params=new URLSearchParams({...filters,box:tab,q:search,supplier,offset:String(25*page),...(tab==='unread'?{read:''}:{})});
  const r=useData('/messages?'+params,!isDemo,30000),a=useAction();
  const sync=useData('/gmail/status',!isDemo&&inbound,30000);
  const data:Data|undefined=isDemo?{list:[],counts:{}}:r.data;
  const d=data?.delivery;
  const ready=deliveryReady(d);
  const manualReady=isAdmin&&d?.connected&&d.gmail_test_at&&!d.simulation&&!d.send_fault;
  const automatic=(m:Data)=>d?.mode==='automatic'&&!m.held&&(m.kind==='initial'||d.followup_auto&&['follow7','follow21'].includes(m.kind));
  const saveDraft=useCallback(async (message:Data,fields:DraftFields)=>{
    if(saving.current)return false;
    saving.current=true;
    setSaveStatus('Enregistrement du brouillon…');
    try{
      const {version}=await api('/messages/draft','PATCH',{id:message.id,version:message.updated_at,action:'autosave',...fields});
      setEdit(current=>current?.id===message.id?{...current,updated_at:version}:current);
      setPendingDraft(current=>current===fields?null:current);
      setSaveStatus('Brouillon enregistré automatiquement.');
      return true;
    }catch(error){
      setAutoSaveError(error instanceof Error?error.message:'Enregistrement du brouillon indisponible.');
      setSaveStatus('');
      return false;
    }finally{saving.current=false;}
  },[]);
  useEffect(()=>{
    if(!edit||!pendingDraft||a.busy||autoSaveError)return;
    const timer=setTimeout(()=>void saveDraft(edit,pendingDraft),1400);
    return ()=>clearTimeout(timer);
  },[edit,pendingDraft,a.busy,autoSaveError,saveDraft]);
  useEffect(()=>{
    if(!pendingDraft)return;
    const protect=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true;};
    window.addEventListener('beforeunload',protect);
    return ()=>window.removeEventListener('beforeunload',protect);
  },[pendingDraft]);
  function closeEditor(){
    if(saving.current||a.busy)return;
    if(edit&&pendingDraft){
      if(autoSaveError){
        if(!confirm('L’enregistrement automatique a échoué. Fermer et abandonner les dernières modifications ?'))return;
      }else{
        void saveDraft(edit,pendingDraft).then(saved=>{if(saved)setEdit(null);});
        return;
      }
    }
    setPendingDraft(null);setAutoSaveError('');setSaveStatus('');setEdit(null);
  }
  function change(m:Data,action:string,fields:Record<string,FormDataEntryValue>={}){
    if(saving.current)return;
    if(action==='cancel'&&!confirm('Annuler définitivement ce message ?'))return;
    const exceptional=m.supplier_risk>=60;
    const recipients='to' in fields?formRecipients(fields):storedRecipients(m);
    const summary=recipientSummary(recipients);
    const extended=m.compose_mode==='forward'||recipients.to.toLowerCase().trim()!==m.supplier_email||!!(recipients.cc.trim()||recipients.bcc.trim());
    if(action==='send-now'&&!confirm(exceptional?
      `Autoriser exceptionnellement cet envoi ?\n${summary}\n\nRisque ${m.supplier_risk}/100\n${m.supplier_reasons.join('\n')}`:
      `Envoyer maintenant ?\n${summary}`))return;
    if(action==='approve'&&extended&&isAdmin&&!confirm(`Valider cet envoi ?\n${summary}`))return;
    void a.act(async()=>{
      const approval:Data=action==='send-now'?{authorized:true,exceptional,supplier_version:m.supplier_version}:
        action==='approve'&&extended&&isAdmin?{authorized:true}:{};
      if(action==='schedule'){
        const when=new Date(sendAt);
        if(!Number.isFinite(+when)||+when<=Date.now()||localInput(when)!==sendAt)throw new Error('Choisissez une date et une heure futures valides.');
        const description=when.toLocaleString('fr-FR',{timeZoneName:'shortOffset'});
        if(!confirm(`Programmer ce message pour le ${description} ?\n${summary}`))return;
        approval.authorized=true;
        approval.scheduled_at=when.toISOString();
      }
      if(action==='unschedule')approval.authorized=true;
      const result=await api('/messages/draft','PATCH',{id:m.id,version:m.updated_at,action,...fields,...approval,
        ...('to' in fields?{recipients}:{})}).catch(error=>{
        r.refresh();throw error;
      });
      if(action==='save'&&tab==='queued')switchTab('review');
      if(action==='send-now')switchTab('sent');
      if(action==='schedule')switchTab('scheduled');
      if(action==='unschedule')switchTab('drafts');
      if(action==='hold')setSendAt(m.dispatch_mode==='scheduled'?localInput(new Date(m.scheduled_at)):'');
      setPendingDraft(null);setAutoSaveError('');setSaveStatus('');
      setEdit(action==='hold'?{...m,...result.draft,files:result.files,originals:result.originals}:null);
      r.refresh();
    },action==='hold'||action==='schedule'?'':action==='unschedule'?'Programmation annulée. Brouillon conservé.':action==='send-now'?'Message accepté par Gmail.':action==='save'?'Brouillon enregistré. Envoi en pause.':action==='cancel'?'Message annulé.':
       ready?'Envoi programmé au prochain créneau autorisé.':'Message validé. Envoi en attente de reprise.');
  }
  function composeMessage(m:Data,compose:string){
    void a.act(async()=>{
      const result=await api('/messages/draft','POST',{supplier_id:m.supplier_id,compose,thread:m.gmail_thread,message_id:m.gmail_id});
      setSendAt('');setPendingDraft(null);setAutoSaveError('');setSaveStatus('');
      setEdit({...m,...result.draft,conversation:m.gmail_thread,files:result.files,originals:result.originals});
      r.refresh();switchTab('drafts');setQuery('');
    });
  }
  function changeFile(action:string,file?:File,id?:string){
    if(!edit||saving.current||a.busy)return;
    void a.act(async()=>{
      if(file&&(!file.size||file.size>1048576))throw new Error('Choisissez un fichier non vide de 1 Mio maximum.');
      const payload=file?{name:file.name,data:await fileBase64(file)}:{file_id:id};
      const {version,files}=await api('/messages/attachment','POST',{action,id:edit.id,version:edit.updated_at,...payload});
      setEdit(current=>current?.id===edit.id?{...current,updated_at:version,files}:current);
    });
  }
  function manageFollowup(message:Data,action:string,when?:string){
    if(action==='abandon'&&!confirm(`Abandonner le suivi de ${message.supplier} ?`))return;
    void a.act(async()=>{
      const date=when?new Date(when):null;
      if(action==='postpone'&&(!date||!Number.isFinite(+date)||localInput(date)!==when))throw new Error('Choisissez une date et une heure valides.');
      await api('/messages/followup','PATCH',{id:message.id,version:message.updated_at,action,scheduled_at:date?.toISOString()});
      setPostpone(null);r.refresh();
    },action==='abandon'?'Suivi abandonné.':'Relance reportée.');
  }
  function organize(action:string,ids:string[]){
    if(action==='trash'&&!confirm(`Placer ${ids.length===1?'ce message':`${ids.length} messages`} dans la corbeille ?`))return;
    void a.act(async()=>{
      const {updated,failed}=await api('/messages/organize','POST',{action,ids});
      setSelected(failed);
      if(updated.length===list?.length&&page>0)setPage(page-1);
      r.refresh();
      if(failed.length)throw new Error(`${updated.length} message(s) traité(s), ${failed.length} en échec. Vérifiez Gmail et les messages sélectionnés.`);
    },'Classement enregistré.');
  }
  const list=data?.list;
  const counts=data?.counts;
  return <>
    <PageHead title="Messagerie" subtitle="Retrouvez les échanges fournisseurs. Les rapports et tests sont dans Internes." actions={<>
      <button className="btn" disabled={isDemo||a.busy} onClick={()=>void a.act(async()=>{
        await syncGmail(()=>{r.refresh();sync.refresh();});
      },'Synchronisation terminée.')}><RefreshCw size={16}/> Synchroniser</button>
      <button className="btn" onClick={()=>navigate('/parametres?section=gmail')}>Paramètres Gmail</button>
    </>}/>
    <Feedback error={r.error||a.error} notice={a.notice}/>
    {!isDemo&&inbound&&sync.data&&!sync.data.modify&&
      <p className="mail-meta">La lecture et le classement sont enregistrés dans Maison Muezza. Connectez Gmail avec les autorisations de modification pour les synchroniser.</p>}
    <div className="tabs mail-tabs">{Object.entries(tabs).map(([v,label])=><button key={v} className={v===group?'active':''} onClick={()=>switchTab(v)}>{label} <b>{counts?.[v]??'–'}</b></button>)}</div>
    <div className="toolbar">
      <Filter value={query} change={v=>{setQuery(v);setPage(0);setSelected([]);}} placeholder="Fournisseur, adresse, objet ou contenu"/>
      {query&&<button className="btn quiet" onClick={()=>{setQuery('');setPage(0);setSelected([]);}}>Effacer</button>}
      {supplier&&<button className="btn" onClick={()=>navigate('/messagerie?vue='+tab)}>Retirer le filtre fournisseur ×</button>}
      {group==='inbox'&&<button className="btn" aria-pressed={tab==='unread'} onClick={()=>switchTab(tab==='unread'?'inbox':'unread')}>Non lues · {counts?.unread??0}</button>}
      {group==='drafts'&&<div className="segmented">{[['drafts','Tous'],['review','À valider'],['queued','En file']].map(([key,label])=>
        <button key={key} className={key===tab?'active':''} onClick={()=>switchTab(key)}>{label} {counts?.[key]}</button>)}</div>}
    </div>
    <details className="record"><summary>Filtres et tri</summary>
      <div className="form-grid">
        <label className="field">Statut du fournisseur<select value={filters.status??''} onChange={event=>filter('status',event.target.value)}><option value="">Tous</option><Options values={STATUS}/></select></label>
        <label className="field">Catégorie<select value={filters.category??''} onChange={event=>filter('category',event.target.value)}><option value="">Toutes</option><Options values={CATEGORIES}/></select></label>
        <label className="field">Du<input type="date" value={filters.from??''} onChange={event=>filter('from',event.target.value)}/></label>
        <label className="field">Au<input type="date" value={filters.to??''} onChange={event=>filter('to',event.target.value)}/></label>
        <label className="field">Ordre<select value={filters.direction??(tab==='followups'?'asc':'desc')} onChange={event=>filter('direction',event.target.value)}><option value="desc">Plus récents</option><option value="asc">Plus anciens</option></select></label>
        {inbound&&tab!=='unread'&&<label className="field">Lecture<select value={filters.read??''} onChange={event=>filter('read',event.target.value)}><option value="">Tous</option><option value="read">Lus</option><option value="unread">Non lus</option></select></label>}
        {inbound&&<label className="checkbox"><input type="checkbox" checked={filters.files==='1'} onChange={event=>filter('files',event.target.checked?'1':'')}/>Avec pièce jointe</label>}
      </div>
    </details>
    {!!selected.length&&<div className="page-actions" aria-label="Actions sur les messages sélectionnés">
      <span>{selected.length} sélectionné(s)</span>
      {(tab==='archive'||tab==='trash')?
        <button className="btn" disabled={a.busy} onClick={()=>organize('restore',selected)}>Restaurer</button>:
        <button className="btn" disabled={a.busy} onClick={()=>organize('archive',selected)}>Archiver</button>}
      {tab!=='trash'&&<button className="btn" disabled={a.busy} onClick={()=>organize('trash',selected)}>Mettre à la corbeille</button>}
      <button className="btn" disabled={a.busy} onClick={()=>organize(tab==='starred'?'unstar':'star',selected)}>{tab==='starred'?'Retirer des favoris':'Ajouter aux favoris'}</button>
    </div>}
    {(supplier||query)&&<small>Les compteurs indiquent les totaux avant filtrage.</small>}
    {d&&<p className="mail-meta">{!d.connected?'Gmail déconnecté. Contactez l’administrateur.':
      tab==='sent'?`${counts.sent} e-mails envoyés · ${counts.today} aujourd’hui (Paris) · ${counts.sent_manual} immédiats · ${counts.sent_scheduled} programmés · ${counts.sent_automatic} automatiques`:
      inbound?'Dernière vérification Gmail · '+formatDate(d.gmail_checked_at,true):
      tab==='scheduled'?'L’envoi est traité au premier passage Gmail après l’heure choisie, selon la suspension, les quotas et les contrôles du fournisseur.':
      tab==='followups'?'La boîte Gmail est vérifiée avant tout envoi de relance.':
      group==='drafts'?(ready?'Les messages en file partent automatiquement selon les horaires et plafonds. Modifier suspend l’envoi.':
        'Envois automatiques suspendus. Les messages validés restent en attente.') : ''}</p>}
    {!data?<Loading/>:!list?.length?<div className="panel"><Empty icon={<Mail size={22}/>}>Aucun message dans cette vue.</Empty></div>:
      <div className="stack">{list.map((m:Data)=><Section key={m.id||m.gmail_id} title={m.subject||'Sans objet'}
        action={<Badge tone={statusTone(m.status)}>{(m.classification&&!m.reviewed?'Non lu · ':'')+(m.classification||(m.held?'En pause':
          m.status==='approved'&&m.dispatch_mode==='scheduled'?'Programmé':m.status==='approved'||m.status==='draft'&&automatic(m)?(ready?'Programmé':'En attente'):statuses[m.status]||m.status))}</Badge>}>
        <div className="padded stack"><small>{m.supplier||'Maison Muezza'} · {m.recipient||m.sender} · {formatDate(m.received_at||m.sent_at||m.created_at,true)}</small>
          {!inbound&&m.recipients&&<small className="message-body">{recipientSummary(storedRecipients(m))}</small>}
          {tab==='followups'&&<small>Dernier envoi {formatDate(m.last_contact,true)} · {m.business_wait} j ouvré(s) sans réponse · {m.followups_sent} relance(s) envoyée(s)
            {' · '}Pertinence {m.supplier_score}/100 · Confiance {m.supplier_confidence}/100
            {Date.parse(m.scheduled_at)>Date.now()&&` · Échéance ${formatDate(m.scheduled_at,true)} (Paris)`}</small>}
          {inbound&&<label className="checkbox"><input type="checkbox" checked={selected.includes(m.gmail_id)}
            disabled={a.busy||selected.length>=8&&!selected.includes(m.gmail_id)} onChange={event=>setSelected(items=>
              event.target.checked?[...items,m.gmail_id]:items.filter(id=>id!==m.gmail_id))}/>Sélectionner {m.subject||'ce message'}</label>}
          {drafting?<p className="message-body draft-preview">{m.body}</p>:<details className="record"><summary>Lire le message</summary>
            <MailPreview body={m.body} id={inbound&&!isDemo?m.gmail_id:undefined}/>
          </details>}
          {drafting&&m.dispatch_mode==='scheduled'&&m.status==='approved'&&<small>Programmé le {formatDate(m.scheduled_at,true)} (Paris)</small>}
          {m.gmail_id&&data.files?.filter((file:Data)=>file.message_id===m.gmail_id).map((file:Data)=>
            <GmailFile key={file.id} file={file} refresh={r.refresh}/>)}
          {m.error&&<span className="muted">{m.error}</span>}
          {drafting&&m.supplier_critical===1&&<Feedback error="Envoi bloqué par un risque critique documenté sur la fiche fournisseur."/>}
          <div className="page-actions">
            {drafting&&<>
              {manualReady&&m.supplier_critical!==1&&<button className="btn" disabled={a.busy} onClick={()=>change(m,'send-now')}>{tab==='followups'?'Relancer immédiatement':m.supplier_risk>=60?'Autoriser exceptionnellement le contact':'Envoyer maintenant'}</button>}
              {m.status==='draft'&&!automatic(m)&&m.supplier_critical!==1&&<button className="btn primary" disabled={a.busy} onClick={()=>change(m,'approve')}>Valider l’envoi</button>}
              <button className="btn" disabled={a.busy} onClick={()=>change(m,'hold')}>Modifier</button>
              {tab==='followups'?<>
                <button className="btn" disabled={a.busy} onClick={()=>setPostpone(m)}>Reporter</button>
                <button className="btn quiet" disabled={a.busy} onClick={()=>manageFollowup(m,'abandon')}>Abandonner le suivi</button>
              </>:m.dispatch_mode==='scheduled'?isAdmin&&<button className="btn quiet" disabled={a.busy} onClick={()=>change(m,'unschedule')}>Annuler la programmation</button>:
                <button className="btn quiet" disabled={a.busy} onClick={()=>change(m,'cancel')}>Annuler l’envoi</button>}
            </>}
            {m.classification&&<>
              {tab!=='trash'&&Object.entries({reply:'Répondre','reply-all':'Répondre à tous',forward:'Transférer'}).map(([mode,label])=>
                <button key={mode} className={mode==='reply'?'btn primary':'btn'} disabled={a.busy} onClick={()=>composeMessage(m,mode)}>{label}</button>)}
              {!isDemo&&<button className="btn" disabled={a.busy} onClick={()=>void a.act(async()=>{
                await api('/messages/review','POST',{id:m.gmail_id,reviewed:!m.reviewed});
                if(tab==='unread'&&!m.reviewed&&page>0&&list.length===1)setPage(page-1);
                r.refresh();
              })}>{m.reviewed?'Marquer comme non lu':'Marquer comme lu'}</button>}
            </>}
            {m.supplier_id&&<button className="btn quiet" onClick={()=>navigate('/fournisseurs/'+m.supplier_id)}>Voir la fiche</button>}
            {isAdmin&&['sending','uncertain'].includes(m.status)&&<button className="btn danger" onClick={()=>void a.act(async()=>{
              if(!confirm('Avez-vous vérifié la boîte Envoyés et souhaitez-vous clôturer sans relancer cet envoi ?'))return;
              await api('/messages/draft','PATCH',{id:m.id,action:'confirm-without-retry',authorized:true});r.refresh();
            })}>Clôturer après vérification</button>}
          </div>
        </div></Section>)}</div>}
    {(page>0||data?.more)&&<div className="page-actions pagination">
      <button className="btn" disabled={!page} onClick={()=>{setPage(page-1);setSelected([]);}}>Précédent</button> Page {page+1}
      <button className="btn" disabled={!data?.more} onClick={()=>{setPage(page+1);setSelected([]);}}>Suivant</button>
    </div>}
    {postpone&&<Modal title="Reporter la relance" close={()=>setPostpone(null)}>
      <Feedback error={a.error}/>
      <Form label="Reporter" busy={a.busy} onSubmit={form=>manageFollowup(postpone,'postpone',String(form.get('when')??''))}>
        <Field label={`Nouvelle échéance (${Intl.DateTimeFormat().resolvedOptions().timeZone})`} name="when" type="datetime-local" required/>
      </Form>
    </Modal>}
    {edit&&<Modal title="Modifier le message" close={closeEditor}>
      <Feedback error={a.error||autoSaveError}/>
      {edit.conversation&&<ThreadHistory key={edit.conversation} thread={edit.conversation}/>}
      <p className="muted">L’envoi reste en pause jusqu’à validation. La signature est automatique.</p>
      {saveStatus&&<small role="status">{saveStatus}</small>}
      <form className="form" onInput={event=>{
        const {name}=event.target as HTMLInputElement;
        if(name==='subject'||name==='body'||Object.hasOwn(recipientFields,name)){
          const form=Object.fromEntries(new FormData(event.currentTarget));
          setAutoSaveError('');
          setPendingDraft({subject:String(form.subject??''),body:String(form.body??''),recipients:formRecipients(form)});
        }
      }} onSubmit={event=>{
        event.preventDefault();
        const action=(event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')||'save';
        change(edit,action,Object.fromEntries(new FormData(event.currentTarget)));
      }}>
        <div className="form-grid">
          {Object.entries(recipientFields).map(([field,label])=><label key={field} className="field">{label}
            <input name={field} autoComplete="off" defaultValue={storedRecipients(edit)[field as keyof RecipientFields]} maxLength={1800}/>
          </label>)}
        </div>
        <small>Séparez les adresses par des virgules. Un envoi à plusieurs destinataires ou un transfert exige une validation Admin.</small>
        <Field label="Objet" name="subject" value={edit.subject} required/>
        <label className="field">Message<textarea name="body" aria-label="Message" rows={12} required maxLength={8000}
          defaultValue={d?.signature && edit.body.endsWith('\n'+d.signature)?edit.body.slice(0,-d.signature.length).trimEnd():edit.body}/></label>
        <fieldset className="record stack"><legend>Pièces jointes</legend>
          <label className="field">Joindre un fichier<input type="file" accept=".pdf,.xlsx,.csv,.png,.jpg,.jpeg,.docx,.txt"
            disabled={a.busy||saving.current} onChange={event=>{
              const file=event.target.files?.[0];event.target.value='';if(file)changeFile('add',file);
            }}/></label>
          <small>Trois fichiers maximum, 1 Mio au total.</small>
          {edit.files?.map((file:Data)=><div className="row" key={file.id}><span>{file.name} · {Math.ceil(file.size/1024)} Kio</span>
            <button type="button" className="btn" disabled={a.busy||saving.current} onClick={()=>changeFile('remove',undefined,file.id)}>Retirer {file.name}</button></div>)}
          {edit.originals?.map((file:Data)=><button type="button" className="btn" key={file.id}
            disabled={a.busy||saving.current||file.size>1048576} onClick={()=>changeFile('original',undefined,file.id)}>Joindre l’original {file.name}</button>)}
        </fieldset>
        {manualReady&&edit.supplier_risk<60&&<fieldset className="record stack">
          <legend>Programmer l’envoi</legend>
          <label className="field">Date et heure ({Intl.DateTimeFormat().resolvedOptions().timeZone})
            <input type="datetime-local" value={sendAt} onChange={event=>setSendAt(event.target.value)}/>
          </label>
          <div className="page-actions">
            <button type="button" className="btn" onClick={()=>setSendAt(businessSlot(9))}>Prochain créneau à 9 h</button>
            <button type="button" className="btn" onClick={()=>setSendAt(businessSlot(14))}>Prochain créneau à 14 h</button>
            <button type="submit" className="btn" value="schedule" disabled={a.busy||saving.current||!sendAt}>Confirmer la programmation</button>
          </div>
        </fieldset>}
        <div className="page-actions">
          <button type="submit" className="btn" value="save" disabled={a.busy||saving.current}>Enregistrer le brouillon</button>
          <button type="submit" className="btn primary" value="approve" disabled={a.busy||saving.current||edit.supplier_critical===1}>Valider l’envoi</button>
          {manualReady&&edit.supplier_critical!==1&&<button type="submit" className="btn" value="send-now" disabled={a.busy||saving.current}>{edit.supplier_risk>=60?'Autoriser exceptionnellement le contact':'Envoyer maintenant'}</button>}
        </div>
      </form>
    </Modal>}
  </>;
}

export function Settings({isDemo,isAdmin,initial}:{isDemo:boolean;isAdmin:boolean;initial:string}){
  const [tab,setTab]=useState(initial||'pilotage');
  const r=useData('/settings',!isDemo),a=useAction();
  const system=useData('/settings/system',!isDemo&&['systeme','quotas'].includes(tab));
  const sync=useData('/gmail/status',!isDemo&&tab==='gmail',30000);
  const value=isDemo?{settings:{mode:'manual',cycles:2,max_new:5,max_mail:10,signature:'Prénom - Co-founder de Maison Muezza',countries:'FR,BE,DE,IT,ES',
    sending_paused:1,automation_paused:0},configured:false,connected:false,suppression:[],allowedSources:[],audit:[]}:r.data;
  if(!value)return r.error?<Feedback error={r.error}/>:<Loading/>;
  const s=value.settings;
  const call=(path:string,body:unknown,message='')=>void a.act(async()=>{await api(path,'POST',body);r.refresh();},message);
  const gmailStatus=new URLSearchParams(location.search).get('gmail');
  return <>
    <PageHead title="Paramètres" subtitle="Pilotez les cycles, les accès Gmail et les limites de fonctionnement." actions={<>
      <button className="btn danger" disabled={isDemo||a.busy} onClick={()=>call('/settings',{action:'pause'},'Envois suspendus.')}>
        <CirclePause size={17}/> Suspendre les envois automatiques</button>
      <button className="btn" disabled={isDemo||a.busy} onClick={()=>call('/settings',{action:s.automation_paused?'resume-automation':'pause-all'})}>
        {s.automation_paused?'Reprendre les automatisations':'Suspendre les automatisations'}</button>
    </>}/>
    <Feedback error={r.error||a.error||(gmailStatus==='error'?'Autorisation Gmail refusée ou incomplète. Vérifiez le compte, les autorisations et l’URL de rappel.':'')}
      notice={a.notice||(gmailStatus==='connected'?'Gmail connecté. Effectuez un test avant d’activer les envois.':'')}/>
    <div className="tabs">{[['pilotage','Pilotage'],['gmail','Gmail et prospection'],['quotas','Quotas et fonctionnement'],['exclusions','Exclusions'],['systeme','Informations système'],['audit','Audit']].filter(([key])=>key!=='audit'||isAdmin)
      .map(([key,label])=><button className={tab===key?'active':''} key={key} onClick={()=>setTab(key)}>{label}</button>)}</div>
    {tab==='pilotage'&&<Section title="Instructions de sourcing">
      <div className="padded"><Form busy={isDemo||a.busy} onSubmit={form=>call('/settings',Object.fromEntries(form),'Instructions enregistrées.')}>
        <div className="form-grid">
          <Field label="Focus de recherche" name="focus" value={s.focus} placeholder="Caudalie, Nuxe hôtels et spas…"/>
          <Field label="Pays actifs (codes ISO séparés par des virgules)" name="countries" value={s.countries}/>
          <Field label="Prix unitaire cible indicatif (€)" name="target_price" value={s.target_price??''} type="number" step=".01" min={0}/>
          <Select label="Intervalle de recherche" name="source_minutes" value={s.source_minutes??15}>
            {[15,30,60,120,360,720,1440].map(n=><option key={n} value={n}>{n<60?n+' min':n/60+' h'}</option>)}
          </Select>
          <Select label="Intervalle de vérification Gmail" name="gmail_minutes" value={s.gmail_minutes??15}>
            {[15,30,60,120].map(n=><option key={n} value={n}>{n<60?n+' min':n/60+' h'}</option>)}
          </Select>
          <Field label="Recherches de fournisseurs par jour" name="source_limit" type="number" value={s.source_limit??300} min={1} max={1000} required/>
          <Field label="Opérations de messagerie par jour" name="gmail_limit" type="number" value={s.gmail_limit??1000} min={1} max={1000} required/>
        </div>
        <p>Signature automatique · {s.signature}</p>
      </Form></div>
    </Section>}
    {tab==='pilotage'&&<div className="spaced"><Section title="Qualification pour la prospection">
      <div className="padded"><Form busy={isDemo||!isAdmin||a.busy} onSubmit={form=>call('/settings',{action:'qualification',threshold:form.get('threshold')})}>
        <Field label="Score commercial minimum sur 100 pour un premier contact automatique" name="threshold" type="number" min={35} max={100} value={Math.max(35,s.opportunity_threshold??35)} required/>
      </Form></div>
    </Section></div>}
    {tab==='gmail'&&<div className="split">
      <Section title="Compte Maison Muezza" action={<Badge tone={value.connected?'green':'neutral'}>{value.connected?'Connecté':'Déconnecté'}</Badge>}>
        <div className="padded stack"><strong>Compte Gmail autorisé</strong>
          <p className="muted">{value.configured?'Identifiants OAuth configurés.':'Identifiants OAuth à renseigner dans les secrets du Worker.'}</p>
          <p className="muted">Test vérifié le {formatDate(s.gmail_test_at,true)} · Dernière synchronisation réussie le {formatDate(sync.data?.last_success,true)}.</p>
          {sync.data&&<>
            <p>{sync.data.synchronized} messages fournisseurs synchronisés</p>
            <p>{sync.data.connected?(sync.data.modify?'Autorisations Gmail pour lire, envoyer et modifier l’état de lecture.':'Autorisations existantes pour lire et envoyer. Reconnectez Gmail pour modifier l’état de lecture.'):'Aucun compte Gmail disponible.'}</p>
            {sync.data.last_error&&<p>Dernière erreur de synchronisation le {formatDate(sync.data.last_error_at,true)} · {sync.data.last_error}</p>}
          </>}
          <Feedback error={sync.error||sync.data?.connection_error}/>
          <div className="page-actions">
            <button className="btn primary" disabled={!value.configured||!isAdmin||isDemo||a.busy} onClick={()=>void a.act(async()=>{
              const result=await api('/gmail/connect','POST',{});location.assign(result.url);
            })}>{value.connected?'Reconnecter Gmail':'Connecter Gmail'}</button>
            <button className="btn" disabled={!value.connected||isDemo||a.busy} onClick={()=>void a.act(()=>syncGmail(sync.refresh),'Synchronisation terminée.')}>Synchroniser maintenant</button>
            <button className="btn" disabled={s.simulation||!value.connected||!value.testRecipientConfigured||!isAdmin||a.busy} onClick={()=>void a.act(async()=>{
              if(!confirm('Envoyer un message à l’adresse de test configurée côté serveur ?'))return;
              const result=await api('/gmail/test','POST',{authorized:true});r.refresh();
              if(!result?.sent)throw new Error('Envoi de test non confirmé.');
            },'Test Gmail vérifié.')}>Test d’envoi</button>
            <button className="btn danger" disabled={!value.connected||!isAdmin||a.busy} onClick={()=>void a.act(async()=>{
              const result=await api('/gmail/disconnect','POST',{});r.refresh();sync.refresh();
              if(!result.revoked)throw new Error('Connexion locale supprimée. Révoquez aussi l’accès dans votre compte Google.');
            },'Gmail déconnecté.')}>Déconnecter</button>
          </div>
        </div>
      </Section>
      <Section title="Mode de prospection" action={<Badge tone={s.sending_paused?'gold':'green'}>{s.sending_paused?'Envois suspendus':'Envois actifs'}</Badge>}>
        <div className="padded stack">
          {s.send_fault&&<Feedback error={s.send_fault}/>}
          {s.send_fault&&<button className="btn" disabled={!isAdmin||a.busy} onClick={()=>call('/settings',{action:'clear-fault'})}>Lever l’incident vérifié</button>}
          <Form busy={isDemo||!isAdmin||a.busy} onSubmit={form=>call('/settings',{action:'mode',mode:form.get('mode'),authorized:form.has('authorized')})}>
            <Select label="Mode" name="mode" value={s.mode}><option value="manual">Manuel · brouillons</option>
              <option value="review">Semi-automatique · validation</option><option value="automatic">Automatique · fournisseurs autorisés</option></Select>
            <label className="checkbox"><input type="checkbox" name="authorized"/> J’autorise explicitement les envois de Maison Muezza dans les limites configurées.</label>
          </Form>
          <button className="btn" disabled={!isAdmin||isDemo||a.busy} onClick={()=>call('/settings',{action:'report-mail',enabled:!s.report_mail})}>
            {s.report_mail?'Désactiver les rapports Gmail':'Activer les rapports Gmail internes'}</button>
        </div>
      </Section>
    </div>}
    {tab==='gmail'&&<div className="spaced"><Section title="Relances fournisseurs"><div className="padded">
      <Form busy={isDemo||!isAdmin||a.busy} onSubmit={form=>call('/settings',{action:'followups',first_days:form.get('first_days'),
        second_days:form.get('second_days'),automatic:form.has('automatic'),notifications:form.has('notifications')},'Préférences de relance enregistrées.')}>
        <div className="form-grid">
          <Field label="Jours ouvrés avant la première relance" name="first_days" type="number" min={1} max={30} value={s.followup_first_days??3} required/>
          <Field label="Jours ouvrés après l’envoi de la première relance" name="second_days" type="number" min={1} max={30} value={s.followup_second_days??7} required/>
        </div>
        <label className="checkbox"><input name="automatic" type="checkbox" defaultChecked={!!s.followup_auto}/> Envoyer les relances en mode automatique</label>
        <label className="checkbox"><input name="notifications" type="checkbox" defaultChecked={s.followup_notifications!==0}/> Notifier les nouvelles suggestions de relance</label>
      </Form>
    </div></Section></div>}
    {tab==='quotas'&&<>
      <Section title="Quotas internes configurables" action={<Badge tone={s.automation_paused?'neutral':'green'}>{s.automation_paused?'Automatisation suspendue':'Automatisation planifiée'}</Badge>}>
        <QuotaCards quotas={isDemo?demoQuota:value.quota}/>
      </Section>
      <div className="split spaced">
        <Section title="Limites des services"><div className="padded stack">
          <strong><BudgetStatus demo={isDemo}/></strong>
          {system.data&&<p>Sourcing · plafond configuré de {system.data.capacity.sourceLimit} requêtes par jour, jusqu’à {system.data.capacity.productiveSourceRequests} requêtes sur {system.data.capacity.sourceSlots} créneaux hors repli. Les tentatives de repli restent comprises dans le plafond.</p>}
          {system.data&&<p>Envois · au plus {system.data.capacity.sendsPerLocalWindow} créneaux utilisables sur une fenêtre locale de huit heures, selon le mode et le plafond actifs.</p>}
          <p>Workers Free · 100 000 requêtes dynamiques par jour. D1 Free · 5 millions de lignes lues et 100 000 lignes écrites par jour.</p>
          <p>Gmail API · 15 000 unités de quota par minute et par utilisateur. Les limites d’envoi de la boîte Gmail s’appliquent séparément.</p>
          <p>Annuaire des Entreprises · {value.registry?'activé':'désactivé'}. Domaines autorisés · {value.allowedSources.join(', ')||'aucun domaine ajouté'}.</p>
        </div></Section>
        <Section title="Progression des envois"><div className="padded stack">
          <button className="btn" disabled={isDemo||!isAdmin||a.busy} onClick={()=>call('/settings',{action:'simulation',enabled:!s.simulation})}>
            {s.simulation?'Quitter la simulation':'Activer la simulation sans envoi'}
          </button>
          <p className="muted">Vérifiez les incidents, les rejets et les oppositions avant de passer au palier suivant. Les données de placement en spam sont indisponibles.</p>
          <Form busy={isDemo||!isAdmin||a.busy} onSubmit={form=>call('/settings',{action:'outreach-limits',...Object.fromEntries(form),authorized:form.has('authorized')})}>
            <Select name="tier" label="Palier" value={s.outreach_tier??0}>
              {['5 / 10','10 / 20','20 / 40','30 / 60','50 / 100'].map((limits,i)=><option key={i} value={i} disabled={i>(s.outreach_tier??0)+1}>{limits}</option>)}
            </Select>
            <Field label="Nouveaux contacts par jour" name="outreach_new" type="number" min={1} max={50} value={s.outreach_new??s.max_new} required/>
            <Field label="Destinataires par jour" name="outreach_mail" type="number" min={1} max={100} value={s.outreach_mail??s.max_mail} required/>
            <label className="checkbox"><input type="checkbox" name="authorized"/> J’ai vérifié les indicateurs disponibles et je valide cette augmentation.</label>
          </Form>
        </div></Section>
      </div>
    </>}
    {tab==='systeme'&&<Section title="Informations système">
      {isDemo?<Empty>Disponibles sur une instance connectée à sa base D1.</Empty>:system.error?<Feedback error={system.error}/>:!system.data?<Loading/>:
        <div className="padded stack">
          <div className="action-list">
            <div><span>Version Worker</span><strong>{system.data.version||'Non renseignée'}</strong></div>
            <div><span>Commit Git</span><strong>{system.data.commit||'Non associé'}</strong></div>
            <div><span>Dernier déploiement attesté</span><strong>{system.data.deployedAt?formatDate(system.data.deployedAt,true):'Non attesté'}</strong></div>
            <div><span>Création de la version Worker</span><strong>{formatDate(system.data.uploadedAt,true)}</strong></div>
            <div><span>Schéma D1</span><strong>{system.data.schema||'Historique indisponible'}</strong></div>
            <div><span>Migrations attendues</span><strong>{system.data.pending.length?system.data.pending.join(', '):'Toutes appliquées'}</strong></div>
            <div><span>Tâches automatiques</span><strong>{system.data.automationPaused?'En pause':'Planifiées par la configuration'}</strong></div>
            <div><span>Mode simulation</span><strong>{system.data.simulation?'Actif':'Inactif'}</strong></div>
            <div><span>Prochain sourcing prévu</span><strong>{formatDate(system.data.nextSourcing,true)}</strong></div>
            <div><span>Prochaine vérification Gmail prévue</span><strong>{formatDate(system.data.nextGmail,true)}</strong></div>
            {system.data.recent.map((task:Data)=><div key={task.kind}><span>Dernier passage · {task.kind}</span><strong>{formatDate(task.started_at,true)}</strong></div>)}
          </div>
        </div>}
    </Section>}
    {tab==='exclusions'&&<div className="split">
      <Section title="Ajouter une exclusion"><div className="padded">
        <Form busy={isDemo||a.busy} onSubmit={form=>call('/settings/suppression',Object.fromEntries(form),'Exclusion enregistrée.')}>
          <Select label="Type" name="kind"><option value="email">E-mail</option><option value="domain">Domaine</option></Select>
          <Field label="Valeur" name="value" required/><Field label="Motif" name="reason"/>
        </Form></div></Section>
      <Section title="Liste d’exclusion">{value.suppression.length?<div className="stack padded">{value.suppression.map((r:Data)=>
        <div className="record" key={r.kind+r.value}><strong>{r.value}</strong><small>{r.reason} · {formatDate(r.created_at)}</small></div>)}</div>:<Empty>Aucune exclusion.</Empty>}</Section>
    </div>}
    {tab==='audit'&&isAdmin&&<Section title="Journal d’audit">{value.audit.length?<div className="stack padded">{value.audit.map((entry:Data)=>
      <div className="record row" key={entry.id}><span>{entry.action} · {entry.actor}</span><small>{formatDate(entry.created_at,true)}</small></div>)}</div>:<Empty>Aucun événement enregistré.</Empty>}</Section>}
  </>;
}
