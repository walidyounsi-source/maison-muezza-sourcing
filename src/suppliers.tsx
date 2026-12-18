import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Building2, CircleCheck, Clock3, Send, FileUp, LayoutGrid, List, Mail, Plus, Star } from 'lucide-react';
import Papa from 'papaparse';
import { demoSuppliers } from './demo';
import { api, Area, Badge, CATEGORIES, CHECKS, country, type Data, deliveryReady, download, DownloadIcon, Empty, Feedback, Field, Filter, Form, formatDate, LinkOut, Loading, Modal, Options, PageHead, Section, Select, STATUS, statusTone, str, useAction, useData } from './ui';

const detailFields:Record<string,string>={city:'Ville',address:'Adresse',phone:'Téléphone',vat:'Numéro de TVA',products:'Produits',
  terms:'Conditions commerciales',moq:'Quantité minimale',timezone:'Fuseau IANA (ex. Europe/Paris)',provenance:'Provenance documentée',
  recurrence:'Approvisionnement récurrent',resale:'Restrictions de revente',priceEvidence:'Prix documenté',nextAction:'Prochaine action'};

const markets='FR BE DE IT ES PT NL LU PL CZ AT GR DK SE FI NO IS GB US'.split(' ');
export function SupplierForm({item={},done}:{item?:Data;done:(id:string)=>void}){
  const a=useAction();
  const [mode,setMode]=useState(item.id?2:0);
  const contact=mode===1,lookup=mode===0;
  const [address,setAddress]=useState(item.email??'');
  const [market,setMarket]=useState<string>(item.country??'FR');
  const custom=!markets.includes(market);
  return <><Form busy={a.busy} label={item.id?'Enregistrer':lookup?'Créer et rechercher l’adresse':contact?'Créer et préparer le premier contact':'Créer sans envoi'} onSubmit={form=>void a.act(async()=>{
    const fields=Object.fromEntries(form);
    const details=Object.fromEntries([...Object.keys(detailFields),'notes','shipsFrance','contactEvidence','outreachBasis'].map(k=>[k,str(form.get(k))]));
    const published=form.has('published');
    if(published&&(!details.contactEvidence.startsWith('https://')||!fields.email||!fields.country))
      throw new Error('Renseignez le pays, l’adresse professionnelle et le lien HTTPS de publication.');
    if(published&&!details.outreachBasis)details.outreachBasis='Achat B2B de cosmétiques pour Maison Muezza. Pertinence et règles locales vérifiées.';
    if(!item.id)details.contactSearch=lookup?'pending':contact?'verified':'manual';
    if(!item.id)fields.status=contact?'À contacter':'À vérifier';
    const supplier=await api(item.id?'/suppliers/'+item.id:'/suppliers',item.id?'PATCH':'POST',
      {...fields,details,published});
    done(supplier.id);
  })}>
    <div className="form-grid">
      <Field label="Nom du fournisseur" name="name" value={item.name} required/>
      <label className="field">Pays<select name={custom?undefined:'country'} value={custom?'':market} onChange={e=>setMarket(e.target.value)}>
        {markets.map(code=><option key={code} value={code}>{country(code)}</option>)}<option value="">Autre pays</option>
      </select></label>
      {custom&&<Field label="Code pays ISO" name="country" value={market} required={contact}/>}
      <label className="field">E-mail professionnel{lookup?' (facultatif)':''}<input name="email" value={address} onChange={e=>setAddress(e.target.value)} type="email" required={contact}/></label>
      <Select label="Catégorie" name="category" value={item.category}><option value="">À vérifier</option><Options values={CATEGORIES}/></Select>
    </div>
    {item.id?<Select label="Statut · choisir « À contacter » pour lancer le premier contact" name="status" value={item.status}><Options values={STATUS}/></Select>:
      <div className="segmented">{['Recherche automatique','Adresse vérifiée','Fiche seule'].map((v,i)=>
        <button key={v} type="button" aria-pressed={mode===i} className={mode===i?'active':''} onClick={()=>setMode(i)}>{v}</button>)}</div>}
    <Field label="Site HTTPS (facultatif)" name="website" value={item.website} type="url"/>
    {lookup?<small>Indiquez le nom et le pays. Nous recherchons l’adresse professionnelle et sa source. Le premier contact part automatiquement si la fiche est éligible. Si la recherche échoue, vous recevrez une alerte.</small>:(contact||item.id)?<div className="contact-box stack">
      <Field label="Page où figure l’adresse professionnelle" name="contactEvidence" value={item.details?.contactEvidence} placeholder="https://exemple.fr/contact" type="url" required={contact}/>
      {item.id&&<Field name="outreachBasis" label="Motif professionnel" value={item.details?.outreachBasis} placeholder="Achat B2B de cosmétiques"/>}
      <label className="checkbox"><input type="checkbox" name="published" key={address===item.email?1:0} required={contact} defaultChecked={Boolean(item.published&&address===item.email)}/> Je confirme que l’adresse est publique et que j’ai vérifié la pertinence de la demande d’achat et les règles locales.</label>
      <small>En mode automatique, le premier e-mail part si la fiche est éligible, du lundi au vendredi de 9 h à 17 h, heure locale, selon les plafonds.</small>
    </div>:<small>La fiche restera « À vérifier ». Vous pourrez la compléter et choisir « À contacter » plus tard.</small>}
    <details className="record"><summary>Marques, coordonnées et autres informations</summary>
    <div className="form-grid spaced">
      <Field label="Raison sociale" name="legal_name" value={item.legal_name}/>
      <Field label="Immatriculation" name="registry" value={item.registry}/>
      <Field label="Marques (séparées par des virgules)" name="brands" value={item.brands}/>
      <Field label="Source vérifiée (URL HTTPS)" name="source" type="url"/>
      {Object.entries(detailFields).map(([name,label])=><Field key={name} name={name} label={label} value={item.details?.[name]}/>)}
      <Select label="Livraison en France" name="shipsFrance" value={item.details?.shipsFrance}>
        <option value="">Inconnue</option><option value="oui">Oui</option><option value="non">Non</option>
      </Select>
    </div>
    <Area label="Notes internes" name="notes" value={item.details?.notes}/></details>
    <Feedback error={a.error}/>
  </Form></>;
}

