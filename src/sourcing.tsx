import { useState } from 'react';
import { ArrowRight, BookOpen, Globe2, Pause, Play, Plus, Radar, Search, Sparkles } from 'lucide-react';
import { demo, demoSuppliers } from './demo';
import {api,Area,Badge,country,type Data,Empty,Feedback,Field,Filter,Form,formatDate,LinkOut,Loading,Modal,PageHead,Section,Select,statusTone,useAction,useData} from './ui';

function Evidence({navigate}:{navigate:(path:string)=>void}){
  const [offset,setOffset]=useState(0),[filter,setFilter]=useState('');
  const r=useData<Data[]>('/sourcing/evidence?offset='+offset+'&q='+encodeURIComponent(filter));
  return <Section title="Sources et suivi des fournisseurs">
    <div className="stack padded">
      <Filter value={filter} change={v=>{setFilter(v);setOffset(0);}} placeholder="Nom, déstockage, site ou code pays (FR, NL…)"/>
      <Feedback error={r.error}/>
      {!r.data&&!r.error&&<Loading/>}
      {r.data?.length===0&&<Empty>Aucune source correspondante.</Empty>}
      {r.data?.slice(0,20).map(item=><div key={item.supplier_id+item.url} className="record row">
        <span><strong>{item.name} · {country(item.country)}</strong>
          <small>{item.category} · {item.status} · Source enregistrée le {formatDate(item.checked_at)}</small>
          <LinkOut href={item.url}>{new URL(item.url).hostname}</LinkOut>
          <small>{item.last_sent?'Dernier envoi le '+formatDate(item.last_sent,true):item.published?'Adresse publiée':item.contact_search==='missing'?'Adresse introuvable':item.contact_search==='pending'?'Recherche d’adresse demandée':item.contact_search==='manual'?'Fiche seule':'En qualification'}
          {item.last_reply?' · Réponse le '+formatDate(item.last_reply,true):''}</small>
        </span>
        <button className="btn" onClick={()=>navigate('/fournisseurs/'+item.supplier_id)}>Voir la fiche</button>
      </div>)}
      <div className="page-actions">
        {offset>0&&<button className="btn" onClick={()=>setOffset(offset-20)}>Précédent</button>}
        {(r.data?.length||0)>20&&<button className="btn" onClick={()=>setOffset(offset+20)}>Suivant</button>}
      </div>
    </div>
  </Section>;
}
function Lots({navigate}:{navigate:(path:string)=>void}){
  const [offset,setOffset]=useState(0),[type,setType]=useState(''),[query,setQuery]=useState('');
  const result=useData('/sourcing/lots?'+new URLSearchParams({type,q:query,offset:String(offset)}));
  const types:Record<string,string>=result.data?.types??{};
  return <Section title="Lots et stocks repérés"><div className="stack padded">
    <p>Les extraits permettent de retrouver les offres. Vérifiez le stock, la traçabilité et les conditions de revente auprès du fournisseur.</p>
    <div className="toolbar">
      <Filter value={query} change={value=>{setQuery(value);setOffset(0);}} placeholder="Lot, marque ou fournisseur"/>
      <select aria-label="Type de lot" value={type} onChange={event=>{setType(event.target.value);setOffset(0);}}>
        <option value="">Tous les types</option>{Object.entries(types).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
    </div>
    <Feedback error={result.error}/>
    {!result.data&&!result.error&&<Loading/>}
    {result.data?.items.length===0&&<Empty>Aucune piste de lot correspondante.</Empty>}
    {result.data?.items.map((item:Data)=><div className="record stack" key={item.id}>
      <div><LinkOut href={item.url}>{item.title}</LinkOut> <Badge>{item.state}</Badge></div>
      <div className="page-actions">
        {item.lot_kinds.map((kind:string)=><Badge key={kind}>{types[kind]}</Badge>)}
        <Badge tone={item.resale_signal==='restriction'?'red':'neutral'}>{item.resale_signal==='restriction'?'Restriction de revente signalée':'Revente à vérifier'}</Badge>
      </div>
      <p>{item.lot_evidence}</p>
      <small>Repéré le {formatDate(item.lot_observed_at,true)} · {item.source_url?<LinkOut href={item.source_url}>{item.source_name}</LinkOut>:'Piste manuelle'}</small>
      {item.supplier_id&&<button className="btn" onClick={()=>navigate('/fournisseurs/'+item.supplier_id)}>Voir {item.supplier}</button>}
    </div>)}
    {(offset>0||result.data?.more)&&<div className="page-actions">
      {offset>0&&<button className="btn" onClick={()=>setOffset(offset-25)}>Précédent</button>}
      {result.data?.more&&<button className="btn" onClick={()=>setOffset(offset+25)}>Suivant</button>}
    </div>}
  </div></Section>;
}
const commercialSources=[
  {name:'Destockplus · Cosmétique et beauté',url:'https://www.destockplus.com/acheter/Cosmetique-Beaute-1-10.html',description:'Lots, surplus, anciennes gammes et fins de série en France.'},
  {name:'Ankorstore',url:'https://www.ankorstore.com/',description:'Marques et grossistes B2B. Certaines offres nécessitent un compte professionnel.'},
  {name:'Cosmetic Valley',url:'https://www.cosmetic-valley.com/',description:'Fabricants, conditionneurs et distributeurs français.'},
  {name:'EquipHotel',url:'https://www.equiphotel.com/',description:'Exposants des secteurs de l’hôtellerie, du bien-être et des produits d’accueil.'},
  {name:'Cosmoprof',url:'https://www.cosmoprof.com/en/visit/exhibitors-directory/',description:'Exposants européens et internationaux du secteur cosmétique.'},
  {name:'Interencheres',url:'https://www.interencheres.com/',description:'Rechercher les ventes professionnelles et les liquidations de stocks.'},
  {name:'Nuxe',url:'https://fr.nuxe.com/',description:'Vérifier les gammes et les références avant de valider une piste fournisseur.'},
];

export function Sourcing({isDemo,isAdmin,navigate}:{isDemo:boolean;isAdmin:boolean;navigate:(p:string)=>void}){
  const r=useData('/sourcing',!isDemo,30000), a=useAction();
  const [dialog,setDialog]=useState(''),[tab,setTab]=useState('Sources'),[sourceLead,setSourceLead]=useState<Data|null>(null);
  const data=isDemo?{sources:[],leads:[],queries:[],runs:demo.runs,planned:[],registry:false}:r.data;
  if(!data)return r.error?<Feedback error={r.error}/>:<Loading/>;
  return <>
    <PageHead title="Sourcing" subtitle="Suivez les cycles, explorez de nouvelles sources et qualifiez les pistes." actions={<>
      <button className="btn" onClick={()=>navigate('/parametres')}>Instructions</button>
      {!isDemo&&<button className="btn" disabled={a.busy} onClick={()=>void a.act(async()=>{
        await api('/settings','POST',{action:data.paused?'resume-automation':'pause-all'});r.refresh();
      })}>{data.paused?<Play size={16}/>:<Pause size={16}/>} {data.paused?'Reprendre les automatisations':'Suspendre les automatisations'}</button>}
    </>}/>
    <Feedback error={r.error||a.error} notice={a.notice}/>
    {!isDemo&&<div className="notice" role="status">
      <strong>{data.paused?'Recherches et envois automatiques suspendus':data.running?'Recherche en cours…':'Recherche automatique active'}</strong>
      {data.paused&&<> · La réception Gmail continue.</>}
      {data.next&&<> · Prochain passage le {formatDate(data.next,true)} (Paris)</>}
      {data.runs[0]?.finished_at&&<div>Dernier passage · {data.runs[0].detail} · {data.runs[0].found} nouvelle(s) fiche(s)</div>}
    </div>}
    {data.registry&&tab==="Sources"&&<p className="notice">Les recherches se lancent automatiquement. Priorité à la France, avec un relais européen si une source est indisponible. Les liens ci-dessous permettent de suivre les fournisseurs et leurs échanges.</p>}
    <div className="tabs">{['Sources','Recherche manuelle','Pistes','Lots spécifiques','Requêtes','Journal'].map(v=><button key={v} onClick={()=>setTab(v)} className={v===tab?'active':''}>{v}</button>)}</div>
    {tab==='Lots spécifiques'&&(isDemo?<Empty>Les pistes de lots sont disponibles dans l’espace authentifié.</Empty>:<Lots navigate={navigate}/>)}
    {tab==='Sources'&&<Section title="Sources autorisées" action={<button className="btn" disabled={isDemo||!isAdmin} onClick={()=>{setSourceLead(null);setDialog('source');}}><Plus size={16}/> Source</button>}>
      {data.sources.length?<div className="stack padded">{data.sources.map((s:Data)=>
        <div key={s.id} className="record row"><span><strong>{s.name}</strong><small>{s.kind}{s.country?' · '+country(s.country):''} · {s.hits} pistes · {s.attempts} tentatives</small>
          <LinkOut href={s.url}>{s.url}</LinkOut><small>{s.permission}</small><small>Dernier résultat · {s.last_error||(s.last_at?'Collecte terminée':'En attente')} · {formatDate(s.last_at,true)}</small>
          {s.active&&s.available_at&&new Date(s.available_at)>new Date()&&<small>Reprise possible · {formatDate(s.available_at,true)}</small>}</span>
          <button className="btn" onClick={()=>void a.act(async()=>{await api('/sourcing/source','PATCH',{id:s.id,active:!s.active});r.refresh();})} disabled={!isAdmin||a.busy}>
            {s.active?<Pause size={15}/>:<Play size={15}/>} {s.active?'Suspendre cette source':'Activer cette source'}</button>
        </div>)}</div>:<Empty icon={<Globe2 size={22}/>}>{data.registry?'L’Annuaire des Entreprises apparaît après le premier cycle.':'Aucune source automatique autorisée. Activez le registre français ou ajoutez un domaine autorisé.'}</Empty>}
    </Section>}
    {tab==='Sources'&&!isDemo&&<Evidence key={data.runs[0]?.id} navigate={navigate}/>}
    {tab==='Recherche manuelle'&&<Section title="Sources commerciales à consulter">
      <div className="padded stack">
        <p>Recherchez d’abord Nuxe, toutes gammes confondues, puis Caudalie, Garancia, Filorga et L’Oréal. Enregistrez l’URL précise de l’offre ou du fournisseur repéré.</p>
        <div className="page-actions"><button className="btn" disabled={isDemo} onClick={()=>setDialog('lead')}><Plus size={16}/> Enregistrer une piste</button></div>
        {commercialSources.map(source=><div className="record" key={source.url}>
          <LinkOut href={source.url}>{source.name}</LinkOut><small>{source.description}</small>
        </div>)}
      </div>
    </Section>}
    {tab==='Pistes'&&<Section title="Pistes de recherche" action={<button className="btn" disabled={isDemo} onClick={()=>setDialog('lead')}><Plus size={16}/> Piste</button>}>
      {data.leads.length?<div className="stack padded">{data.leads.map((lead:Data)=>
        <div className="record row" key={lead.id}><span><LinkOut href={lead.url}>{lead.title}</LinkOut><small>{lead.excerpt}</small><Badge>{lead.state}</Badge></span>
          <div className="page-actions">
            <button className="btn" onClick={()=>void a.act(async()=>{
              const result=await api('/sourcing/lead','PATCH',{id:lead.id,action:'supplier'});navigate('/fournisseurs/'+result.id);
            })}><ArrowRight size={15}/> Ouvrir la fiche</button>
            {isAdmin&&lead.state==='À explorer'&&<button className="btn" onClick={()=>{setSourceLead(lead);setDialog('source');}}>Autoriser la source</button>}
            {lead.state==='À explorer'&&<button className="btn" onClick={()=>void a.act(async()=>{await api('/sourcing/lead','PATCH',{id:lead.id,action:'ignore'});r.refresh();})}>Écarter</button>}
          </div></div>)}</div>:<Empty icon={<Radar size={22}/>}>Ajoutez une URL professionnelle ou une recommandation fournisseur.</Empty>}
    </Section>}
    {tab==='Requêtes'&&<div className="split">
      <Section title="Recherches exécutées">{data.queries.length?<div className="stack padded">{data.queries.map((q:Data)=>
        <div className="record" key={q.id}><strong>{q.query}</strong><small>{q.language||'Source directe'} · {q.hits} piste(s) · {formatDate(q.attempted_at,true)}</small><small>{q.error}</small></div>)}</div>:<Empty>Aucune requête exécutée.</Empty>}</Section>
      <Section title="Requêtes proposées"><p className="muted padded">Les requêtes internationales sont des pistes à utiliser sur des sources qui autorisent l’automatisation.</p>
        <div className="stack padded">{data.planned.map((q:Data,i:number)=><div className="record" key={i}><strong>{q.query}</strong><small>{country(q.country)} · {q.language}</small></div>)}</div></Section>
    </div>}
    {tab==='Journal'&&<Section title="Journal des cycles">{data.runs.length?<div className="stack padded">{data.runs.map((r:Data)=>
      <div className="record row" key={r.id}><span><strong>{r.kind} · {formatDate(r.started_at,true)}</strong><small>{r.detail} · {r.found} nouveau(x)</small></span><Badge tone={statusTone(r.state)}>{r.state}</Badge></div>)}</div>:<Empty>Aucun cycle enregistré.</Empty>}</Section>}
    {dialog&&<Modal title={dialog==='source'?'Ajouter une source autorisée':'Ajouter une piste de recherche'} close={()=>setDialog('')}>
      <Feedback error={a.error}/>
      <Form busy={a.busy} onSubmit={form=>void a.act(async()=>{await api('/sourcing/'+dialog,'POST',Object.fromEntries(form));setDialog('');r.refresh();},'Enregistré.')}>
        <Field label="Intitulé" name={dialog==='source'?'name':'title'} value={dialog==='source'?sourceLead?.title:undefined} required/>
        <Field label="Adresse HTTPS" name="url" value={dialog==='source'?sourceLead?.url:undefined} type="url" required/>
        {dialog==='source'?<>
          <Select label="Connecteur" name="kind"><option value="html">Page HTML</option><option value="rss">RSS ou Atom</option><option value="sitemap">Sitemap</option><option value="directory">Flux JSON fournisseurs</option></Select>
          <Field label="Pays ciblé (code ISO facultatif)" name="country" placeholder="FR"/>
          <Field label="Conditions vérifiées ou autorisation de la source" name="permission" required/>
        </>:<Area label="Contexte ou recommandation" name="excerpt"/>}
      </Form>
    </Modal>}
  </>;
}

export function Brands({isDemo}:{isDemo:boolean}){
  const r=useData<Data[]>('/brands',!isDemo),prods=useData<Data[]>('/brands/products',!isDemo),a=useAction();
  const [query,setQuery]=useState(''),[editing,setEditing]=useState<Data|null>(null);
  const items=isDemo?['Nuxe','Caudalie','Garancia','Filorga',"L’Oréal Paris"].map((name,i)=>({name,id:name,active:1,priority:i===0?1:i===4?3:2,ranges:'',evidence:''})):r.data;
  return <>
    <PageHead title="Marques et produits" subtitle="Gérez les priorités, gammes et formats suivis par le robot." actions={<button className="btn primary" disabled={isDemo} onClick={()=>setEditing({priority:4,active:1})}><Plus size={16}/> Ajouter une marque</button>}/>
    <Feedback error={a.error||r.error}/>
    <div className="toolbar"><Filter value={query} change={setQuery} placeholder="Rechercher une marque"/></div>
    {!items?<Loading/>:<div className="panel table-wrap"><table><thead><tr><th>Marque</th><th>Priorité</th><th>Gammes et formats</th><th>Suivi</th><th/></tr></thead>
      <tbody>{items.filter(i=>i.name.toLowerCase().includes(query.toLowerCase())).map(i=><tr key={i.id}>
        <td><strong>{i.name}</strong>{i.evidence&&<small><LinkOut href={i.evidence}>Source officielle</LinkOut></small>}</td><td><Badge tone={i.priority===1?'gold':'neutral'}>{i.priority===1&&<Sparkles size={12}/>} Priorité {i.priority}</Badge></td>
        <td className="brand-ranges">{i.ranges||'Toutes les gammes'}</td><td><Badge tone={i.active?'green':'neutral'}>{i.active?'Active':'Suspendue'}</Badge></td>
        <td><button className="btn" disabled={isDemo} onClick={()=>setEditing(i)}>Modifier</button></td>
      </tr>)}</tbody></table></div>}
    <div className="spaced"><Section title="Produits découverts">
      {prods.data?.length?<div className="table-wrap"><table><thead><tr><th>Produit</th><th>Marque</th><th>Référence ou EAN</th><th>Source</th></tr></thead>
        <tbody>{prods.data.filter(p=>[p.name,p.brand,p.reference,p.ean].join(' ').toLowerCase().includes(query.toLowerCase())).map(p=>
          <tr key={p.id}><td><strong>{p.name}</strong><small>{p.category}</small></td>
          <td>{p.brand||'—'} {p.brand&&!p.tracked&&<button className="btn" onClick={()=>setEditing({name:p.brand,evidence:p.source_url,priority:4,active:1})}>Suivre</button>}</td>
          <td>{p.reference||p.ean||'—'}</td><td><LinkOut href={p.source_url}>Voir la source</LinkOut></td></tr>)}</tbody></table></div>:<Empty>Aucun produit structuré détecté dans les sources consultées.</Empty>}
    </Section></div>
    {editing&&<Modal title={editing.id?'Modifier '+editing.name:'Ajouter une marque'} close={()=>setEditing(null)}>
      <Feedback error={a.error}/><Form busy={a.busy} onSubmit={form=>void a.act(async()=>{
        await api('/brands','POST',{...Object.fromEntries(form),id:editing.id,active:form.has('active')});r.refresh();prods.refresh();setEditing(null);
      })}>
        <Field label="Marque" name="name" value={editing.name} required/>
        <Field label="Priorité (1 = maximale)" name="priority" type="number" value={editing.priority} min={1} max={4} required/>
        <Area label="Gammes (séparées par des virgules)" name="ranges" value={editing.ranges}/>
        <Field label="Source officielle HTTPS" name="evidence" value={editing.evidence} type="url"/>
        <label className="checkbox"><input type="checkbox" name="active" defaultChecked={Boolean(editing.active)}/> Inclure dans les recherches</label>
        {editing.id&&<button type="button" className="btn danger" onClick={()=>void a.act(async()=>{
          await api('/brands','DELETE',{id:editing.id});r.refresh();setEditing(null);
        })}>Supprimer la marque</button>}
      </Form>
    </Modal>}
  </>;
}

export function Reports({isDemo}:{isDemo:boolean}){
  const r=useData<Data[]>('/reports',!isDemo),a=useAction();
  const [period,setPeriod]=useState('all');
  const data=isDemo?[]:r.data;
  return <>
    <PageHead title="Rapports" subtitle="Retrouvez les résultats quotidiens et hebdomadaires de votre sourcing." actions={<button className="btn primary" disabled={isDemo||a.busy} onClick={()=>void a.act(async()=>{
      await api('/reports/run','POST',{});r.refresh();
    },'Rapport enregistré.')}><BookOpen size={16}/> Générer le rapport</button>}/>
    <Feedback error={r.error||a.error} notice={a.notice}/>
    <div className="tabs">{[['all','Tous'],['daily','Quotidiens'],['weekly','Hebdomadaires']].map(([value,label])=>
      <button key={value} onClick={()=>setPeriod(value)} className={period===value?'active':''}>{label}</button>)}</div>
    {!data?<Loading/>:data.filter(item=>period==='all'||item.period===period).length===0?<div className="panel"><Empty icon={<BookOpen size={20}/>}>Aucun rapport dans cette vue.</Empty></div>:
      <div className="stack">{data.filter(item=>period==='all'||item.period===period).map(item=><Section key={item.id} title={item.period==='daily'?'Rapport quotidien':'Rapport hebdomadaire'} action={<Badge>{formatDate(item.created_at)}</Badge>}>
        <div className="action-list">{Object.entries({Requêtes:item.payload.metrics.queries,Nouveaux:item.payload.metrics.period,
          'E-mails envoyés':item.payload.metrics.sent_period,'Fournisseurs contactés':item.payload.metrics.contacted_period,
          Réponses:item.payload.metrics.replied_period,Relances:item.payload.metrics.followups,
          Documents:item.payload.metrics.documents_period,Erreurs:item.payload.metrics.errors}).map(([label,value])=><div key={label}><span>{label}</span><strong>{String(value)}</strong></div>)}</div>
        <div className="stack padded"><p>{item.payload.recommendation}</p>
          {item.payload.leads.map((lead:Data)=><LinkOut key={lead.url} href={lead.url}>{lead.title}</LinkOut>)}
          {item.payload.gems.map((gem:Data,i:number)=><span key={i}>{gem.title} · {gem.confirmed?'Offre confirmée':'Piste'}</span>)}
          {item.payload.quota.map((entry:Data)=><small key={entry.unit}>{entry.unit==='gmail-api'?'Opérations de messagerie':'Recherches de fournisseurs'} · {Math.max(0,item.payload.limits[entry.unit]-entry.count)} restants</small>)}
          {item.payload.runs.filter((run:Data)=>run.state==='Erreur').map((run:Data,i:number)=><small key={i}>{run.detail}</small>)}
        </div>
      </Section>)}</div>}
  </>;
}

export function GlobalSearch({isDemo,navigate,close}:{isDemo:boolean;navigate:(p:string)=>void;close:()=>void}){
  const [query,setQuery]=useState('');
  const r=useData<Data[]>('/suppliers?q='+encodeURIComponent(query),!isDemo&&query.length>=2);
  const items=isDemo?demoSuppliers.filter(s=>s.name.toLowerCase().includes(query.toLowerCase())):r.data??[];
  return <Modal title="Rechercher dans le CRM" close={close}><Filter value={query} change={setQuery} placeholder="Nom, domaine, e-mail ou marque"/>
    <Feedback error={r.error}/>
    {query.length<2?<Empty icon={<Search size={20}/>}>Saisissez au moins deux caractères.</Empty>:
      items.length?<div className="stack">{items.slice(0,8).map(s=><button key={s.id} className="record row" onClick={()=>{close();navigate('/fournisseurs/'+s.id);}}><strong>{s.name}</strong><ArrowRight size={15}/></button>)}</div>:<Empty>Aucun fournisseur trouvé.</Empty>}
  </Modal>;
}
