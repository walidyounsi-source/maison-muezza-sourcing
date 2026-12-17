import { useState } from 'react';
import { Calculator, FileSpreadsheet, Gem, Plus, Scale } from 'lucide-react';
import Papa from 'papaparse';
import { margin } from '../worker/domain.js';
import { Compliance } from './suppliers';
import { api, Badge, type Data, Empty, euro, Feedback, Field, Filter, Form, formatDate, Loading, Modal, PageHead, Section, Select, useAction, useData } from './ui';

const fileFields:Record<string,string>={brand:'Marque',name:'Produit',reference:'Référence',ean:'EAN',capacity:'Contenance',
  quantity:'Quantité',unit_price:'Prix unitaire',currency:'Devise',vat:'TVA (%)',moq:'Minimum de commande',
  freight:'Frais de transport',expires:'Date de durabilité',terms:'Conditions'};
const numberFields=new Set(['quantity','unit_price','vat','moq','freight']);
const aliases:Record<string,string>={marque:'brand',produit:'name',nom:'name',designation:'name',reference:'reference',sku:'reference',
  ean:'ean',barcode:'ean',contenance:'capacity',quantite:'quantity',prix_unitaire:'unit_price',price:'unit_price',devise:'currency',
  tva:'vat',minimum_de_commande:'moq',frais_de_transport:'freight',date_de_durabilite:'expires',conditions:'terms'};
function standardName(value:unknown){
  const key=String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/\s+/g,'_');
  return aliases[key]||key;
}
function recordsFrom(data:unknown[][]){
  const [header,...records]=data;
  if(!header)return [];
  const columns=header.map(standardName);
  return records.slice(0,100).flatMap(values=>{
    const row=Object.fromEntries(columns.flatMap((column,index)=>{
      const value=values[index];
      if(!(column in fileFields)||value===null||value===undefined||value==='')return [];
      if(numberFields.has(column)){
        const plain=String(value).trim().replace(',','.');
        return /^\d+(?:\.\d+)?$/.test(plain)?[[column,plain]]:[];
      }
      return [[column,value instanceof Date?value.toISOString().slice(0,10):String(value)]];
    }));
    return row.name||row.ean||row.reference?[row]:[];
  });
}
async function extract(file:File){
  if(file.size>5*1024*1024)throw new Error('Choisissez un fichier de moins de 5 Mo.');
  const kind=file.name.split('.').at(-1)?.toLowerCase();
  if(kind==='csv'){
    const parsed=Papa.parse<unknown[]>(await file.text(),{skipEmptyLines:'greedy',dynamicTyping:false});
    if(parsed.errors.length)throw new Error('CSV mal formé.');
    return {kind,records:recordsFrom(parsed.data),excerpt:parsed.data.slice(0,6).map(row=>row.join(' · ')).join('\n')};
  }
  if(kind==='xlsx'){
    const {default:readXlsx}=await import('read-excel-file');
    const data=await readXlsx(file);
    return {kind,records:recordsFrom(data),excerpt:data.slice(0,6).map(row=>row.join(' · ')).join('\n')};
  }
  if(kind==='pdf'){
    const pdfjs=await import('pdfjs-dist');
    const worker=await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
    const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),useSystemFonts:false});
    try{
      const document=await task.promise;
      const lines=[];
      for(let page=1;page<=Math.min(document.numPages,8);page++){
        const info=await (await document.getPage(page)).getTextContent();
        lines.push(info.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join(''));
      }
      return {kind,records:[],excerpt:lines.join('\n\n').slice(0,10000)};
    }finally{await task.destroy();}
  }
  throw new Error('Formats acceptés : CSV, XLSX et PDF.');
}