function contactStatus(s:Data,m:Data|undefined,d:Data){
  if(m?.status==='sent')return 'Premier e-mail envoyé le '+formatDate(m.sent_at,true);
  if(m?.status==='cancelled')return 'Premier envoi annulé';
  if(m?.status==='uncertain')return 'Envoi à vérifier dans Gmail';
  if(m?.status==='sending')return 'Envoi en cours';
  if(['Exclu','Non intéressé','Ne plus contacter'].includes(s.status))return 'Contact désactivé';
  if(s.critical)return 'Envoi bloqué · risque critique documenté';
  if(!s.published&&(s.details.contactSearch==='pending'||s.status==='À contacter'&&s.details.contactSearch!=='missing'))return 'Recherche d’adresse demandée · premier contact après vérification';
  if(!s.email&&s.details.contactSearch==='missing')return 'Adresse introuvable · sélectionnez Modifier pour compléter cette fiche';
  if(s.status==='À vérifier'&&s.details.contactSearch==='manual')return 'Envoi suspendu · choisissez « À contacter » pour rechercher une adresse';
  if(s.status==='À vérifier')return s.published?'Adresse publiée · envoi suspendu tant que la fiche reste à vérifier':'Qualification en attente · aucune action demandée';
  if(!s.published||!s.details.outreachBasis||!s.country)return 'Envoi bloqué · vérifiez le pays, l’adresse et sa source';
  if(s.risk>=60)return 'Envoi automatique bloqué · risque élevé';
  if(d.mode==='automatic'&&s.auto_verified===0&&(!m||m.status==='draft'&&!m.held))return 'Envoi automatique en attente des vérifications fournisseur';
  if(!m&&s.status==='À contacter'&&d.mode!=='manual')return 'Premier contact demandé · préparation au prochain cycle Gmail si la fiche est éligible';
  if(!m)return d.mode==='manual'?'Mode manuel · préparez un brouillon dans Échanges':'Aucun premier contact programmé';
  if(m.recipient!==s.email)return 'Envoi bloqué · adresse différente du brouillon';
  if(m.held||m.status==='draft'&&d.mode!=='automatic')return 'Brouillon à valider';
  if(!deliveryReady(d))return 'E-mail préparé · envois suspendus';
  return 'Premier e-mail en file · prochain créneau autorisé selon les plafonds';
}

