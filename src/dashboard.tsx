import { useState } from 'react';
import { SupplierForm } from './suppliers';
import { ArrowRight, ArrowUpRight, Send, FilePenLine, Plus, Clock3, Mail, Radar, Sparkles, Target, TriangleAlert, UsersRound } from 'lucide-react';
import {BudgetStatus,demoQuota,QuotaCards} from './quotas';
import { demo } from './demo';
import { Badge, country, deliveryReady, Empty, Modal, Feedback, formatDate, Loading, More, Section, statusTone, useData } from './ui';

export default function Dashboard({isDemo,navigate}:{isDemo:boolean;navigate:(path:string)=>void}){
  const [adding,setAdding]=useState(false);
  const {data,error}=useData('/dashboard',!isDemo,30000);
  const view=isDemo?demo:data;
  if(!view)return error?<Feedback error={error}/>:<Loading/>;
  const {settings,metrics:m,runs,quota,recent}=view;
  const c=view.counts;
  const ready=deliveryReady({...settings,connected:view.connected});
  const cards=[
    {label:'E-mails envoyés',value:c.sent,icon:Send,detail:c.today+' aujourd’hui · hors tests et rapports',href:'/messagerie?vue=sent'},
    {label:'Réponses non lues',value:c.unread,icon:Mail,detail:c.inbox+' messages reçus',href:'/messagerie?vue='+(c.unread?'unread':'inbox')},
    {label:'À valider',value:c.review,icon:FilePenLine,detail:c.review?'Relire ou modifier':'Tout est à jour',href:'/messagerie?vue=review'},
    {label:'En file',value:c.queued,icon:Clock3,detail:ready?'Départ automatique':'Envois suspendus',href:'/messagerie?vue=queued'},
  ];
  return <>
    <div className="page-head dashboard-head">
      <div><p className="date-line">{new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Paris'}).format(new Date())}</p>
        <h1>Vue d’ensemble</h1></div>
      <button className="btn primary" disabled={isDemo} onClick={()=>setAdding(true)}><Plus size={16}/> Ajouter un fournisseur</button>
    </div>
    {adding&&<Modal title="Ajouter un fournisseur" close={()=>setAdding(false)}><SupplierForm done={id=>navigate('/fournisseurs/'+id)}/></Modal>}
    <Feedback error={error}/>
    <section className="hero daily">
      <div className="hero-content">
        <span className="hero-label"><span/> {settings.automation_paused?'Recherche suspendue':'Recherche planifiée'} · {ready?settings.mode==='automatic'?'Envoi automatique':'Envoi après validation':'Envois suspendus'}</span>
        <h2>{c.unread?'Réponses à lire':c.review?'Brouillons à valider':m.uncertain?'Envois à vérifier':!ready?'Envois en pause':'Messagerie à jour'}</h2>
        <p>{c.unread?'Consultez les demandes des fournisseurs et leurs pièces jointes.':c.review?'Vérifiez les messages avant leur départ.':m.uncertain?'Vérifiez les messages dont l’envoi reste incertain.':!ready?'Consultez les réglages Gmail et les pauses d’envoi.':'Aucune réponse à lire ni aucun brouillon à valider.'}</p>
        <button className="hero-link" onClick={()=>navigate(c.unread?'/messagerie?vue=unread':c.review?'/messagerie?vue=review':m.uncertain?'/messagerie?vue=incidents':!ready?'/parametres?section=gmail':'/messagerie')}>
          {!ready&&!c.unread&&!c.review&&!m.uncertain?'Voir les réglages':'Ouvrir la messagerie'} <ArrowRight size={15}/></button>
      </div>
    </section>
    <div className="stats">
      {cards.map(({label,value,icon:Icon,detail,href})=><button key={label} className="stat panel" onClick={()=>navigate(href)}>
        <span className="stat-top"><span className="metric-icon"><Icon size={17}/></span><ArrowUpRight size={15} className="stat-arrow"/></span>
        <span className="stat-label">{label}</span><strong>{value}</strong><span className="stat-detail">{detail}</span>
      </button>)}
    </div>
    {!isDemo&&<Section title="Activité aujourd’hui" action={<Badge>{m.sources_ready} sources disponibles · {m.sources_paused} suspendues ou en attente</Badge>}>
      <div className="padded daily-metrics">
        {[
          ['Découverts',m.today],['Fournisseurs à fort potentiel',m.high_potential],['Premiers contacts',m.contacted_period],
          ['Relances effectuées',m.followups_today],['Fournisseurs ayant répondu',m.replied_period],
          ['Réponses positives',m.positive_today],['Catalogues reçus',m.catalogues_today],['Devis reçus',m.quotes_today],
        ].map(([label,value])=><div key={label}><strong>{value}</strong><small>{label}</small></div>)}
      </div>
      <details className="padded"><summary>Comment lire les résultats</summary>
        <p>Une source est un annuaire, un site ou un flux consulté. Une piste est un indice à explorer. Un fournisseur est une entreprise identifiée. Une fiche qualifiée a franchi la revue de son statut. Une opportunité est un lot ou un partenariat enregistré.</p>
      </details>
    </Section>}
    <div className="dashboard-grid">
      <Section title={"Fournisseurs récents · "+m.total} action={<More href="/fournisseurs" navigate={navigate}>Voir tous</More>}>
        {!recent.length?<Empty icon={<UsersRound size={20}/>}>Les fournisseurs découverts ou importés apparaîtront ici.</Empty>:
          <div className="recent-list">{recent.map((supplier:{id:string;name:string;category:string;country:string;status:string},i:number)=>
            <button key={supplier.id} className="recent-row" onClick={()=>navigate(isDemo?'/fournisseurs':'/fournisseurs/'+supplier.id)}>
              <span className={'avatar a'+i%4}>{supplier.name.split(/\s/).slice(0,2).map(s=>s[0]).join('')}</span>
              <span className="recent-name"><strong>{supplier.name}</strong><small>{country(supplier.country)} · {supplier.category||'Catégorie à vérifier'}</small></span>
              <Badge tone={statusTone(supplier.status)}>{supplier.status}</Badge>
            </button>)}</div>}
      </Section>
      <Section title="Suivi automatique" action={<Badge tone={settings.automation_paused?'neutral':'green'}><span className="dot"/> {settings.automation_paused?'En pause':'Planifié'}</Badge>}>
        <div className="activity">
          <div><span className="activity-icon"><Mail size={16}/></span><span><strong>Vérification Gmail</strong><small>{formatDate(settings.gmail_checked_at,true)}</small></span></div>
          <div><span className="activity-icon"><Clock3 size={16}/></span><span><strong>Prochaine recherche</strong><small>{formatDate(view.next,true)}</small></span></div>
          <div><span className="activity-icon"><Radar size={16}/></span><span><strong>Dernière recherche réussie</strong><small>{formatDate(view.lastSuccess?.finished_at,true)}</small></span></div>
          <div><span className="activity-icon"><Mail size={16}/></span><span><strong>Prochaine vérification Gmail</strong><small>{isDemo?'Démonstration':view.connected?formatDate(data?.nextGmail,true):'Gmail déconnecté'}</small></span></div>
          <div><span className="activity-icon"><Target size={16}/></span><span><strong>Cycles de sourcing</strong><small>{isDemo?96:data?.capacity?.sourceSlots??1440/settings.source_minutes} par jour · 7 j / 7</small></span></div>
        </div>
        <div className="quota-list">{[['Premiers contacts',c.used_initial,settings.max_new],['Tous les envois, tests et rapports inclus',c.used_total,settings.max_mail]].map(([label,used,limit])=>
          <div key={label}><div><span>{label}</span><strong>{used} / {limit}</strong></div><progress value={used} max={Number(limit)}/></div>)}
          <More href="/sourcing" navigate={navigate}>Voir les recherches</More></div>
      </Section>
      <Section title="Activité commerciale" action={<More href="/messagerie" navigate={navigate}>Messagerie</More>}>
        <div className="action-list">
          {[['Fournisseurs qualifiés',m.qualified],['Fournisseurs ayant répondu',m.replied],['Opportunités',m.opportunities],['Partenaires',m.partners],['Relances préparées',m.followups],['Catalogues',m.catalogues],['Nouveaux fournisseurs sur 7 jours',m.week]].map(([label,value])=>
            <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
        </div>
        {m.uncertain>0&&<div className="notice"><TriangleAlert size={15}/> Vérifiez les envois Gmail incertains.</div>}
      </Section>
      <Section title="Quotas internes" action={<More href="/parametres?section=quotas" navigate={navigate}>Détails</More>}>
        <QuotaCards quotas={isDemo?demoQuota:quota}/>
        <div className="padded muted"><BudgetStatus demo={isDemo}/></div>
      </Section>
    </div>
    {runs[0]?.state==='Erreur'&&<div className="notice"><Sparkles size={16}/>{runs[0].detail}</div>}
  </>;
}
