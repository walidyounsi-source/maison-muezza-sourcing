import { GmailFile } from './commercial';
import { useEffect, useState } from 'react';
import { CirclePause, Mail, RefreshCw } from 'lucide-react';
import { api, Badge, type Data, deliveryReady, Empty, Filter, Feedback, Field, Form, formatDate, Loading, Modal, PageHead, Section, Select, statusTone, useAction, useData } from './ui';
import {BudgetStatus,demoQuota,QuotaCards} from './quotas';

const statuses:Record<string,string>={draft:'Brouillon',approved:'Validé',sent:'Envoyé',cancelled:'Annulé',uncertain:'À vérifier',sending:'En cours'};
const tabs:Record<string,string>={inbox:'Réponses',drafts:'Brouillons',sent:'Envoyés',incidents:'Incidents',internal:'Internes'};
export function Messaging({initial,supplier,isDemo,isAdmin,navigate}:{initial:string|null;supplier:string;isDemo:boolean;isAdmin:boolean;navigate:(p:string)=>void}){
  const [tab,setTab]=useState(initial&&([...Object.keys(tabs),'unread','queued','review'].includes(initial))?initial:'drafts');
  const [edit,setEdit]=useState<Data|null>(null),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[page,setPage]=useState(0);
  useEffect(()=>{
    const timer=setTimeout(()=>setSearch(query.trim()),250);
    return ()=>clearTimeout(timer);
  },[query]);
  const group=['queued','review'].includes(tab)?'drafts':tab==='unread'?'inbox':tab;
  function switchTab(box:string){setTab(box);setPage(0);}
  const params=new URLSearchParams({box:tab,q:search,supplier,offset:String(25*page)});
  const r=useData('/messages?'+params,!isDemo,30000),a=useAction();
  const data:Data|undefined=isDemo?{list:[],counts:{}}:r.data;
  const d=data?.delivery;
  const ready=deliveryReady(d);
  const manualReady=isAdmin&&d?.connected&&d.gmail_test_at&&!d.simulation&&!d.send_fault;
  const automatic=(m:Data)=>d?.mode==='automatic'&&!m.held&&['initial','follow7','follow21'].includes(m.kind);
  function change(m:Data,action:string,fields={}){
    if(action==='cancel'&&!confirm('Annuler définitivement ce message ?'))return;
    const exceptional=m.supplier_risk>=60;
    if(action==='send-now'&&!confirm(exceptional?
      `Autoriser exceptionnellement ce message à ${m.recipient} ?\n\nRisque ${m.supplier_risk}/100\n${m.supplier_reasons.join('\n')}`:
      `Envoyer maintenant à ${m.recipient} ?`))return;
    void a.act(async()=>{
      const approval=action==='send-now'?{authorized:true,exceptional,supplier_version:m.supplier_version}:{};
      const result=await api('/messages/draft','PATCH',{id:m.id,version:m.updated_at,action,...approval,...fields}).catch(error=>{
        r.refresh();throw error;
      });
      if(action==='save'&&tab==='queued')switchTab('review');
      if(action==='send-now')switchTab('sent');
      setEdit(action==='hold'?{...m,...result.draft}:null);
      r.refresh();
    },action==='hold'?'':action==='send-now'?'Message accepté par Gmail.':action==='save'?'Brouillon enregistré. Envoi en pause.':action==='cancel'?'Message annulé.':
       ready?'Envoi programmé au prochain créneau autorisé.':'Message validé. Envoi en attente de reprise.');
  }
  const list=data?.list;
  const counts=data?.counts;
  return <>
    <PageHead title="Messagerie" subtitle="Retrouvez les échanges fournisseurs. Les rapports et tests sont dans Internes." actions={<>
      <button className="btn" disabled={isDemo||a.busy} onClick={()=>void a.act(async()=>{
        const result=await api('/gmail/sync','POST',{});r.refresh();
        if(result?.state!=='Terminé'||!d?.connected)throw new Error(result?.detail||'Synchronisation suspendue ou indisponible.');
      },'Synchronisation terminée.')}><RefreshCw size={16}/> Synchroniser</button>
      <button className="btn" onClick={()=>navigate('/parametres?section=gmail')}>Paramètres Gmail</button>
    </>}/>
    <Feedback error={r.error||a.error} notice={a.notice}/>
    <div className="tabs mail-tabs">{Object.entries(tabs).map(([v,label])=><button key={v} className={v===group?'active':''} onClick={()=>switchTab(v)}>{label} <b>{counts?.[v]??'–'}</b></button>)}</div>
    <div className="toolbar">
      <Filter value={query} change={v=>{setQuery(v);setPage(0);}} placeholder="Fournisseur, adresse ou objet"/>
      {query&&<button className="btn quiet" onClick={()=>{setQuery('');setPage(0);}}>Effacer</button>}
      {supplier&&<button className="btn" onClick={()=>navigate('/messagerie?vue='+tab)}>Retirer le filtre fournisseur ×</button>}
      {group==='inbox'&&<button className="btn" aria-pressed={tab==='unread'} onClick={()=>switchTab(tab==='unread'?'inbox':'unread')}>Non lues · {counts?.unread??0}</button>}
      {group==='drafts'&&<div className="segmented">{[['drafts','Tous'],['review','À valider'],['queued','En file']].map(([key,label])=>
        <button key={key} className={key===tab?'active':''} onClick={()=>switchTab(key)}>{label} {counts?.[key]}</button>)}</div>}
    </div>
    {(supplier||query)&&<small>Les compteurs indiquent les totaux avant filtrage.</small>}
    {d&&<p className="mail-meta">{!d.connected?'Gmail déconnecté. Contactez l’administrateur.':
      tab==='sent'?counts.sent+' e-mails fournisseurs envoyés au total · '+counts.today+' aujourd’hui (Paris)':
      group==='inbox'?'Dernière vérification Gmail · '+formatDate(d.gmail_checked_at,true):
      group==='drafts'?(ready?'Les messages en file partent automatiquement selon les horaires et plafonds. Modifier suspend l’envoi.':
        'Envois automatiques suspendus. Les messages validés restent en attente.') : ''}</p>}
    {!data?<Loading/>:!list?.length?<div className="panel"><Empty icon={<Mail size={22}/>}>Aucun message dans cette vue.</Empty></div>:
      <div className="stack">{list.map((m:Data)=><Section key={m.id||m.gmail_id} title={m.subject||'Sans objet'}
        action={<Badge tone={statusTone(m.status)}>{(m.classification&&!m.reviewed?'Non lu · ':'')+(m.classification||(m.held?'En pause':m.status==='approved'||m.status==='draft'&&automatic(m)?(ready?'Programmé':'En attente'):statuses[m.status]||m.status))}</Badge>}>
        <div className="padded stack"><small>{m.supplier||'Maison Muezza'} · {m.recipient||m.sender} · {formatDate(m.received_at||m.sent_at||m.created_at,true)}</small>
          {group==='drafts'?<p className="message-body draft-preview">{m.body}</p>:<details className="record"><summary>Lire le message</summary><p className="message-body">{m.body}</p></details>}
          {m.gmail_id&&data.files?.filter((file:Data)=>file.message_id===m.gmail_id).map((file:Data)=>
            <GmailFile key={file.id} file={file} refresh={r.refresh}/>)}
          {m.error&&<span className="muted">{m.error}</span>}
          <div className="page-actions">
            {group==='drafts'&&<>
              {manualReady&&<button className="btn" disabled={a.busy} onClick={()=>change(m,'send-now')}>{m.supplier_risk>=60?'Autoriser exceptionnellement le contact':'Envoyer maintenant'}</button>}
              {m.status==='draft'&&!automatic(m)&&<button className="btn primary" disabled={a.busy} onClick={()=>change(m,'approve')}>Valider l’envoi</button>}
              <button className="btn" disabled={a.busy} onClick={()=>change(m,'hold')}>Modifier</button>
              <button className="btn quiet" disabled={a.busy} onClick={()=>change(m,'cancel')}>Annuler l’envoi</button>
            </>}
            {m.classification&&<>
              <button className="btn primary" disabled={a.busy} onClick={()=>void a.act(async()=>{
                const result=await api('/messages/draft','POST',{supplier_id:m.supplier_id,reply:true,thread:m.gmail_thread});
                setEdit({...m,...result.draft});r.refresh();switchTab('drafts');setQuery('');
              })}>Répondre</button>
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
      <button className="btn" disabled={!page} onClick={()=>setPage(page-1)}>Précédent</button> Page {page+1}
      <button className="btn" disabled={!data?.more} onClick={()=>setPage(page+1)}>Suivant</button>
    </div>}
    {edit&&<Modal title="Modifier le message"  close={()=>setEdit(null)}>
      <Feedback error={a.error}/>
      <p>À {edit.recipient}</p>
      <p className="muted">L’envoi reste en pause jusqu’à validation. La signature est automatique.</p>
      <form className="form" onSubmit={event=>{
        event.preventDefault();
        const action=(event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')||'save';
        change(edit,action,Object.fromEntries(new FormData(event.currentTarget)));
      }}>
        <Field label="Objet" name="subject" value={edit.subject} required/>
        <label className="field">Message<textarea name="body" rows={12} required maxLength={8000}
          defaultValue={d?.signature && edit.body.endsWith('\n'+d.signature)?edit.body.slice(0,-d.signature.length).trimEnd():edit.body}/></label>
        <div className="page-actions">
          <button type="submit" className="btn" value="save" disabled={a.busy}>Enregistrer le brouillon</button>
          <button type="submit" className="btn primary" value="approve" disabled={a.busy}>Valider l’envoi</button>
          {manualReady&&<button type="submit" className="btn" value="send-now" disabled={a.busy}>{edit.supplier_risk>=60?'Autoriser exceptionnellement le contact':'Envoyer maintenant'}</button>}
        </div>
      </form>
    </Modal>}
  </>;
}

export function Settings({isDemo,isAdmin,initial}:{isDemo:boolean;isAdmin:boolean;initial:string}){
  const [tab,setTab]=useState(initial||'pilotage');
  const r=useData('/settings',!isDemo),a=useAction();
  const system=useData('/settings/system',!isDemo&&['systeme','quotas'].includes(tab));
  const value=isDemo?{settings:{mode:'manual',cycles:2,max_new:5,max_mail:10,signature:'Prénom - Co-founder de Maison Muezza',countries:'FR,BE,DE,IT,ES',
    sending_paused:1,automation_paused:0},configured:false,connected:false,suppression:[],allowedSources:[],audit:[]}:r.data;
  if(!value)return r.error?<Feedback error={r.error}/>:<Loading/>;
  const s=value.settings;
  const call=(path:string,body:unknown,message='')=>void a.act(async()=>{await api(path,'POST',body);r.refresh();},message);
  const gmailStatus=new URLSearchParams(location.search).get('gmail');
  return <>
    <PageHead title="Paramètres" subtitle="Pilotez les cycles, les accès Gmail et les limites de fonctionnement." actions={<>
      <button className="btn danger" disabled={isDemo||a.busy} onClick={()=>call('/settings',{action:'pause'},'Envois suspendus.')}>
        <CirclePause size={17}/> Suspendre les envois</button>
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
          <p className="muted">Test vérifié : {formatDate(s.gmail_test_at,true)} · Dernière synchronisation : {formatDate(s.gmail_checked_at,true)}</p>
          <div className="page-actions">
            <button className="btn primary" disabled={!value.configured||!isAdmin||isDemo||a.busy} onClick={()=>void a.act(async()=>{
              const result=await api('/gmail/connect','POST',{});location.assign(result.url);
            })}>Connecter Gmail</button>
            <button className="btn" disabled={s.simulation||!value.connected||!value.testRecipientConfigured||!isAdmin||a.busy} onClick={()=>void a.act(async()=>{
              if(!confirm('Envoyer un message à l’adresse de test configurée côté serveur ?'))return;
              const result=await api('/gmail/test','POST',{authorized:true});r.refresh();
              if(!result?.sent)throw new Error('Envoi de test non confirmé.');
            },'Test Gmail vérifié.')}>Test d’envoi</button>
            <button className="btn danger" disabled={!value.connected||!isAdmin||a.busy} onClick={()=>void a.act(async()=>{
              const result=await api('/gmail/disconnect','POST',{});r.refresh();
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
            <Field label="Total des envois par jour" name="outreach_mail" type="number" min={1} max={100} value={s.outreach_mail??s.max_mail} required/>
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