function CompactBrands({value}:{value:string}){
  const [expanded,setExpanded]=useState(false);
  const names=(value||'').split(',').map(v=>v.trim()).filter(Boolean);
  if(names.length<=1)return <span className="brand-one">{names[0]||'—'}</span>;
  return <button className={'brand-summary'+(expanded?' expanded':'')} title={value}
    aria-expanded={expanded} aria-label={expanded?'Réduire les marques':'Afficher les marques · '+value} onClick={()=>setExpanded(!expanded)}>
    <span>{expanded?value:names[0]}</span><b>{expanded?'−':'+'+(names.length-1)}</b>
  </button>;
}

function ContactNotice({supplier,initial,delivery,estimate,open}:{supplier:Data;initial?:Data;delivery:Data;estimate?:Data;open:()=>void}){
  const sent=initial?.status==='sent';
  const base=contactStatus(supplier,initial,delivery);
  const queued=Boolean(initial&&['approved','draft'].includes(initial.status)&&!initial.held&&estimate&&supplier.published&&supplier.risk<60&&supplier.email===initial.recipient&&supplier.status!=='À vérifier');
  const scheduled=queued&&estimate?.at;
  const Icon=sent?CircleCheck:scheduled?Clock3:queued||initial?.status==='sending'?Send:Mail;
  const when=scheduled?new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Paris'}).format(new Date(scheduled)):'';
  const title=scheduled?'Envoi estimé · '+when+' (Paris)':queued&&estimate?.immediate?'Tentative d’envoi immédiate':queued&&estimate?.reason?estimate.reason:base;
  return <div className={'contact-info panel contact-notice'+(sent||scheduled?' positive':'')} role="status" aria-live="polite">
    <span className="contact-symbol"><Icon size={20}/></span>
    <div><strong>{title}</strong>
      {scheduled&&<small>{estimate.full?'Plafond du jour atteint. ':''}Estimation selon la file actuelle. La cloche confirmera l’envoi.</small>}
      {queued&&estimate?.immediate&&<small>En attente de confirmation par Gmail.</small>}
      {!sent&&supplier.risk>=60&&<small>{supplier.critical?'Consultez le signalement dans Vérification.':'Consultez les raisons et les sources sur la fiche. Un administrateur peut confirmer un contact manuel si les contrôles de conformité le permettent.'}</small>}
    </div>
    {initial&&<button className="btn" onClick={open}>Voir les messages</button>}
  </div>;
}

