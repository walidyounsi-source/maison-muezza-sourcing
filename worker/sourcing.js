import {AppError,audit,lease,q,reserve,row,rows,run} from './db.js';
import {afterDays,day,domain,key,list,makeQueries,MARKET,normalize,now,supplierInput,text,url,uuid} from './domain.js';
import {lotEvidence,lotQueries} from './lots.js';
import {verificationSubject,writeVerification} from './verification.js';

export const REGISTRY = 'https://recherche-entreprises.api.gouv.fr/search';
const AGENT = 'MuezzaSourcing';

export function approvedSource(env,sourceUrl) {
  const clean=url(sourceUrl);
  if (!clean) return '';
  const host=new URL(clean).hostname;
  if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(host) ||
      /\.(?:local|internal|localhost|test|invalid)$/.test(host)) return '';
  const allow=new Set(list(env.SOURCE_HOSTS).map(s=>s.toLowerCase()));
  if (env.ENABLE_FR_REGISTRY==='1') allow.add(new URL(REGISTRY).hostname);
  if(env.ENABLE_EU_REGISTRY==='1'&&['https://data.brreg.no/enhetsregisteret/api/enheter','https://avoindata.prh.fi/opendata-ytj-api/v3/companies'].includes(clean.split('?')[0]))return clean;
  return allow.has(host)?clean:'';
}

export function evidenceText(raw) {
  return String(raw??'').replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi,' ')
    .replace(/<[^>]*>/g,' ').replace(/&(?:amp|nbsp|quot|apos|lt|gt|#39);/g,s=>({
      '&amp;':'&','&nbsp;':' ','&quot;':'"','&apos;':"'",'&#39;':"'",'&lt;':'<','&gt;':'>',
    })[s]).replace(/\s+/g,' ').trim();
}

export function robotRules(contents,path) {
  const groups=[];
  let group={agents:[],rules:[],delay:0};
  for (const raw of contents.split(/\r?\n/).slice(0,2000)) {
    const [tag,...rest]=raw.split('#')[0].split(':');
    const value=rest.join(':').trim();
    switch(tag.trim().toLowerCase()) {
      case 'user-agent':
        if (group.rules.length||group.delay) {groups.push(group);group={agents:[],rules:[],delay:0};}
        group.agents.push(value.toLowerCase());
        break;
      case 'allow': case 'disallow':
        if(value) group.rules.push([tag.trim().toLowerCase(),value]);
        break;
      case 'crawl-delay': group.delay=Math.max(group.delay,Number(value)||0);break;
    }
  }
  groups.push(group);
  const own=groups.filter(g=>g.agents.includes(AGENT.toLowerCase()));
  const selected=own.length?own:groups.filter(g=>g.agents.includes('*'));
  const rules=selected.flatMap(g=>g.rules).filter(([,pattern])=>{
    const end=pattern.endsWith('$');
    const string=end?pattern.slice(0,-1):pattern;
    if(string.length>300||string.split('*').length>5) return true;
    const regex=string.split('*').map(p=>p.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('.*');
    return new RegExp('^'+regex+(end?'$':'')).test(path);
  }).sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0]));
  return {allowed:rules[0]?.[0]!=='disallow',delay:Math.max(0,...selected.map(g=>g.delay))};
}

async function bodyLimit(response,limit) {
  const reader=response.body?.getReader();
  if (!reader) return '';
  let size=0, contents='';
  const decode=new TextDecoder();
  for (;;) {
    const {value,done}=await reader.read();
    if (done) return contents+decode.decode();
    size+=value.byteLength;
    if(size>limit) {await reader.cancel();throw new Error('Document source trop volumineux');}
    contents+=decode.decode(value,{stream:true});
  }
}

async function sourceRequest(env,target,limit,etag,manual=false) {
  if (!approvedSource(env,target)) throw new Error('Domaine absent de la liste SOURCE_HOSTS');
  if (!await reserve(env,'source',limit)) throw new Error('Quota sources atteint');
  const headers={'User-Agent':AGENT+'/1.0','Accept':'application/json, application/xml, text/html, text/plain'};
  if(etag) headers['If-None-Match']=etag;
  if(!manual&&(await row(env,'SELECT automation_paused FROM settings WHERE id=1')).automation_paused)
    throw new AppError(409,'Automatisations suspendues');
  return fetch(target,{redirect:'manual',headers,signal:AbortSignal.timeout(6000)});
}

