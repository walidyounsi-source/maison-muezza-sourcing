import { useState } from 'react';
import { ArrowLeft, ArrowUpRight, Building2, FileUp, LayoutGrid, List, Mail, Plus, Star } from 'lucide-react';
import Papa from 'papaparse';
import { demoSuppliers } from './demo';
import { api, Area, Badge, CATEGORIES, CHECKS, country, type Data, download, DownloadIcon, Empty, Feedback, Field, Filter, Form, formatDate, LinkOut, Loading, Modal, Options, PageHead, Section, Select, STATUS, statusTone, str, useAction, useData } from './ui';

const detailFields:Record<string,string>={city:'Ville',address:'Adresse',phone:'Téléphone',vat:'Numéro de TVA',products:'Produits',
  terms:'Conditions commerciales',moq:'Quantité minimale',timezone:'Fuseau IANA (ex. Europe/Paris)',provenance:'Provenance documentée',
  recurrence:'Approvisionnement récurrent',resale:'Restrictions de revente',priceEvidence:'Prix documenté',nextAction:'Prochaine action',
  outreachBasis:'Motif professionnel et règles du pays vérifiées',contactEvidence:'URL de publication de l’adresse'};

function SupplierForm({item={},done}:{item?:Data;done:(id:string)=>void}){
  const a=useAction();
  return <><Feedback error={a.error}/><Form busy={a.busy} onSubmit={form=>void a.act(async()=>{
    const fields=Object.fromEntries(form);
    const details=Object.fromEntries([...Object.keys(detailFields),'notes','shipsFrance'].map(k=>[k,str(form.get(k))]));
    const supplier=await api(item.id?'/suppliers/'+item.id:'/suppliers',item.id?'PATCH':'POST',
      {...fields,details,published:form.has('published')});
    done(supplier.id);
  })}>
    <div className="form-grid">
      <Field label="Nom commercial" name="name" value={item.name} required/>
      <Field label="Raison sociale" name="legal_name" value={item.legal_name}/>
      <Field label="Site HTTPS" name="website" value={item.website} type="url"/>
      <Field label="Pays (code ISO)" name="country" value={item.country} placeholder="FR"/>
      <Field label="E-mail professionnel" name="email" value={item.email} type="email"/>
      <Field label="Immatriculation" name="registry" value={item.registry}/>
      <Select label="Catégorie" name="category" value={item.category}><option value="">À vérifier</option><Options values={CATEGORIES}/></Select>
      <Select label="Statut" name="status" value={item.status}><Options values={STATUS}/></Select>
      <Field label="Marques (séparées par des virgules)" name="brands" value={item.brands}/>
      <Field label="Source vérifiée (URL HTTPS)" name="source" type="url"/>
      {Object.entries(detailFields).map(([name,label])=><Field key={name} name={name} label={label} value={item.details?.[name]}/>)}
      <Select label="Livraison en France" name="shipsFrance" value={item.details?.shipsFrance}>
        <option value="">Inconnue</option><option value="oui">Oui</option><option value="non">Non</option>
      </Select>
    </div>
    <label className="checkbox"><input type="checkbox" name="published" defaultChecked={Boolean(item.published)}/> Adresse professionnelle effectivement publiée</label>
    <Area label="Notes internes" name="notes" value={item.details?.notes}/>
  </Form></>;
}