export function Suppliers({isDemo,navigate,initialStatus=''}:{isDemo:boolean;navigate:(path:string)=>void;initialStatus?:string}){
  const [query,setQuery]=useState(''),[status,setStatus]=useState(initialStatus),[market,setMarket]=useState('');
  const [category,setCategory]=useState(''),[brand,setBrand]=useState(''),[page,setPage]=useState(0);
  const [kanban,setKanban]=useState(false),[form,setForm]=useState(false),[importing,setImporting]=useState(false);
  const [review,setReview]=useState(false);
  const args=new URLSearchParams({q:query,status,country:market.toUpperCase(),category,brand,review:review?'1':'0',offset:String(page*100)});
  const {data,error,refresh}=useData<Data[]>('/suppliers?'+args,!isDemo);
  const a=useAction();
  const values=isDemo?demoSuppliers.filter(s=>s.name.toLowerCase().includes(query.toLowerCase())&&
    (!status||s.status===status)&&(!market||s.country===market.toUpperCase())&&
    (!category||s.category===category)&&(!brand||s.brands.toLowerCase().includes(brand.toLowerCase()))):data;
  const open=(id:string)=>navigate('/fournisseurs/'+id);
  return <>
    <PageHead title="Fournisseurs" subtitle="Suivez les pistes, les fournisseurs qualifiés et vos échanges." actions={<>
      <button className="btn" disabled={isDemo||a.busy} onClick={()=>void a.act(async()=>{
        const result=await api<Data[]>('/suppliers/export');
        download('fournisseurs-maison-muezza.csv',Papa.unparse(result,{escapeFormulae:true}),'text/csv;charset=utf-8');
      })}><DownloadIcon/> Exporter</button>
      <button className="btn" disabled={isDemo} onClick={()=>setImporting(true)}><FileUp size={16}/> Importer</button>
      <button className="btn primary" disabled={isDemo} onClick={()=>setForm(true)}><Plus size={16}/> Fournisseur</button>
    </>}/>
    <Feedback error={error||a.error} notice={a.notice}/>
    <div className="toolbar">
      <Filter value={query} change={v=>{setQuery(v);setPage(0);}} placeholder="Rechercher un fournisseur"/>
      <select aria-label="Statut" value={status} onChange={e=>{setStatus(e.target.value);setPage(0);}}><option value="">Tous les statuts</option><Options values={STATUS}/></select>
      <select aria-label="Catégorie" value={category} onChange={e=>{setCategory(e.target.value);setPage(0);}}><option value="">Catégories</option><Options values={CATEGORIES}/></select>
      <input aria-label="Code pays" className="short-input" value={market} placeholder="Pays (ISO)" maxLength={2} onChange={e=>{setMarket(e.target.value);setPage(0);}}/>
      <input aria-label="Marque" className="short-input" value={brand} placeholder="Marque" onChange={e=>{setBrand(e.target.value);setPage(0);}}/>
      {!isDemo&&<button className="btn" aria-pressed={review} onClick={()=>{setReview(!review);setPage(0);}}>À vérifier</button>}
      <div className="segmented"><button className={!kanban?'active':''} onClick={()=>setKanban(false)} aria-label="Tableau"><List size={17}/></button>
        <button className={kanban?'active':''} onClick={()=>setKanban(true)} aria-label="Kanban"><LayoutGrid size={16}/></button></div>
    </div>
    {!values?<Loading/>:values.length===0?<div className="panel"><Empty icon={<Building2 size={22}/>}>Aucun fournisseur dans cette vue.</Empty></div>:
      kanban?<div className="kanban">{STATUS.filter(column=>values.some(s=>s.status===column)).map(column=>
        <section key={column} className="kanban-column"><h3>{column} <Badge>{values.filter(s=>s.status===column).length}</Badge></h3>
          {values.filter(s=>s.status===column).map(s=><button className="panel mini-card" key={s.id} onClick={()=>open(s.id)}>
            <strong>{s.name}</strong><small>{country(s.country)} · {s.category}</small><Badge tone="gold">{s.score}/100</Badge></button>)}</section>)}</div>:
      <div className="panel table-wrap supplier-table"><table><thead><tr><th>Fournisseur</th><th>Pays</th><th>Marques</th><th>Statut</th><th>Pertinence</th><th/></tr></thead>
        <tbody>{values.map(s=><tr key={s.id}><td><button className="table-link" onClick={()=>open(s.id)}>{'favorite' in s&&s.favorite===1&&<Star size={13}/>}
          <span><strong>{s.name}</strong><small>{s.category||'Catégorie à vérifier'}{'reliability' in s&&s.reliability?' · '+s.reliability:''}</small></span></button></td>
          <td>{country(s.country)}</td><td><CompactBrands value={s.brands}/></td><td><Badge tone={statusTone(s.status)}>{s.status}</Badge></td>
          <td><strong>{s.score}</strong><small className="inline-muted"> / 100</small></td>
          <td><button aria-label={'Ouvrir '+s.name} className="icon-btn" onClick={()=>open(s.id)}><ArrowUpRight size={17}/></button></td>
        </tr>)}</tbody></table></div>}
    {(page>0||values?.length===100)&&<div className="page-actions pagination"><button className="btn" disabled={page===0} onClick={()=>setPage(page-1)}>Précédent</button><button className="btn" disabled={values?.length!==100} onClick={()=>setPage(page+1)}>Suivant</button></div>}
    {form&&<Modal title="Ajouter un fournisseur" close={()=>setForm(false)}><SupplierForm done={id=>{setForm(false);open(id);}}/></Modal>}
    {importing&&<Modal title="Importer un CSV fournisseurs" close={()=>setImporting(false)}>
      <p className="muted">Colonnes prises en charge : name, legal_name, website, country, category, email, registry, brands, source. Le champ name est requis.</p>
      <Form label="Importer" busy={a.busy} onSubmit={form=>void a.act(async()=>{
        const file=form.get('file');
        if(!(file instanceof File)||!file.size||file.size>300000)throw new Error('Choisissez un CSV de moins de 300 Ko.');
        const parsed=Papa.parse(await file.text(),{header:true,skipEmptyLines:'greedy'});
        if(parsed.errors.length)throw new Error('Le CSV contient des lignes mal formées.');
        if(!parsed.data.length||parsed.data.length>100)throw new Error('Choisissez un CSV comportant 1 à 100 fournisseurs.');
        let imported=0,duplicates=0,rejected=0;
        for(let offset=0;offset<parsed.data.length;offset+=15){
          const result=await api('/suppliers/import','POST',{records:parsed.data.slice(offset,offset+15)});
          imported+=result.imported;duplicates+=result.duplicates;rejected+=result.rejected.length;
        }
        refresh();setImporting(false);
        alert(imported+' importés · '+duplicates+' doublons · '+rejected+' rejetés');
      })}><label className="field">Fichier CSV<input type="file" name="file" accept=".csv,text/csv" required/></label><Feedback error={a.error}/></Form>
    </Modal>}
  </>;
}

