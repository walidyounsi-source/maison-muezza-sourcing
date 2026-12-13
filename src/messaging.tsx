import { useState } from 'react';
import { CirclePause, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { api, Area, Badge, type Data, Empty, Feedback, Field, Form, formatDate, Loading, Modal, PageHead, Section, Select, statusTone, useAction, useData } from './ui';

const statuses:Record<string,string>={draft:'Brouillon',approved:'Validé',sent:'Envoyé',cancelled:'Annulé',uncertain:'À vérifier',sending:'En cours'};
export function Messaging({isDemo,isAdmin,navigate}:{isDemo:boolean;isAdmin:boolean;navigate:(p:string)=>void}){
  const r=useData('/messages',!isDemo),a=useAction();
  const [tab,setTab]=useState('Brouillons'),[edit,setEdit]=useState<Data|null>(null);
  const data=isDemo?{outgoing:[],incoming:[]}:r.data;
  const tabs=['Brouillons','Envoyés','Réponses','Incidents'];
  const list=tab==='Réponses'?data?.incoming:data?.outgoing.filter((m:Data)=>
    tab==='Brouillons'?['draft','approved'].includes(m.status):tab==='Envoyés'?m.status==='sent':['uncertain','sending','cancelled'].includes(m.status));
  return <>
    <PageHead title="Messagerie" subtitle="Préparez vos demandes, validez vos messages et suivez les conversations Gmail liées au sourcing." actions={<>
      <button className="btn" disabled={isDemo||a.busy} onClick={()=>void a.act(async()=>{
        const result=await api('/gmail/sync','POST',{});r.refresh();
        if(result?.state==='Erreur')throw new Error(result.detail);
      },'Synchronisation terminée.')}><RefreshCw size={16}/> Synchroniser</button>
      <button className="btn" onClick={()=>navigate('/parametres?section=gmail')}>Paramètres Gmail</button>
    </>}/>
    <Feedback error={r.error||a.error} notice={a.notice}/>
    <div className="tabs">{tabs.map(v=><button key={v} className={v===tab?'active':''} onClick={()=>setTab(v)}>{v}</button>)}</div>
    {!data?<Loading/>:!list?.length?<div className="panel"><Empty icon={<Mail size={22}/>}>Aucun message dans cette vue.</Empty></div>:
      <div className="stack">{list.map((m:Data)=><Section key={m.id||m.gmail_id} title={m.subject||'Sans objet'}
        action={<Badge tone={statusTone(m.status)}>{m.classification||statuses[m.status]||m.status}</Badge>}>
        <div className="padded stack"><small>{m.supplier||'Maison Muezza'} · {m.recipient||m.sender} · {formatDate(m.received_at||m.created_at,true)}</small>
          <details className="record"><summary>Lire le message</summary><p className="message-body">{m.body}</p></details>
          {m.error&&<span className="muted">{m.error}</span>}
          <div className="page-actions">
            {['draft','approved'].includes(m.status)&&<button className="btn" onClick={()=>setEdit(m)}>Relire le brouillon</button>}
            {m.classification&&<>
              <button className="btn" onClick={()=>void a.act(async()=>{await api('/messages/draft','POST',{supplier_id:m.supplier_id,reply:true,thread:m.gmail_thread});r.refresh();setTab('Brouillons');},'Réponse préparée.')}>Préparer une réponse</button>
              {!m.reviewed&&<button className="btn" onClick={()=>void a.act(async()=>{await api('/messages/review','POST',{id:m.gmail_id});r.refresh();})}>Marquer comme lu</button>}
            </>}
            {isAdmin&&['sending','uncertain'].includes(m.status)&&<button className="btn danger" onClick={()=>void a.act(async()=>{
              if(!confirm('Avez-vous vérifié la boîte Envoyés et souhaitez-vous clôturer sans relancer cet envoi ?'))return;
              await api('/messages/draft','PATCH',{id:m.id,action:'confirm-without-retry',authorized:true});r.refresh();
            })}>Clôturer après vérification</button>}
          </div>
        </div></Section>)}</div>}
    {edit&&<Modal title="Relire le brouillon" close={()=>setEdit(null)}>
      <Feedback error={a.error}/>
      <Form label="Enregistrer" busy={a.busy} onSubmit={form=>void a.act(async()=>{
        await api('/messages/draft','PATCH',{id:edit.id,...Object.fromEntries(form)});r.refresh();setEdit(null);
      },'Brouillon mis à jour.')}>
        <Field label="Objet" name="subject" value={edit.subject} required/>
        <Area label="Message" name="body" value={edit.body}/>
        <Select label="Action" name="action"><option value="save">Garder en brouillon</option>
          <option value="approve">Valider pour envoi selon le mode et les plafonds</option><option value="cancel">Annuler le message</option></Select>
      </Form>
    </Modal>}
  </>;
}

export function Settings({isDemo,isAdmin,initial}:{isDemo:boolean;isAdmin:boolean;initial:string}){
  const [tab,setTab]=useState(initial||'pilotage');
  const r=useData('/settings',!isDemo),a=useAction();
  const value=isDemo?{settings:{mode:'manual',cycles:2,max_new:5,max_mail:10,signature:'L’équipe Maison Muezza',countries:'FR,BE,DE,IT,ES',
    sending_paused:1,automation_paused:0},configured:false,connected:false,suppression:[],allowedSources:[],audit:[]}:r.data;
  if(!value)return r.error?<Feedback error={r.error}/>:<Loading/>;
  const s=value.settings;
  const call=(path:string,body:unknown,message='')=>void a.act(async()=>{await api(path,'POST',body);r.refresh();},message);
  const gmailStatus=new URLSearchParams(location.search).get('gmail');
  return <>
    <PageHead title="Paramètres" subtitle="Pilotez les cycles, les accès Gmail et les limites de fonctionnement." actions={<>
      <button className="btn danger" disabled={isDemo||a.busy} onClick={()=>call('/settings',{action:'pause'},'Envois suspendus.')}>
        <CirclePause size={17}/> Suspendre les envois</button>
      <button className="btn" disabled={isDemo||a.busy} onClick={()=>call('/settings',{action:s.automation_paused?'resume-search':'pause-all'})}>
        {s.automation_paused?'Reprendre les recherches':'Suspendre les automatisations'}</button>
    </>}/>
    <Feedback error={r.error||a.error||(gmailStatus==='error'?'Autorisation Gmail refusée ou incomplète. Vérifiez le compte, les autorisations et l’URL de rappel.':'')}
      notice={a.notice||(gmailStatus==='connected'?'Gmail connecté. Effectuez un test avant d’activer les envois.':'')}/>
    <div className="tabs">{[['pilotage','Pilotage'],['gmail','Gmail et prospection'],['quotas','Quotas et fonctionnement'],['exclusions','Exclusions'],['audit','Audit']].filter(([key])=>key!=='audit'||isAdmin)
      .map(([key,label])=><button className={tab===key?'active':''} key={key} onClick={()=>setTab(key)}>{label}</button>)}</div>
    {tab==='pilotage'&&<Section title="Instructions de sourcing">
      <div className="padded"><Form busy={isDemo||a.busy} onSubmit={form=>call('/settings',Object.fromEntries(form),'Instructions enregistrées.')}>
        <div className="form-grid">
          <Field label="Focus de recherche" name="focus" value={s.focus} placeholder="Caudalie, Nuxe hôtels et spas…"/>
          <Field label="Pays actifs (codes ISO séparés par des virgules)" name="countries" value={s.countries}/>
          <Field label="Prix unitaire cible indicatif (€)" name="target_price" value={s.target_price??''} type="number" step=".01" min={0}/>
          <Select label="Cycles quotidiens" name="cycles" value={s.cycles}><option value={1}>Un cycle</option><option value={2}>Deux cycles</option></Select>
          <Field label="Nouveaux fournisseurs par jour" name="max_new" type="number" value={s.max_new} min={1} max={5} required/>
          <Field label="E-mails et relances par jour" name="max_mail" type="number" value={s.max_mail} min={1} max={10} required/>
        </div>
        <Area label="Signature" name="signature" value={s.signature}/>
      </Form></div>
    </Section>}
    {tab==='gmail'&&<div className="split">
      <Section title="Compte Maison Muezza" action={<Badge tone={value.connected?'green':'neutral'}>{value.connected?'Connecté':'Déconnecté'}</Badge>}>
        <div className="padded stack"><strong>wy.wailab@gmail.com</strong>
          <p className="muted">{value.configured?'Identifiants OAuth configurés.':'Identifiants OAuth à renseigner dans les secrets du Worker.'}</p>
          <p className="muted">Test vérifié : {formatDate(s.gmail_test_at,true)} · Dernière synchronisation : {formatDate(s.gmail_checked_at,true)}</p>
          <div className="page-actions">
            <button className="btn primary" disabled={!value.configured||!isAdmin||isDemo||a.busy} onClick={()=>void a.act(async()=>{
              const result=await api('/gmail/connect','POST',{});location.assign(result.url);
            })}>Connecter Gmail</button>
            <button className="btn" disabled={!value.connected||!value.testRecipientConfigured||!isAdmin||a.busy} onClick={()=>void a.act(async()=>{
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
    {tab==='quotas'&&<div className="split">
      <Section title="Quotas et fonctionnement" action={<Badge tone="green"><ShieldCheck size={14}/> Mode gratuit</Badge>}>
        <div className="action-list">{[['Sources HTTP','24 requêtes / jour'],['Gmail API','300 appels / jour'],['Gmail envois',s.max_mail+' / jour'],
          ['Nouveaux fournisseurs contactés',s.max_new+' / jour'],['Gmail tests','2 / jour'],['Workers Free','100 000 requêtes / jour'],
          ['D1 Free','5 M lignes lues et 100 000 écrites / jour, 5 Go par compte']].map(([label,limit])=>
          <div key={label}><span>{label}</span><strong>{limit}</strong></div>)}</div>
      </Section><Section title="Connectivité des sources"><div className="padded stack">
        <p>Annuaire des Entreprises : {value.registry?'activé':'désactivé'}.</p>
        <p>Domaines HTTPS autorisés : {value.allowedSources.join(', ')||'aucun domaine ajouté'}.</p>
        <p className="muted">Consultez le tableau de bord pour la consommation interne. Le compte Cloudflare doit rester sur Workers Free.</p>
      </div></Section>
    </div>}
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