export function retryAt(header,failures,date=Date.now(),random=Math.random) {
  const value=header?.trim();
  const supplied=/^\d+$/.test(value??'')?date+Number(value)*1000:Date.parse(value??'');
  const backoff=Math.min(6*3600000,15*60000*2**Math.min(failures,5));
  const until=Number.isFinite(supplied)&&supplied<=8.64e15
    ?Math.max(date+60000,supplied):date+backoff*(1+random()*0.2);
  return new Date(until).toISOString();
}

function httpError(response) {
  const error=new Error('Source HTTP '+response.status);
  error.status=response.status;
  error.retryAfter=response.headers.get('retry-after');
  return error;
}

export async function verifyFrenchRegistry(env,supplier,actor){
  if(env.ENABLE_FR_REGISTRY!=='1'||supplier.country!=='FR'||!/^\d{9}(?:\d{5})?$/.test(supplier.registry))
    throw new AppError(409,'L’Annuaire des Entreprises doit être activé et la fiche doit contenir un SIREN ou SIRET français.');
  const result=await lease(env,'registry:'+supplier.id,45,async()=>{
    const subject=await verificationSubject(env,supplier.id,'registry',supplier.updated_at);
    if(!subject)throw new AppError(409,'La fiche a changé. Actualisez-la avant le contrôle.');
    if(await row(env,`SELECT 1 FROM supplier_verifications WHERE supplier_id=? AND criterion='registry' AND provider='registry'
      AND subject=? AND checked_at>?`,supplier.id,subject,new Date(Date.now()-3600000).toISOString()))return {cached:true};
    const target=REGISTRY+'?'+new URLSearchParams({q:supplier.registry,per_page:'4'});
    const host=new URL(target).host;
    const settings=await row(env,'SELECT source_limit FROM settings WHERE id=1');
    if(await row(env,'SELECT 1 FROM source_backoff WHERE host=? AND until_at>?',host,now()))
      throw new AppError(429,'L’Annuaire est temporairement en attente.');
    let evidence={state:'unavailable',source_url:target,note:'Aucune correspondance publique exacte trouvée. Vérifiez le numéro.'};
    try{
      const response=await sourceRequest(env,target,settings.source_limit,null,actor.role!=='cron');
      if(!response.ok)throw httpError(response);
      const data=JSON.parse(await bodyLimit(response,96000));
      if(!Array.isArray(data.results))throw new Error('Résultat du registre indisponible');
      const item=data.results.find(match=>String(match.siren)===supplier.registry.slice(0,9)&&
        (supplier.registry.length===9||[match.siege,...(match.matching_etablissements??[])].some(site=>site?.siret===supplier.registry)));
      if(item?.statut_diffusion==='O'){
        const legal=text(item.nom_raison_sociale||item.nom_complet,200);
        const declared=supplier.legal_key||key(supplier.name);
        const created=/^\d{4}-\d{2}-\d{2}$/.test(item.date_creation??'')?' · créée le '+item.date_creation:'';
        evidence.source_url='https://annuaire-entreprises.data.gouv.fr/entreprise/'+supplier.registry.slice(0,9);
        if(item.etat_administratif==='C')evidence={...evidence,state:'concern',note:'Le registre indique une entreprise cessée.'};
        else if(item.etat_administratif==='A'&&legal&&declared!==key(legal))evidence={...evidence,state:'concern',note:'Le nom déclaré diffère du registre · '+legal};
        else if(item.etat_administratif==='A'&&legal)evidence={...evidence,state:'verified',note:'Entreprise active · '+legal+created};
        else evidence.note='Le résultat ne permet pas de confirmer l’activité et l’identité.';
      }
    }catch(error){
      if(error instanceof AppError)throw error;
      if(error.status===429||error.status===503||error.retryAfter)await run(env,`INSERT INTO source_backoff VALUES (?,?)
        ON CONFLICT(host) DO UPDATE SET until_at=max(until_at,excluded.until_at)`,host,retryAt(error.retryAfter,0));
      evidence.note='Registre indisponible lors du contrôle.';
    }
    await writeVerification(env,supplier.id,'registry',{...evidence,provider:'registry',observed_on:day()},subject);
    await audit(env,actor.role,'supplier.registry.'+evidence.state,supplier.id);
    return {state:evidence.state};
  });
  if(!result)throw new AppError(409,'Un contrôle du registre est déjà en cours.');
  return result;
}

async function sourceRobots(env,target,limit) {
  const cached=await row(env,'SELECT body FROM source_robots WHERE host=? AND expires_at>?',target.host,now());
  if(cached) return cached.body;
  const response=await sourceRequest(env,target.origin+'/robots.txt',limit);
  if(!response.ok&&response.status!==404&&response.status!==410) throw httpError(response);
  const body=response.ok?await bodyLimit(response,24000):'';
  await run(env,`INSERT INTO source_robots VALUES (?,?,?) ON CONFLICT(host) DO UPDATE SET
    body=excluded.body,expires_at=excluded.expires_at`,target.host,body,afterDays(now(),1));
  return body;
}