export function Compliance({id,type,checks,refresh}:{id:string;type:'supplier'|'opportunity';checks:Data[];refresh:()=>void}){
  const [selected,setSelected]=useState('');
  const a=useAction();
  const check=checks.find(c=>c.item===selected);
  return <>
    <div className="check-list">{CHECKS.map(item=>{
      const state=checks.find(c=>c.item===item)?.state;
      return <button key={item} onClick={()=>setSelected(item)}><span>{item}</span>
        <Badge tone={state==='verified'?'green':state==='risk'?'red':'neutral'}>{state==='verified'?'Vérifié':state==='risk'?'Risque':'À vérifier'}</Badge>
      </button>;
    })}</div>
    {selected&&<Modal title={selected} close={()=>setSelected('')}>
      <Feedback error={a.error}/>
      <Form busy={a.busy} onSubmit={form=>void a.act(async()=>{
        await api('/compliance','POST',{owner_type:type,owner_id:id,item:selected,state:form.get('state'),evidence:form.get('evidence')});
        refresh();setSelected('');
      })}><Select label="État" name="state" value={check?.state}><option value="unknown">À vérifier</option>
        <option value="verified">Vérifié</option><option value="risk">Risque identifié</option></Select>
        <Area label="Justificatif" name="evidence" value={check?.evidence}/></Form>
    </Modal>}
  </>;
}

const verificationLabels:Record<string,string>={unknown:'Non vérifié',unavailable:'Non vérifié · source indisponible',
  verified:'Vérifié',concern:'Vigilance',critical:'Risque critique'};
const verificationTone=(state:string)=>state==='critical'?'red':state==='concern'?'gold':state==='verified'?'green':'neutral';
function Verification({data,isAdmin,refresh}:{data:Data;isAdmin:boolean;refresh:()=>void}){
  const [selected,setSelected]=useState(''),a=useAction();
  const evidence:Data[]=data.verifications;
  const current=evidence.find(entry=>entry.criterion===selected&&entry.provider==='manual');
  const path='/suppliers/'+data.supplier.id+'/verification';
  return <Section title="Vérification du fournisseur" action={data.registryAvailable&&<button className="btn" disabled={a.busy} onClick={()=>void a.act(async()=>{
    await api(path,'POST',{action:'registry'});refresh();
  },'Résultat du registre actualisé.')}>Contrôler le registre français</button>}>
    <div className="stack padded">
      <Feedback error={a.error} notice={a.notice}/>
      <p>{data.supplier.reliability} · {data.supplier.verified_count} contrôle(s) étayé(s) et à jour</p>
      <p>Les avis et signalements sont documentés à partir des sources consultées. Indiquez la date du fait, le nombre de cas distincts et les justificatifs.</p>
      {Object.entries(data.verificationCriteria as Record<string,string>).map(([key,label])=>{
        const entries=evidence.filter(entry=>entry.criterion===key);
        const critical=entries.some(entry=>entry.provider==='manual'&&entry.state==='critical');
        return <div key={key} className="record stack">
          <div className="row"><strong>{label}</strong><button className="btn" disabled={critical&&!isAdmin||a.busy} onClick={()=>setSelected(key)}>Documenter {label}</button></div>
          {!entries.length&&<small>Non vérifié</small>}
          {entries.map(entry=>{
            const state=entry.state==='verified'&&!entry.current?'expired':entry.state;
            return <div key={entry.provider} className="stack">
              <span><Badge tone={verificationTone(state)}>{verificationLabels[state]??'À revérifier'}</Badge> · {entry.provider==='registry'?'Connecteur officiel':'Contrôle manuel'}</span>
              {entry.note&&<span>{entry.note}</span>}
              <small>Observation du {formatDate(entry.observed_on)} · contrôle le {formatDate(entry.checked_at,true)}
                {entry.occurrences>1&&` · ${entry.occurrences} cas documentés`}</small>
              {entry.source_url&&<LinkOut href={entry.source_url}>{new URL(entry.source_url).hostname}</LinkOut>}
            </div>;
          })}
        </div>;
      })}
    </div>
    {selected&&<Modal title={'Documenter · '+data.verificationCriteria[selected]} close={()=>setSelected('')}>
      <Feedback error={a.error}/>
      <Form busy={a.busy} onSubmit={form=>void a.act(async()=>{
        await api(path,'POST',{action:'record',criterion:selected,...Object.fromEntries(form)});refresh();setSelected('');
      },'Contrôle enregistré.')}>
        <Select label="Résultat" name="state" value={current?.state??'unknown'}>{Object.entries(verificationLabels)
          .filter(([state])=>state!=='critical'||isAdmin&&['fraud','authenticity'].includes(selected)).map(([state,label])=><option key={state} value={state}>{label}</option>)}</Select>
        <Field label="Lien HTTPS de la source" name="source_url" type="url" value={current?.source_url}/>
        <Field label="Date du fait observé" name="observed_on" type="date" value={current?.observed_on}/>
        <Field label="Nombre de cas distincts" name="occurrences" type="number" min={1} max={100} value={current?.occurrences??1}/>
        <Area label="Constat et justificatif" name="note" value={current?.note}/>
      </Form>
    </Modal>}
  </Section>;
}