export function GmailFile({file,refresh}:{file:Data;refresh:()=>void}){
  const a=useAction();
  const allowed=/\.(pdf|xlsx|csv|png|jpe?g|docx|txt)$/i.test(file.name);
  const issue=file.size>5242880?'Fichier supérieur à 5 Mo':!allowed?'Format non pris en charge':'';
  function load(parse:boolean){
    void a.act(async()=>{
      const res=await fetch('/api/gmail/file',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:file.id})});
      if(!res.ok)throw new Error((await res.json()).error||'Fichier indisponible');
      const blob=await res.blob();
      if(!parse){
        const link=document.createElement('a');
        link.href=URL.createObjectURL(blob);link.download=file.name;link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),60000);
        return;
      }
      const parsed=await extract(new File([blob],file.name));
      for(let offset=0;offset<Math.max(1,parsed.records.length);offset+=24){
        await api('/catalogues','POST',{document_id:file.id,import_file:true,offset,
          final:offset+24>=parsed.records.length,excerpt:parsed.excerpt,records:parsed.records.slice(offset,offset+24)});
      }
      refresh();
    },parse?'Import terminé. Vérifiez le résultat dans Catalogues.':'');
  }
  return <div className="stack">
    <strong>{file.name} · {Math.ceil(file.size/1024)} Ko</strong>
    {issue?<small>{issue}</small>:<div className="page-actions">
      <button className="btn" disabled={a.busy} onClick={()=>load(false)}>Télécharger</button>
      {file.state==='À importer'&&/\.(csv|xlsx|pdf)$/i.test(file.name)&&
        <button className="btn" disabled={a.busy} onClick={()=>load(true)}>Importer dans Catalogues</button>}
    </div>}
    <Feedback error={a.error} notice={a.notice}/>
  </div>;
}