function relativeLink(value,base) {
  try { return url(new URL(value,base).href); } catch { return ''; }
}

export function extractSource(kind,raw,base,brands) {
  if (kind==='registry') {
    const data=JSON.parse(raw);
    return (data.results??[]).slice(0,4).flatMap(entry=>{
      const activities = [entry.activite_principale,...(entry.siege?.liste_enseignes??[])].join(' ');
      if ((entry.etat_administratif&&entry.etat_administratif!=='A')||(entry.statut_diffusion&&entry.statut_diffusion!=='O')||!entry.siren || !/^(46\.45|46\.46|20\.42)/.test(activities)) return [];
      const official='https://annuaire-entreprises.data.gouv.fr/entreprise/'+encodeURIComponent(entry.siren);
      return [{url:official,title:entry.nom_complet,excerpt:'Registre public — activité '+entry.activite_principale,
        registryProof:entry.etat_administratif==='A'&&entry.statut_diffusion==='O'?text(entry.nom_raison_sociale??entry.nom_complet,200):'',
        supplier:{name:entry.nom_complet,legal_name:entry.nom_raison_sociale??entry.nom_complet,
          country:'FR',category:activities.startsWith('20.42')?'Fabricant':
            activities.startsWith('46.46')?'Pharmacie / parapharmacie':'Grossiste',registry:entry.siren,
          details:{city:entry.siege?.libelle_commune,address:entry.siege?.adresse}}}];
    });
  }
  if (kind==='directory') {
    const data=JSON.parse(raw);
    if(!Array.isArray(data.suppliers)) throw new Error('Flux JSON attendu avec suppliers[]');
    return data.suppliers.slice(0,4).flatMap(entry=>{
      const website=url(entry.website), title=text(entry.name,200);
      if(!website||!title) return [];
      // A third-party directory is a lead. Its emails require human verification.
      const lots=Array.isArray(entry.lots)?entry.lots.slice(0,2).flatMap(item=>{
        const link=item?.url?relativeLink(item.url,website):'',name=text(item?.name,200);
        return link&&name&&link!==website?[{url:link,title:name,excerpt:text(item.description,500)}]:[];
      }):[];
      return [{url:website,title,excerpt:text(entry.description,500),supplier:{...entry,
        website, status:'À vérifier',published:0,favorite:0},lots,products:Array.isArray(entry.products)?entry.products.slice(0,2):[]}];
    });
  }
  if (kind==='rss'||kind==='sitemap') {
    const entries=kind==='sitemap'?[...raw.matchAll(/<loc[^>]*>([\s\S]*?)<\/loc>/gi)]:
      [...raw.matchAll(/<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi)];
    return entries.slice(0,10).flatMap(([,part])=>{
      const value=kind==='sitemap'?part:(part.match(/<link[^>]*>([^<]+)<\/link>/i)?.[1]??
        part.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1]);
      const link=value?relativeLink(evidenceText(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')),base):'';
      const title=text(evidenceText(part.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1])||link,220);
      const excerpt=text(evidenceText((part.match(/<(?:description|summary)\b[^>]*>([\s\S]*?)<\/(?:description|summary)>/i)?.[1]??'')
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')),500);
      return link?[{url:link,title,excerpt}]:[];
    });
  }
  const doc=evidenceText(raw);
  const title=text(evidenceText(raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]),200);
  const heading=evidenceText(raw.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]);
  const main=text(evidenceText(raw.match(/<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)>/i)?.[1]),900);
  const evidence=text([heading,main].filter(Boolean).join(' — '),1000);
  const found=brands.filter(b=>normalize(doc).includes(normalize(b.name))).map(b=>b.name);
  const leads=[...raw.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .slice(0,60).flatMap(([,href,label])=>{
      const link=relativeLink(href,base), name=text(evidenceText(label),200);
      return link&&link!==base&&name.length>2 && (/distribut|grossist|wholesale|exposant|stock|supplier|marque|brand|recommand/i.test(name)||lotEvidence(name,'').kinds.length)
        ?[{url:link,title:name,excerpt:'Lien publié sur '+new URL(base).hostname}]:[];
    });
  const result=title?[{url:base,title,excerpt:text([found.join(', '),doc].filter(Boolean).join(' — '),500)}]:[];
  const products=[];
  for (const match of [...raw.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].slice(0,5)) {
    let entry;
    try {entry=JSON.parse(match[1]);} catch {continue;}
    const nodes=Array.isArray(entry)?entry:entry?.['@graph']??[entry];
    if(!Array.isArray(nodes)) continue;
    for (const company of nodes.slice(0,10)) {
      if (!company||typeof company!=='object') continue;
      const types=[company['@type']].flat();
      if(types.includes('Product')&&company.name&&products.length<8) {
        const brand=typeof company.brand==='string'?company.brand:company.brand?.name;
        products.push({name:company.name,brand,reference:company.sku,
          ean:company.gtin13||company.gtin14||company.gtin,category:company.category});
      }
      if (!['Organization','LocalBusiness','WholesaleStore'].some(kind=>types.includes(kind))
        ||!company.name||result[0]?.supplier||
        !(/grossist|wholesale|distribut|stocklot|destock|ingrosso|großhandel|mayorista/i.test(doc))) continue;
      const website=relativeLink(company.url||base,base);
      if (!website||domain(website)!==domain(base)) continue;
      const contact=text(company.email,254).replace(/^mailto:/i,'');
      const published=contact&&raw.toLowerCase().includes('mailto:'+contact.toLowerCase());
      result[0]={url:base,title:company.name,excerpt:text(doc,500),supplier:{
        name:company.name,legal_name:company.legalName,website,
        country:typeof company.address?.addressCountry==='string'?company.address.addressCountry:'',
        brands:found.join(', '),category:'Grossiste',email:published?contact:'',published,
        details:{contactEvidence:published?base:'',city:company.address?.addressLocality,address:company.address?.streetAddress,
          phone:company.telephone,vat:company.vatID},
      }};
    }
  }
  if(result[0]){
    result[0].lotTitle=title;
    result[0].lotExcerpt=evidence;
  }
  if(result[0]&&products.length) result[0].products=products;
  return [...result,...leads.slice(0,6)];
}