export function SupplierDetail({id,isDemo,isAdmin,initialSection,navigate}:{id:string;isDemo:boolean;isAdmin:boolean;initialSection:string|null;navigate:(p:string)=>void}){
  const [fast,setFast]=useState(false);
  const result=useData('/suppliers/'+id,!isDemo,fast?3000:30000);
  useEffect(()=>{
    if(!fast)return;
    const timeout=setTimeout(()=>setFast(false),18000);
    return ()=>clearTimeout(timeout);
  },[fast]);
  const a=useAction();
  const [edit,setEdit]=useState(false),[tab,setTab]=useState(initialSection==='verification'?'Vérification':'Informations');
  const example=demoSuppliers.find(s=>s.id===id);
  const data=isDemo&&example?{supplier:{...example,details:{},reasons:['Exemple de qualification']},sources:[],check:[],docs:[],exchanges:[],replies:[]}:result.data;
  if(!data)return result.error?<Feedback error={result.error}/>:isDemo?<Empty>Fournisseur indisponible.</Empty>:<Loading/>;
  const {supplier:s,initial,delivery}=data;
  const box=initial?.status==='sent'?'sent':['draft','approved'].includes(initial?.status)?'drafts':'incidents';
  return <>
    <button className="back-link" onClick={()=>navigate('/fournisseurs')}><ArrowLeft size={16}/> Fournisseurs</button>
    <PageHead title={s.name} subtitle={[country(s.country),s.category,s.legal_name].filter(Boolean).join(' · ')} actions={<>
      <button className="btn" disabled={isDemo||a.busy} onClick={()=>void a.act(async()=>{await api('/suppliers/'+id,'PATCH',{favorite:!s.favorite});result.refresh();})}><Star size={16} fill={s.favorite?'currentColor':'none'}/> Favori</button>
      <button className="btn primary" disabled={isDemo} onClick={()=>setEdit(true)}>Modifier</button>
    </>}/>
    <Feedback error={a.error} notice={a.notice}/>
    {!isDemo&&<ContactNotice key={[s.updated_at,initial?.status,data.estimate?.at].join('-')} supplier={s} initial={initial} delivery={delivery} estimate={data.estimate}
      open={()=>navigate('/messagerie?vue='+box+'&supplier='+id)}/>}
    <div className="detail-meta"><Badge tone={statusTone(s.status)}>{s.status}</Badge><Badge tone="gold">Pertinence {s.score}/100</Badge>
      <Badge>Confiance {s.confidence??'—'}/100</Badge><Badge tone={s.risk>=60?'red':'neutral'}>Risque {s.risk??'—'}/100</Badge>
      {s.reliability&&<Badge tone={s.critical?'red':'neutral'}>{s.reliability}</Badge>}</div>
    {data.opportunityScore&&<Section title="Potentiel commercial">
      <div className="padded stack">
        <small>Marques {data.opportunityScore.brand_points}/30 · Prix et lots {data.opportunityScore.price_points}/30 · Activité {data.opportunityScore.business_points}/10 · Minimum {data.opportunityScore.moq_points}/10 · Livraison {data.opportunityScore.logistics_points}/10 · Récurrence {data.opportunityScore.recurrence_points}/10</small>
        <small>Informations à vérifier · {[
          ['price_known','tarifs et lots'],['moq_known','minimum de commande'],['logistics_known','livraison en France'],
          ['recurrence_known','récurrence'],['provenance_known','provenance'],
        ].filter(([key])=>!data.opportunityScore[key]).map(([,label])=>label).join(', ')||'aucune parmi ces critères'}.</small>
      </div>
    </Section>}
    <div className="tabs">{['Informations','Vérification','Échanges','Documents','Conformité'].map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t}</button>)}</div>
    {tab==='Vérification'&&(isDemo?<Empty>Les contrôles sont disponibles dans l’espace authentifié.</Empty>:<Verification data={data} isAdmin={isAdmin} refresh={result.refresh}/>)}
    {tab==='Informations'&&<div className="split">
      <Section title="Coordonnées et conditions"><div className="details-list">
        {Object.entries({website:s.website,email:s.email,registry:s.registry,brands:s.brands,...s.details}).filter(([k,v])=>v&&k!=='contactSearch').map(([name,value])=>
          <div key={name}><span>{({outreachBasis:'Motif professionnel',contactEvidence:'Source de l’adresse',website:'Site',email:'E-mail',registry:'Immatriculation',brands:'Marques',notes:'Notes internes',shipsFrance:'Livraison en France'} as Record<string,string>)[name]||detailFields[name]||name}</span>
            <strong>{name==='website'||name==='contactEvidence'?<LinkOut href={String(value)}>{String(value)}</LinkOut>:String(value)}</strong></div>)}
        </div></Section>
      <div className="stack"><Section title="Qualification"><ul className="plain-list">{s.reasons.map((reason:string)=><li key={reason}>{reason}</li>)}</ul></Section>
        <Section title="Sources consultées">{data.sources.length?<div className="stack padded">{data.sources.map((source:Data)=>
          <div key={source.url}><LinkOut href={source.url}>{source.url}</LinkOut><small>{formatDate(source.checked_at,true)}</small></div>)}</div>:<Empty>Aucune preuve ajoutée.</Empty>}</Section></div>
    </div>}
    {tab==='Échanges'&&<Section title="Historique" action={<div className="page-actions">
      {(initial?[true]:[false,true]).map(recommendation=><button key={String(recommendation)} className="btn" disabled={isDemo||a.busy} onClick={()=>void a.act(async()=>{
        await api('/messages/draft','POST',{supplier_id:id,recommendation});result.refresh();
      },'Brouillon créé dans la messagerie.')}><Mail size={15}/>{recommendation?'Demander une recommandation':'Préparer un brouillon'}</button>)}</div>}>
      {[...data.replies,...data.exchanges].length?<div className="stack padded">{[...data.replies,...data.exchanges].map((message:Data)=>
        <details className="record" key={message.gmail_id??message.id}><summary>{message.subject} <Badge>{message.classification||message.status}</Badge></summary><p className="message-body">{message.body}</p></details>)}</div>:<Empty>Aucun échange associé.</Empty>}
    </Section>}
    {tab==='Documents'&&<Section title="Documents associés" action={<button className="btn" onClick={()=>navigate('/catalogues')}>Catalogues</button>}>
      {data.docs.length?<div className="stack padded">{data.docs.map((doc:Data)=><div className="record" key={doc.id}>{doc.name} <Badge>{doc.state}</Badge></div>)}</div>:<Empty>Aucun document associé.</Empty>}
    </Section>}
    {tab==='Conformité'&&<Section title="Authenticité et conformité">{isDemo?<Empty>Checklist disponible dans l’espace authentifié.</Empty>:
      <Compliance id={id} type="supplier" checks={data.check} refresh={result.refresh}/>}</Section>}
    {edit&&<Modal title="Modifier la fiche" close={()=>setEdit(false)}><SupplierForm item={s} done={()=>{setEdit(false);setFast(true);result.refresh();window.scrollTo(0,0);}}/></Modal>}
  </>;
}