export function Catalogues({isDemo}:{isDemo:boolean}){
  const r=useData('/catalogues',!isDemo),s=useData<Data[]>('/suppliers',!isDemo),a=useAction();
  const [editing,setEditing]=useState<Data|null>(null),[adding,setAdding]=useState(false),[query,setQuery]=useState('');
  const [doc,setDoc]=useState<Data|null>(null);
  const data=isDemo?{documents:[],quotations:[]}:r.data;
  if(!data)return r.error?<Feedback error={r.error}/>:<Loading/>;
  const group=(item:Data)=>item.ean?'EAN '+item.ean:item.reference?[item.brand,item.reference].filter(Boolean).join(' · '):'';
  const items=data.quotations.filter((q:Data)=>[q.brand,q.name,q.reference,q.ean,q.supplier].join(' ').toLowerCase().includes(query.toLowerCase()))
    .sort((a:Data,b:Data)=>group(a).localeCompare(group(b))||String(a.currency).localeCompare(b.currency)||Number(a.unit_price)-Number(b.unit_price));
  return <>
    <PageHead title="Catalogues" subtitle="Importez vos documents, corrigez les références et comparez les prix fournisseurs." actions={<button className="btn primary" disabled={isDemo} onClick={()=>setAdding(true)}><Plus size={16}/> Importer un document</button>}/>
    <Feedback error={r.error||a.error} notice={a.notice}/>
    <Section title="Documents fournisseurs">
      {data.documents.length?<div className="stack padded">{data.documents.map((d:Data)=>
        <button className="record row" key={d.id} onClick={()=>setDoc(d)}><span><strong>{d.name}</strong><small>{d.kind.toUpperCase()} · {formatDate(d.created_at)}</small></span><Badge>{d.state}</Badge></button>)}</div>:
        <Empty icon={<FileSpreadsheet size={22}/>}>Aucun catalogue ou devis importé.</Empty>}
    </Section>
    <div className="toolbar"><Filter value={query} change={setQuery} placeholder="Produit, référence, EAN ou fournisseur"/></div>
    <Section title="Comparaison des références">
      {items.length?<div className="table-wrap"><table><thead><tr><th>Référence</th><th>Produit</th><th>Fournisseur</th><th>Prix unitaire</th><th>MOQ</th><th/></tr></thead>
        <tbody>{items.map((quote:Data)=><tr key={quote.id}><td>{group(quote)||'—'}</td><td>{quote.name||'—'}</td><td>{quote.supplier||'—'}</td>
          <td>{quote.unit_price===null?'—':quote.unit_price+' '+(quote.currency||'devise inconnue')}</td><td>{quote.moq??'—'}</td>
          <td><button className="btn" onClick={()=>setEditing(quote)}>Corriger</button></td></tr>)}</tbody></table></div>:<Empty>Aucune référence dans cette vue.</Empty>}
    </Section>
    {adding&&<Modal title="Importer un document" close={()=>setAdding(false)}>
      <p className="muted">CSV et XLSX avec en-têtes reconnus (100 lignes). Les PDF textuels fournissent un extrait à vérifier. Les originaux restent chez vous.</p>
      <Feedback error={a.error}/>
      <Form label="Extraire et importer" busy={a.busy} onSubmit={form=>void a.act(async()=>{
        const file=form.get('file');
        if(!(file instanceof File)||!file.size)throw new Error('Choisissez un fichier.');
        const parsed=await extract(file);
        const doc=await api('/catalogues','POST',{...parsed,records:parsed.records.slice(0,24),name:file.name,supplier_id:form.get('supplier_id')});
        for(let offset=24;offset<parsed.records.length;offset+=24){
          await api('/catalogues','POST',{document_id:doc.id,records:parsed.records.slice(offset,offset+24)});
        }
        r.refresh();setAdding(false);
      },'Document enregistré.')}>
        <label className="field">Document<input name="file" type="file" accept=".csv,.xlsx,.pdf" required/></label>
        <Select label="Fournisseur" name="supplier_id"><option value="">Sans fournisseur associé</option>
          {s.data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</Select>
      </Form>
    </Modal>}
    {doc&&<Modal title={doc.name} close={()=>setDoc(null)}>
      {doc.size!=null&&<GmailFile file={doc} refresh={()=>{setDoc(null);r.refresh();}}/>}
      <Badge>{doc.state}</Badge><p className="message-body">{doc.excerpt||'Aucun extrait disponible.'}</p>
      <button className="btn" onClick={()=>{setEditing({document_id:doc.id});setDoc(null);}}><Plus size={15}/> Ajouter une référence</button>
    </Modal>}
    {editing&&<Modal title={editing.id?'Corriger la référence':'Saisir une référence'} close={()=>setEditing(null)}>
      <Feedback error={a.error}/>
      <Form busy={a.busy} onSubmit={form=>void a.act(async()=>{
        await api('/catalogues/quote','POST',{...Object.fromEntries(form),id:editing.id,document_id:editing.document_id});
        r.refresh();setEditing(null);
      })}><div className="form-grid">{Object.entries(fileFields).map(([field,label])=><Field key={field} label={label} name={field}
        value={editing[field]??''} type={numberFields.has(field)?'number':'text'} step="any" min={0}/>)}</div></Form>
    </Modal>}
  </>;
}

const gemFields:Record<string,string>={price:'Prix unitaire et devise',rarity:'Rareté',quantity:'Quantité disponible',moq:'Minimum de commande',
  delivery:'Livraison en France',authenticity:'Authenticité',provenance:'Provenance',invoice:'Facture professionnelle',margin:'Marge estimée',
  recurrence:'Approvisionnement récurrent',channels:'Canaux compatibles',evidence:'Justificatif de confirmation'};
export function Gems({isDemo}:{isDemo:boolean}){
  const r=useData<Data[]>('/opportunities',!isDemo),s=useData<Data[]>('/suppliers',!isDemo),
    suggestions=useData<Data[]>('/opportunities/suggestions',!isDemo),a=useAction();
  const [editing,setEditing]=useState<Data|null>(null),[filter,setFilter]=useState(''),[check,setCheck]=useState<Data|null>(null);
  const c=useData<Data[]>('/compliance?type=opportunity&id='+encodeURIComponent(check?.id??''),Boolean(check));
  const records=isDemo?[]:r.data;
  const items=records?.filter(g=>!filter||g.kind===filter);
  return <>
    <PageHead title="Hidden Gems" subtitle="Repérez les lots rares et les partenaires à fort potentiel." actions={<button className="btn primary" disabled={isDemo} onClick={()=>setEditing({kind:'lot'})}><Plus size={16}/> Opportunité</button>}/>
    <Feedback error={a.error||r.error}/>
    <div className="tabs">{[['','Tout'],['lot','Lots ponctuels'],['partner','Partenaires stratégiques']].map(([value,label])=><button key={value} className={value===filter?'active':''} onClick={()=>setFilter(value)}>{label}</button>)}</div>
    {!items?<Loading/>:items.length===0?<div className="panel"><Empty icon={<Gem size={22}/>}>Aucune opportunité documentée dans cette vue.</Empty></div>:
      <div className="split">{items.map(g=><Section key={g.id} title={g.title} action={<Badge tone={g.confirmed?'green':'gold'}>{g.confirmed?'Offre confirmée':'Piste prometteuse'}</Badge>}>
        <div className="padded stack"><strong>{g.supplier}</strong><Badge tone={g.purchaseReady?'green':'red'}>{g.purchaseReady?'Contrôles renseignés':'Recommandation d’achat bloquée'}</Badge>
          <div className="details-list">{Object.entries(g.facts).filter(([,v])=>v).map(([key,v])=><div key={key}><span>{gemFields[key]}</span><strong>{String(v)}</strong></div>)}</div>
          <div className="page-actions"><button className="btn" onClick={()=>setEditing(g)}>Modifier</button><button className="btn" onClick={()=>setCheck(g)}>Conformité</button></div>
        </div></Section>)}</div>}
    {suggestions.data?.length?<div className="spaced"><Section title="Pistes détectées dans les catalogues">
      <div className="stack padded">{suggestions.data.map(p=><div className="record row" key={p.id}>
        <span><strong>{[p.brand,p.name].filter(Boolean).join(' · ')}</strong><small>{p.supplier} · {p.unit_price} {p.currency||'devise inconnue'}</small></span>
        <button className="btn" onClick={()=>setEditing({supplier_id:p.supplier_id,title:p.name||p.reference||p.brand,
          kind:p.category==='Déstockeur'?'lot':'partner',facts:{quote_id:p.id,price:p.unit_price+' '+p.currency,
            quantity:p.quantity?.toString()||'',moq:p.moq?.toString()||'',evidence:'Catalogue : '+p.document}})}>Examiner</button>
      </div>)}</div>
    </Section></div>:null}
    {editing&&<Modal title="Documenter une opportunité" close={()=>setEditing(null)}>
      <Feedback error={a.error}/>
      <Form busy={a.busy} onSubmit={form=>void a.act(async()=>{
        const facts=Object.fromEntries(Object.keys(gemFields).map(key=>[key,form.get(key)]));
        await api('/opportunities','POST',{...Object.fromEntries(form),id:editing.id,
          facts:{...facts,quote_id:editing.facts?.quote_id},confirmed:form.has('confirmed')});
        r.refresh();suggestions.refresh();setEditing(null);
      })}><div className="form-grid">
        <Field label="Intitulé" name="title" value={editing.title} required/>
        {editing.id?<input type="hidden" name="supplier_id" value={editing.supplier_id}/>:<Select label="Fournisseur" name="supplier_id" value={editing.supplier_id}>
          <option value="">Choisir un fournisseur</option>{s.data?.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</Select>}
        <Select label="Type" name="kind" value={editing.kind}><option value="lot">Lot ponctuel</option><option value="partner">Partenaire stratégique</option></Select>
        {Object.entries(gemFields).map(([name,label])=><Field key={name} name={name} label={label} value={editing.facts?.[name]}/>)}
      </div><label className="checkbox"><input type="checkbox" name="confirmed" defaultChecked={Boolean(editing.confirmed)}/> Offre commerciale confirmée et documentée</label></Form>
    </Modal>}
    {check&&<Modal title={'Conformité · '+check.title} close={()=>setCheck(null)}>
      <Feedback error={c.error}/>{c.data?<Compliance id={check.id} type="opportunity" checks={c.data} refresh={()=>{c.refresh();r.refresh();}}/>:<Loading/>}
    </Modal>}
  </>;
}

const costFields:Record<string,string>={purchase:'Prix d’achat unitaire (€)',quantity:'Quantité achetée',shipping:'Transport total (€)',
  customs:'Douane (€)',packaging:'Emballage par unité (€)',fixed:'Autres frais fixes (€)',vat:'TVA des achats (%)',
  saleVat:'TVA sur les ventes (%)',loss:'Pertes (%)',unsold:'Stock invendu (%)',returns:'Retours (%)'};
const channels=['Whatnot','TikTok Shop','Amazon'];
export function Profitability(){
  const [results,setResults]=useState<{channel:string;result:ReturnType<typeof margin>}[]>([]);
  const a=useAction();
  return <>
    <PageHead title="Rentabilité" subtitle="Comparez vos scénarios avec vos prix et commissions réellement renseignés."/>
    <Feedback error={a.error}/>
    <div className="split profitability">
      <Section title="Coûts et hypothèses"><div className="padded">
        <Form label="Calculer les scénarios" busy={a.busy} onSubmit={form=>void a.act(async()=>{
          const base=Object.fromEntries(Object.keys(costFields).map(key=>[key,Number(form.get(key))]));
          const enabled=channels.filter(channel=>form.has('use:'+channel));
          if(!enabled.length)throw new Error('Sélectionnez un canal de vente.');
          setResults(enabled.map(channel=>({channel,result:margin({...base,recoverVat:form.has('recover'),
            sale:Number(form.get('sale:'+channel)),commission:Number(form.get('fee:'+channel)),payment:Number(form.get('payment:'+channel))})})));
        })}>
          <div className="form-grid">{Object.entries(costFields).map(([name,label])=><Field key={name} name={name} label={label}
            type="number" step={name==='quantity'?1:'.01'} min={name==='quantity'?1:0} max={Number(name.endsWith('Vat')||['vat','loss','unsold','returns'].includes(name))?100:undefined}
            value={name==='quantity'?1:0} required/>)}</div>
          <label className="checkbox"><input type="checkbox" name="recover"/> TVA des achats récupérable</label>
          {channels.map((channel,index)=><div className="record stack" key={channel}>
            <label className="checkbox"><input type="checkbox" name={'use:'+channel} defaultChecked={index===0}/> {channel}</label>
            <div className="form-grid three">
              <Field label="Prix TTC (€)" name={'sale:'+channel} type="number" step=".01" min={0} value={0}/>
              <Field label="Commission (%)" name={'fee:'+channel} type="number" step=".01" min={0} max={100} value={0}/>
              <Field label="Paiement (%)" name={'payment:'+channel} type="number" step=".01" min={0} max={100} value={0}/>
            </div>
          </div>)}
        </Form>
      </div></Section>
      <div className="stack">{results.length?results.map(({channel,result:r})=><Section title={channel} key={channel} action={<Badge tone={r.net>=0?'green':'red'}>{euro(r.net)} après frais</Badge>}>
        <div className="action-list">{Object.entries({'Coût unitaire':euro(r.unit),Investissement:euro(r.investment),
          'Chiffre d’affaires potentiel TTC':euro(r.revenue),'Marge brute':euro(r.gross),'Marge après frais':euro(r.net),
          'Taux de marge sur ventes':r.margin===null?'—':(r.margin*100).toFixed(1)+' %',
          'Volume vendu attendu':r.sold.toFixed(1),'Seuil de rentabilité':r.breakEven===null?'Non atteignable':r.breakEven+' ventes'}).map(([label,value])=>
          <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      </Section>):<Section title="Résultats" action={<Scale size={18}/>}><Empty icon={<Calculator size={23}/>}>Renseignez vos coûts et lancez le calcul.</Empty></Section>}</div>
    </div>
  </>;
}