export function sourcingQueries(brands,countries,focus){
  const specific=countries.flatMap((country,countryIndex)=>{
    const language=MARKET[country]?.[0]??'en';
    const terms=lotQueries[language]??lotQueries.en;
    return terms.map((term,index)=>({query:term,country,language:lotQueries[language]?language:'en',specific:true,rank:index*2+countryIndex}));
  });
  return [...makeQueries(brands,countries,focus),...specific];
}

export function storeLead(env,{url:target,title,excerpt,supplier,source,query,checked,lotTitle=title,lotExcerpt=excerpt,inspect=true}){
  const {kinds,resale}=inspect?lotEvidence(lotTitle,lotExcerpt):{kinds:[],resale:null};
  const observed=kinds.length||resale?checked:null;
  const replaceLot='excluded.lot_observed_at IS NOT NULL OR (excluded.source_id IS NOT NULL AND excluded.source_id=search_results.lot_source_id)';
  return run(env,`INSERT INTO search_results(id,url,title,excerpt,supplier_id,source_id,created_at,term,lot_kinds,resale_signal,lot_observed_at,lot_evidence,lot_source_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(url) DO UPDATE SET
    supplier_id=coalesce(excluded.supplier_id,search_results.supplier_id),
    ${['lot_kinds','resale_signal','lot_observed_at','lot_evidence','lot_source_id'].map(field=>`${field}=CASE WHEN ${replaceLot} THEN excluded.${field} ELSE search_results.${field} END`).join(',')}`,
  uuid(),target,text(title,220)||target,text(excerpt,500),supplier,source,checked,query,JSON.stringify(kinds),resale,observed,
  observed?text([lotTitle,lotExcerpt].filter(Boolean).join(' — '),1000):null,observed?source:null);
}

const supplierFields = ['name','legal_name','legal_key','website','domain','country','category','email','registry',
  'brands','status','favorite','published','details','score','confidence','risk','reasons'];
const values = s=>supplierFields.map(k=>['details','reasons'].includes(k)?JSON.stringify(s[k]):s[k]);

