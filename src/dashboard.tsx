import { ArrowRight, ArrowUpRight, Building2, CircleCheck, Clock3, Gem, Mail, Play, Radar, Sparkles, Target, TriangleAlert, UsersRound } from 'lucide-react';
import {BudgetStatus,demoQuota,QuotaCards} from './quotas';
import { demo } from './demo';
import { api, Badge, country, Empty, Feedback, formatDate, Loading, More, Section, statusTone, useAction, useData } from './ui';

export default function Dashboard({isDemo,navigate,openSearch}:{isDemo:boolean;navigate:(path:string)=>void;openSearch:()=>void}){
  const {data,error,refresh}=useData('/dashboard',!isDemo);
  const action=useAction();
  const view=isDemo?demo:data;
  if(!view)return error?<Feedback error={error}/>:<Loading/>;
  const {settings,metrics:m,runs,quota,recent}=view;
  const cards=[
    {label:'Fournisseurs',value:m.total,icon:Building2,detail:m.today?'+'+m.today+' aujourd’hui':'Total dans le CRM',href:'/fournisseurs'},
    {label:'Qualifiés',value:m.qualified,icon:CircleCheck,detail:m.to_contact+' à contacter',href:'/fournisseurs?status=Qualifié'},
    {label:'Réponses reçues',value:m.replied,icon:Mail,detail:(m.contacted?Math.round(m.replied/m.contacted*100):0)+' % de taux de réponse',href:'/messagerie'},
    {label:'Opportunités',value:m.opportunities,icon:Gem,detail:m.partners+' partenaire(s) stratégique(s)',href:'/hidden-gems'},
  ];
  return <>
    <div className="page-head dashboard-head">
      <div><p className="date-line">{new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Paris'}).format(new Date())}</p>
        <h1>Vue d’ensemble</h1><p>Votre espace de sourcing et de suivi fournisseurs.</p></div>
      <div className="page-actions">
        <button className="btn primary" disabled={action.busy} onClick={()=>{
          void action.act(async()=>{if(isDemo){openSearch();return;}const r=await api('/sourcing/run','POST',{});refresh();if(r?.detail)navigate('/sourcing');});
        }}><Play size={15}/> Lancer une recherche</button>
      </div>
    </div>
    <Feedback error={error||action.error}/>
    <section className="hero">
      <div className="hero-content">
        <span className="hero-label"><span/> {settings.automation_paused?'Robot suspendu':isDemo?'Robot de sourcing':'Robot de sourcing actif'}</span>
        <h2>Le sourcing selon<br/>Maison Muezza.</h2>
        <p>Recherchez des fournisseurs cosmétiques et suivez vos opportunités depuis un seul espace.</p>
        <button className="hero-link" onClick={()=>navigate('/sourcing')}>Piloter le sourcing <ArrowRight size={15}/></button>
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
      <Section title="Fournisseurs récents" action={<More href="/fournisseurs" navigate={navigate}>Voir tous</More>}>
        {!recent.length?<Empty icon={<UsersRound size={20}/>}>Les fournisseurs découverts ou importés apparaîtront ici.</Empty>:
          <div className="recent-list">{recent.map((supplier:{id:string;name:string;category:string;country:string;status:string},i:number)=>
            <button key={supplier.id} className="recent-row" onClick={()=>navigate(isDemo?'/fournisseurs':'/fournisseurs/'+supplier.id)}>
              <span className={'avatar a'+i%4}>{supplier.name.split(/\s/).slice(0,2).map(s=>s[0]).join('')}</span>
              <span className="recent-name"><strong>{supplier.name}</strong><small>{country(supplier.country)} · {supplier.category||'Catégorie à vérifier'}</small></span>
              <Badge tone={statusTone(supplier.status)}>{supplier.status}</Badge>
            </button>)}</div>}
      </Section>
      <Section title="Activité du robot" action={<Badge tone={settings.automation_paused?'neutral':'green'}><span className="dot"/> {settings.automation_paused?'En pause':'Planifié'}</Badge>}>
        <div className="activity">
          <div><span className="activity-icon"><Clock3 size={16}/></span><span><strong>Prochaine recherche</strong><small>{formatDate(view.next,true)}</small></span></div>
          <div><span className="activity-icon"><Radar size={16}/></span><span><strong>Dernière recherche réussie</strong><small>{formatDate(view.lastSuccess?.finished_at,true)}</small></span></div>
          <div><span className="activity-icon"><Mail size={16}/></span><span><strong>Prochaine vérification Gmail</strong><small>{isDemo?'Démonstration':view.connected?formatDate(data?.nextGmail,true):'Gmail déconnecté'}</small></span></div>
          <div><span className="activity-icon"><Target size={16}/></span><span><strong>Cycles de sourcing</strong><small>{isDemo?96:1440/settings.source_minutes} par jour · 7 j / 7</small></span></div>
        </div>
      </Section>
      <Section title="À suivre" action={<More href="/messagerie" navigate={navigate}>Messagerie</More>}>
        <div className="action-list">
          {[['Brouillons à relire',m.drafts],['Réponses à analyser',m.review],['Relances préparées',m.followups],['Catalogues',m.catalogues],['Nouveaux fournisseurs sur 7 jours',m.week],['E-mails envoyés',m.sent]].map(([label,value])=>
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