export function Suppliers({isDemo,navigate,initialStatus=''}:{isDemo:boolean;navigate:(path:string)=>void;initialStatus?:string}){
  const [query,setQuery]=useState(''),[status,setStatus]=useState(initialStatus),[market,setMarket]=useState('');
  const [category,setCategory]=useState(''),[brand,setBrand]=useState(''),[page,setPage]=useState(0);
  const [kanban,setKanban]=useState(false),[form,setForm]=useState(false),[importing,setImporting]=useState(false);
  const args=new URLSearchParams({q:query,status,country:market.toUpperCase(),category,brand,offset:String(page*100)});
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
      <div className="segmented"><button className={!kanban?'active':''} onClick={()=>setKanban(false)} aria-label="Tableau"><List size={17}/></button>
        <button className={kanban?'active':''} onClick={()=>setKanban(true)} aria-label="Kanban"><LayoutGrid size={16}/></button></div>
    </div>
    {!values?<Loading/>:values.length===0?<div className="panel"><Empty icon={<Building2 size={22}/>}>Aucun fournisseur dans cette vue.</Empty></div>:
      kanban?<div className="kanban">{STATUS.filter(column=>values.some(s=>s.status===column)).map(column=>
        <section key={column} className="kanban-column"><h3>{column} <Badge>{values.filter(s=>s.status===column).length}</Badge></h3>
          {values.filter(s=>s.status===column).map(s=><button className="panel mini-card" key={s.id} onClick={()=>open(s.id)}>
            <strong>{s.name}</strong><small>{country(s.country)} · {s.category}</small><Badge tone="gold">{s.score}/100</Badge></button>)}</section>)}</div>:
      <div className="panel table-wrap"><table><thead><tr><th>Fournisseur</th><th>Pays</th><th>Marques</th><th>Statut</th><th>Score</th><th/></tr></thead>
        <tbody>{values.map(s=><tr key={s.id}><td><button className="table-link" onClick={()=>open(s.id)}>{'favorite' in s&&s.favorite===1&&<Star size={13}/>}
          <span><strong>{s.name}</strong><small>{s.category||'Catégorie à vérifier'}</small></span></button></td>
          <td>{country(s.country)}</td><td>{s.brands||'—'}</td><td><Badge tone={statusTone(s.status)}>{s.status}</Badge></td>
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

export function SupplierDetail({id,isDemo,navigate}:{id:string;isDemo:boolean;navigate:(p:string)=>void}){
  const result=useData('/suppliers/'+id,!isDemo);
  const a=useAction();
  const [edit,setEdit]=useState(false),[tab,setTab]=useState('Informations');
  const example=demoSuppliers.find(s=>s.id===id);
  const data=isDemo&&example?{supplier:{...example,details:{},reasons:['Exemple de qualification']},sources:[],check:[],docs:[],exchanges:[],replies:[]}:result.data;
  if(!data)return result.error?<Feedback error={result.error}/>:isDemo?<Empty>Fournisseur indisponible.</Empty>:<Loading/>;
  const {supplier:s}=data;
  return <>
    <button className="back-link" onClick={()=>navigate('/fournisseurs')}><ArrowLeft size={16}/> Fournisseurs</button>
    <PageHead title={s.name} subtitle={[country(s.country),s.category,s.legal_name].filter(Boolean).join(' · ')} actions={<>
      <button className="btn" disabled={isDemo||a.busy} onClick={()=>void a.act(async()=>{await api('/suppliers/'+id,'PATCH',{favorite:!s.favorite});result.refresh();})}><Star size={16} fill={s.favorite?'currentColor':'none'}/> Favori</button>
      <button className="btn primary" disabled={isDemo} onClick={()=>setEdit(true)}>Modifier</button>
    </>}/>
    <Feedback error={a.error} notice={a.notice}/>
    <div className="detail-meta"><Badge tone={statusTone(s.status)}>{s.status}</Badge><Badge tone="gold">Pertinence {s.score}/100</Badge>
      <Badge>Confiance {s.confidence??'—'}/100</Badge><Badge tone={s.risk>=60?'red':'neutral'}>Risque {s.risk??'—'}/100</Badge></div>
    {data.opportunityScore&&<Section title="Potentiel commercial">
      <div className="padded stack">
        <strong>{data.opportunityScore.opportunity_score} / 100 · éléments documentés</strong>
        <small>Marques {data.opportunityScore.brand_points}/30 · Prix et lots {data.opportunityScore.price_points}/25 · Traçabilité {data.opportunityScore.trust_points}/15 · Minimum {data.opportunityScore.moq_points}/10 · Livraison {data.opportunityScore.logistics_points}/10 · Récurrence {data.opportunityScore.recurrence_points}/10</small>
        <small>Informations à vérifier · {[
          ['price_known','tarifs et lots'],['moq_known','minimum de commande'],['logistics_known','livraison en France'],
          ['recurrence_known','récurrence'],['provenance_known','provenance'],
        ].filter(([key])=>!data.opportunityScore[key]).map(([,label])=>label).join(', ')||'aucune parmi ces critères'}.</small>
      </div>
    </Section>}
    <div className="tabs">{['Informations','Échanges','Documents','Conformité'].map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t}</button>)}</div>
    {tab==='Informations'&&<div className="split">
      <Section title="Coordonnées et conditions"><div className="details-list">
        {Object.entries({website:s.website,email:s.email,registry:s.registry,brands:s.brands,...s.details}).filter(([,v])=>v).map(([name,value])=>
          <div key={name}><span>{({website:'Site',email:'E-mail',registry:'Immatriculation',brands:'Marques',notes:'Notes internes',shipsFrance:'Livraison en France'} as Record<string,string>)[name]||detailFields[name]||name}</span>
            <strong>{name==='website'||name==='contactEvidence'?<LinkOut href={String(value)}>{String(value)}</LinkOut>:String(value)}</strong></div>)}
        </div></Section>
      <div className="stack"><Section title="Qualification"><ul className="plain-list">{s.reasons.map((reason:string)=><li key={reason}>{reason}</li>)}</ul></Section>
        <Section title="Sources vérifiées">{data.sources.length?<div className="stack padded">{data.sources.map((source:Data)=>
          <div key={source.url}><LinkOut href={source.url}>{source.url}</LinkOut><small>{formatDate(source.checked_at,true)}</small></div>)}</div>:<Empty>Aucune preuve ajoutée.</Empty>}</Section></div>
    </div>}
    {tab==='Échanges'&&<Section title="Historique" action={<div className="page-actions">
      {[false,true].map(recommendation=><button key={String(recommendation)} className="btn" disabled={isDemo||a.busy} onClick={()=>void a.act(async()=>{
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
    {edit&&<Modal title="Modifier la fiche" close={()=>setEdit(false)}><SupplierForm item={s} done={()=>{setEdit(false);result.refresh();}}/></Modal>}
  </>;
}