export async function saveSupplier(env,input,brands,id,allowMatch=false) {
  const s=supplierInput(input,brands);
  if (!s.name) throw new AppError(400,'Nom du fournisseur requis');
  if(id) {
    const changed=await run(env,`UPDATE suppliers SET ${supplierFields.map(k=>k+'=?').join(',')},updated_at=? WHERE id=?`,...values(s),now(),id)
      .catch(error=>{if(/UNIQUE/i.test(error.message)) throw new AppError(409,'Identifiant déjà associé à un fournisseur'); throw error;});
    if(!changed.meta.changes) throw new AppError(404,'Fournisseur introuvable');
    return {id,created:false};
  }
  const inserted=uuid(), at=now();
  const created=await run(env,`INSERT INTO suppliers(id,${supplierFields.join(',')},created_at,updated_at)
    VALUES (${Array(supplierFields.length+3).fill('?').join(',')}) ON CONFLICT DO NOTHING`,inserted,...values(s),at,at);
  if(created.meta.changes) return {id:inserted,created:true};
  if (!allowMatch) throw new AppError(409,'Ce fournisseur existe déjà');
  const matches=await rows(env,`SELECT id FROM suppliers WHERE (domain=? AND domain<>'') OR (email=? AND email<>'')
    OR (country=? AND registry=? AND registry<>'') OR (country=? AND legal_key=? AND legal_key<>'') LIMIT 2`,
    s.domain,s.email,s.country,s.registry,s.country,s.legal_key);
  if(matches.length!==1) throw new AppError(409,'Plusieurs fiches correspondent à ces identifiants');
  return {id:matches[0].id,created:false};
}

const nordic={'no-beauty':'NO','fi-beauty':'FI'};
function registryPage(source,raw,page,brands) {
  const data=JSON.parse(raw);
  if(source.id==='no-beauty'){
    if(!data.page)throw new Error('Réponse Brønnøysund invalide');
    const entries=(data._embedded?.enheter??[]).flatMap(r=>{
      const id=r.organisasjonsnummer;
      if(!/^\d{9}$/.test(id)||r.organisasjonsform?.kode!=='AS'||r.naeringskode1?.kode!=='46.450'||
        r.konkurs||r.underAvvikling||r.underTvangsavviklingEllerTvangsopplosning||!r.navn)return [];
      return [{url:'https://data.brreg.no/enhetsregisteret/api/enheter/'+id,title:r.navn,
        registryProof:text(r.navn,200),
        excerpt:'Brønnøysundregistrene · 46.450 · '+(r.aktivitet||[]).join(' '),
        supplier:{name:r.navn,legal_name:r.navn,country:'NO',category:'Grossiste',registry:id,status:'À vérifier'}}];
    });
    return {entries,next:page<data.page.totalPages?page+1:1};
  }
  if(source.id==='fi-beauty'){
    if(!Array.isArray(data.companies))throw new Error('Réponse PRH invalide');
    const offset=((page-1)%25)*4;
    const entries=data.companies.slice(offset,offset+4).flatMap(r=>{
      const id=r.businessId?.value,name=r.names?.find(n=>n.type==='1'&&!n.endDate)?.name;
      if(!/^\d{7}-\d$/.test(id)||!name||r.mainBusinessLine?.type!=='46450'||r.status!=='2'||r.tradeRegisterStatus!=='1'||
        !r.companyForms?.some(f=>f.type==='16'&&!f.endDate)||r.companySituations?.some(s=>!s.endDate))return [];
      return [{url:'https://avoindata.prh.fi/opendata-ytj-api/v3/companies?businessId='+id,title:name,
        registryProof:text(name,200),
        excerpt:'PRH Finlande · 46450 · commerce de gros de parfums et cosmétiques',
        supplier:{name,legal_name:name,country:'FI',category:'Grossiste',registry:id,status:'À vérifier'}}];
    });
    return {entries,next:page*4<data.totalResults?page+1:1};
  }
  if(!Array.isArray(data.results))throw new Error('Réponse Annuaire invalide');
  const entries=extractSource('registry',raw,source.url,brands);
  for(const entry of entries){
    entry.supplier.status='À vérifier';
    if(source.id==='fr-lots'&&/destock/i.test(normalize(entry.title)))entry.supplier.category='Déstockeur';
  }
  return {entries,next:page<Math.min(100,data.total_pages)?page+1:1};
}

async function registryQuery(env,source,settings,brands) {
  const history=await rows(env,`SELECT h.*,
    coalesce(sum(CASE WHEN r.state='Écartée' OR s.status IN ('Exclu','Non intéressé','Ne plus contacter') THEN -2
      WHEN s.favorite=1 OR s.status IN ('Qualifié','Fournisseur validé','Fournisseur actif','Opportunité intéressante') THEN 2
      ELSE 0 END),0) AS feedback
    FROM registry_terms h LEFT JOIN search_results r ON r.source_id=h.source_id AND r.term=h.term
    LEFT JOIN suppliers s ON s.id=r.supplier_id WHERE h.source_id=? GROUP BY h.term`,source.id);
  const known=new Map(history.map(item=>[normalize(item.term),item]));
  if(nordic[source.id]){
    const query='Commerce de gros · parfums et cosmétiques';
    const previous=known.get(normalize(query));
    if(previous?.page===1&&previous.checked_at>afterDays(now(),-14))return;
    return {query,country:nordic[source.id],language:source.id==='fi-beauty'?'fi':'no',page:previous?.page||1};
  }
  const terms=source.id==='fr-lots'?['destockage','surstock','liquidation','lots','miniatures','fins de série','hors catalogue','formats voyage','coffrets','produits d’accueil','stocks dormants','anciennes collections','packaging']:[settings.focus,'cosmetique','beauté','parfums','dermocosmetique','soins','cosmetics','nature','laboratoire',
    ...brands.map(b=>b.name)].filter(Boolean);
  const explore=source.attempts%3===2;
  const candidates=terms.map((query,index)=>{
    const past=known.get(normalize(query));
    const age=past?(Date.now()-Date.parse(past.checked_at))/86400000:Infinity;
    const page=past?.page||1;
    const score=past?past.fresh+Math.max(-4,Math.min(4,past.feedback))+age/7:explore?100:2;
    return {query,country:'FR',language:'fr',score:score-index/1000,page,age};
  });
  return candidates.filter(item=>item.age>=(item.page===1?14:0.5)).sort((a,b)=>b.score-a.score)[0];
}

async function chooseQuery(env,source,settings,brands) {
  if(source.kind==='registry')return registryQuery(env,source,settings,brands);
  const history=await rows(env,'SELECT query,country,hits,error FROM search_queries WHERE source_id=? ORDER BY attempted_at DESC LIMIT 1500',source.id);
  const used=new Set(history.filter(r=>!r.error).map(r=>normalize(r.query)+'|'+r.country));
  const stats=new Map();
  for(const entry of history){
    if(entry.error) continue;
    const past=stats.get(entry.country)||{hits:0,attempts:0};
    stats.set(entry.country,{hits:past.hits+entry.hits,attempts:past.attempts+1});
  }
  const terms=sourcingQueries(brands,source.country?[source.country]:list(settings.countries),settings.focus);
  const exploration=source.attempts%4===3;
  const rank=item=>{
    const past=stats.get(item.country)||{hits:0,attempts:0};
    return item.rank-(exploration?Math.max(0,8-past.attempts)*5:Math.min(10,4*past.hits/(past.attempts+2)));
  };
  const preferred=source.attempts%2===1;
  const available=terms.filter(r=>!used.has(normalize(r.query)+'|'+r.country)).sort((a,b)=>rank(a)-rank(b));
  return available.find(item=>Boolean(item.specific)===preferred)??available[0];
}

export async function search(env,{manual=false,slot,roundStart,actor='cron'}={}) {
  const id=slot||uuid();
  return lease(env,'sourcing',90,async()=>{
    const settings=await row(env,'SELECT * FROM settings WHERE id=1');
    if(settings.automation_paused){
      if(manual)throw new AppError(409,'Automatisations suspendues');
      return null;
    }
    if (!manual&&(await row(env,'SELECT id FROM agent_runs WHERE id=?',id))) return null;
    const started=now();
    if (settings.countries.split(',').includes('FR') && env.ENABLE_FR_REGISTRY==='1') {
      await env.DB.batch([
        q(env,`INSERT OR IGNORE INTO search_strategies(id,name,kind,url,permission,country)
          VALUES ('fr-registry','Annuaire des Entreprises · Grossistes beauté','registry',?,'API publique · 46.45Z','FR')`,REGISTRY),
        q(env,`INSERT OR IGNORE INTO search_strategies(id,name,kind,url,permission,country)
          VALUES ('fr-makers','Annuaire des Entreprises · Fabricants beauté','registry',?,'API publique · 20.42Z','FR')`,REGISTRY+'?activite_principale=20.42Z'),
      ]);
    }
    const brands=await rows(env,'SELECT * FROM brands WHERE active=1 ORDER BY priority,name LIMIT 100');
    const exploration=Math.floor(Date.now()/900000)%4===3;
    const sources=await rows(env,`SELECT s.* FROM search_strategies s WHERE active=1 AND
      (cooldown_until IS NULL OR cooldown_until<=?) AND (last_at IS NULL OR last_at<=?)
      AND (country='' OR instr(','||?||',',','||country||',')>0)
      AND NOT EXISTS (SELECT 1 FROM source_backoff b WHERE b.until_at>? AND substr(s.url,9)||'/' LIKE b.host||'/%')
      ORDER BY CASE WHEN ? THEN coalesce(last_at,'') END ASC,
      CASE WHEN country='FR' AND kind<>'registry' THEN 0
        WHEN country='FR' OR kind='registry' THEN 1 ELSE 2 END,
      (attempts=0) DESC,CASE WHEN kind='registry' THEN coalesce(last_at,'') END ASC,
      (hits+1.0)/(attempts+2.0) DESC,coalesce(last_at,'') ASC LIMIT 12`,
      started,new Date(Date.now()-15*60000).toISOString(),settings.countries,started,Number(exploration));
    await env.DB.batch([
      q(env,"UPDATE agent_runs SET state='Interrompu',finished_at=? WHERE kind IN ('Manuel','Planifié') AND state='En cours' AND started_at<?",
        started,new Date(Date.now()-120000).toISOString()),
      q(env,'INSERT INTO agent_runs(id,kind,state,started_at) VALUES (?,?,?,?)',id,manual?'Manuel':'Planifié','En cours',started),
    ]);
    let found=0, errors=0, requests=0, paused=false;
    const messages=[];
    const prior=(await row(env,"SELECT count FROM quota_usage WHERE day=? AND unit='source'",day()))?.count??0;
    const recentHosts=roundStart?new Set((await rows(env,'SELECT url FROM search_strategies WHERE last_at>=?',roundStart))
      .map(source=>new URL(source.url).host)):new Set();
    for (const source of sources) {
      if(requests>errors||requests>=2||prior>=settings.source_limit) break;
      if(!approvedSource(env,source.url)) continue;
      const target=new URL(source.url);
      if(recentHosts.has(target.host)) continue;
      const searchable=source.kind==='directory'&&target.searchParams.get('muezza_search')==='1';
      target.searchParams.delete('muezza_search');
      const query=source.kind==='registry'||searchable?await chooseQuery(env,source,settings,brands):
        {query:source.url,country:'',language:''};
      if(!query) continue;
      if(searchable) {
        target.searchParams.set('q',query.query);target.searchParams.set('country',query.country);
        target.searchParams.set('language',query.language);
      }
      if(nordic[source.id]){
        target.searchParams.set('page',String(source.id==='fi-beauty'?Math.ceil(query.page/25):query.page-1));
      }else if(source.kind==='registry') {
        target.searchParams.set('q',query.query);target.searchParams.set('per_page','4');
        target.searchParams.set('etat_administratif','A');
        target.searchParams.set('activite_principale',source.id==='fr-makers'?'20.42Z':'46.45Z');
        target.searchParams.set('page',String(query.page));
      }
      requests++;
      recentHosts.add(target.host);
      let hits=0, nextPage=1, error=null, cooldown=afterDays(started,1), etag=source.etag;
      try {
        if(source.kind!=='registry'){
          const robots=await sourceRobots(env,target,settings.source_limit);
          const rules=robotRules(robots,target.pathname+target.search);
          if(!rules.allowed) throw new Error('Chemin interdit par robots.txt');
          if(rules.delay>0) throw new Error('Délai robots.txt détecté — utiliser une API autorisée ou un import');
        }
        const response=await sourceRequest(env,target.href,settings.source_limit,source.kind==='registry'||searchable?null:etag);
        if(response.status!==304){
          if(!response.ok) throw httpError(response);
          const raw=await bodyLimit(response,source.id==='fi-beauty'?800000:96000);
          const page=source.kind==='registry'?registryPage(source,raw,query.page,brands):null;
          if(page)nextPage=page.next;
          const extracted=page?.entries??extractSource(source.kind,raw,source.url,brands);
          for (const entry of extracted.slice(0,5)) {
            const checked=now();
            let supplier=null;
            if(entry.supplier) {
              supplier=await saveSupplier(env,entry.supplier,brands,null,true);
              if(supplier.created) found++;
              await run(env,`INSERT INTO supplier_sources VALUES (?,?,?,?)
                ON CONFLICT(supplier_id,url) DO UPDATE SET checked_at=excluded.checked_at,excerpt=excluded.excerpt`,
                supplier.id,entry.url,checked,text(entry.excerpt,500));
              if(entry.registryProof){
                const stored=await row(env,'SELECT name,legal_key,country,registry,updated_at FROM suppliers WHERE id=?',supplier.id);
                if(stored.country===entry.supplier.country&&stored.registry===key(entry.supplier.registry)&&
                  (stored.legal_key||key(stored.name))===key(entry.registryProof)){
                  const subject=await verificationSubject(env,supplier.id,'registry',stored.updated_at);
                  if(subject)await writeVerification(env,supplier.id,'registry',{provider:'registry',state:'verified',
                    source_url:entry.url,note:'Identité concordante dans le registre · '+entry.registryProof,observed_on:day()},subject);
                }
              }
            }
            for(const item of (entry.products??[]).slice(0,4)) {
              const name=text(item?.name,200);
              if(!name) continue;
              await run(env,`INSERT INTO products VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(source_url,name,brand,reference)
                DO UPDATE SET observed_at=excluded.observed_at,ean=excluded.ean,category=excluded.category`,
                uuid(),name,text(item.brand,120),text(item.reference,90),text(item.ean,26),text(item.category,100),entry.url,checked);
            }
            for(const lead of [entry,...(entry.lots??[])]){
              await storeLead(env,{...lead,supplier:supplier?.id??null,source:source.id,query:query.query,checked,inspect:source.kind!=='registry'});
              hits++;
            }
          }
          etag=response.headers.get('etag');
        }
        if(source.kind==='registry'||searchable) cooldown=new Date(Date.now()+15*60000).toISOString();
      } catch(cause) {
        if(cause instanceof AppError&&cause.status===409){paused=true;break;}
        errors++;error=text(cause.message,180)||'Échec réseau';
        if(cause.status===429||cause.status===503||cause.retryAfter) {
          cooldown=retryAt(cause.retryAfter,source.consecutive_errors);
          await run(env,`INSERT INTO source_backoff VALUES (?,?) ON CONFLICT(host) DO UPDATE
            SET until_at=max(until_at,excluded.until_at)`,target.host,cooldown);
        } else if(cause.status>=500||cause.name==='TimeoutError'||cause instanceof TypeError) {
          cooldown=retryAt(null,source.consecutive_errors);
        }
      }
      messages.push(source.name+(query.page?' · '+query.query+' p. '+query.page:'')+' : '+(error||hits+' piste(s)'));
      const recorded=now();
      await env.DB.batch([
        ...(query.page&&!error?[q(env,`INSERT INTO registry_terms VALUES (?,?,?,?,?)
          ON CONFLICT(source_id,term) DO UPDATE SET page=excluded.page,fresh=excluded.fresh,checked_at=excluded.checked_at`,
          source.id,query.query,nextPage,found,recorded)]:[]),
        q(env,`INSERT INTO search_queries (id,source_id,query,country,language,attempted_at,hits,error) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(source_id,query,country)
          DO UPDATE SET attempted_at=excluded.attempted_at,hits=excluded.hits,error=excluded.error`,
          uuid(),source.id,query.query,query.country,query.language,recorded,hits,error),
        q(env,`UPDATE search_strategies SET attempts=attempts+1,hits=hits+?,last_at=?,last_error=?,
          cooldown_until=?,etag=?,consecutive_errors=CASE WHEN ? IS NULL THEN 0 ELSE consecutive_errors+1 END WHERE id=?`,
          hits,recorded,error,cooldown,etag,error,source.id),
      ]);
    }
    if(!manual&&!paused&&!requests&&prior<settings.source_limit&&env.ENABLE_FR_REGISTRY==='1'&&list(settings.countries).includes('FR')){
      const stale=await row(env,`SELECT s.* FROM supplier_verification_evidence v JOIN suppliers s ON s.id=v.supplier_id
        WHERE s.country='FR' AND s.status NOT IN ('Exclu','Ne plus contacter','Non intéressé')
        AND length(s.registry) IN (9,14) AND s.registry NOT GLOB '*[^0-9]*'
        AND v.criterion='registry' AND v.provider='registry' AND v.checked_at<
          CASE WHEN v.state='unavailable' THEN ? WHEN v.state='concern' THEN ? ELSE ? END
        ORDER BY v.checked_at LIMIT 1`,afterDays(started,-1),afterDays(started,-30),afterDays(started,-179));
      if(stale){
        try{
          const result=await verifyFrenchRegistry(env,stale,{role:'cron'});
          if(!result.cached){requests++;messages.push('Registre français · contrôle '+result.state);}
        }catch(error){
          if(!(error instanceof AppError))throw error;
          messages.push(error.message);
        }
      }
    }
    const pending=messages.length?null:await row(env,'SELECT min(cooldown_until) AS next FROM search_strategies WHERE active=1 AND cooldown_until>?',started);
    const detail=paused?'Automatisations suspendues pendant ce cycle':messages.join(' · ') || (prior>=settings.source_limit?'Quota de recherche atteint':pending?.next?
      'Sources en pause, prochaine disponibilité à partir du '+pending.next.slice(0,16).replace('T',' ')+' UTC':'Aucune source autorisée prête pour ce cycle');
    const state=paused?'Interrompu':requests?(errors===requests?'Erreur':'Terminé'):'Reporté';
    await run(env,'UPDATE agent_runs SET state=?,finished_at=?,detail=?,found=? WHERE id=?',state,now(),detail,found,id);
    if(manual) await audit(env,actor,'sourcing.run',id);
    return {id,state,detail,found};
  });
}
