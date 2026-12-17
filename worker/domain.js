export const STATUS = [
  'Découvert','À vérifier','Qualifié','À contacter','Brouillon prêt','Contacté','En attente',
  'Relance programmée','Réponse reçue','En discussion','Catalogue reçu','Devis reçu',
  'Opportunité intéressante','Fournisseur validé','Fournisseur actif','Non intéressé',
  'Sans réponse','Exclu','Ne plus contacter',
];
export const CATEGORIES = ['Grossiste','Distributeur officiel','Déstockeur','Importateur / exportateur',
  'Pharmacie / parapharmacie','Parfumerie','Hôtel / spa','Fabricant','Centrale / groupement',
  'Salon / institut','Vente aux enchères','Plateforme B2B','Intermédiaire','Autre'];
export const CHECKS = ['Authenticité','Facture professionnelle','Provenance','Traçabilité','Numéros de lots',
  'Étiquetage','Dates de durabilité','Stockage','Restrictions de revente','Testeurs et mentions Not for resale',
  'Importation et règlement (CE) 1223/2009','Justificatifs marketplace'];
export const BLOCKED_STATUS = ['Non intéressé','Exclu','Ne plus contacter'];
export const EEA = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE'.split(' '));
export const MARKET = {
  FR:['fr','Europe/Paris','grossiste cosmétique','déstockage beauté','produits accueil hôtel','parapharmacie'],
  BE:['fr','Europe/Brussels','grossiste cosmétique','lot déstockage','fournisseur hôtel','parapharmacie'],
  DE:['de','Europe/Berlin','Kosmetik Großhandel','Kosmetik Restposten','Hotelkosmetik','Dermokosmetik'],
  IT:['it','Europe/Rome','cosmetici ingrosso','stock cosmetici','cosmetici albergo','dermocosmesi'],
  ES:['es','Europe/Madrid','cosmética mayorista','liquidación cosmética','amenities hotel','parafarmacia'],
  PT:['pt','Europe/Lisbon','grossista cosméticos','liquidação cosméticos','amenities hotel','dermocosmética'],
  NL:['nl','Europe/Amsterdam','cosmetica groothandel','restpartijen cosmetica','hotelbenodigdheden','huidverzorging'],
  LU:['fr','Europe/Luxembourg','grossiste cosmétique','déstockage soins','cosmétiques hôtel'],
  PL:['pl','Europe/Warsaw','hurtownia kosmetyków','wyprzedaż hurtowa','kosmetyki hotelowe'],
  CZ:['cs','Europe/Prague','velkoobchod kosmetiky','výprodej kosmetiky','hotelová kosmetika'],
  AT:['de','Europe/Vienna','Kosmetik Großhandel','Kosmetik Restposten','Hotelkosmetik'],
  GR:['el','Europe/Athens','χονδρική καλλυντικών','στοκ καλλυντικών','ξενοδοχειακά καλλυντικά'],
  DK:['da','Europe/Copenhagen','kosmetik engros','restpartier kosmetik','hotel kosmetik'],
  SE:['sv','Europe/Stockholm','kosmetik grossist','restpartier hudvård','hotellprodukter'],
  FI:['fi','Europe/Helsinki','kosmetiikka tukku','kosmetiikka poistoerät','hotellikosmetiikka'],
  NO:['no','Europe/Oslo','kosmetikk grossist','restpartier kosmetikk','hotellprodukter'],
  IS:['is','Atlantic/Reykjavik','snyrtivörur heildsala','hótel snyrtivörur'],
  GB:['en','Europe/London','cosmetics wholesale','beauty stocklots','hotel amenities'],
  US:['en','','cosmetics wholesale','beauty stocklots','hotel amenities'],
};
export const text = (value, limit=500) => typeof value === 'string' ? value.trim().slice(0,limit) : '';
export const normalize = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
export const key = value => normalize(value).replace(/[^a-z0-9]/g,'');
export const list = value => text(value,3000).split(',').map(s=>s.trim()).filter(Boolean);
export const email = value => {
  const clean = text(value,254).toLowerCase();
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(clean) ? clean : '';
};
export function url(value) {
  try {
    const parsed = new URL(text(value,1800));
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return '';
    parsed.hash = '';
    return parsed.href;
  } catch { return ''; }
}
export const domain = value => value ? new URL(value).hostname.replace(/^www\./,'') : '';
export const now = () => new Date().toISOString();
export const day = () => now().slice(0,10);
export const afterDays = (date, days) => new Date(new Date(date).getTime() + days*86400000).toISOString();
export const uuid = () => crypto.randomUUID();

export function dateInZone(date, zone) {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:zone,weekday:'short',year:'numeric',
    month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(date);
  return Object.fromEntries(parts.map(({type,value})=>[type,value]));
}

export function sendingWindow(country, timezone, date=new Date()) {
  const zone = text(timezone,80) || MARKET[country]?.[1];
  if (!zone) return false;
  try {
    const {weekday,hour} = dateInZone(date, zone);
    return !['Sat','Sun'].includes(weekday) && Number(hour)>=9 && Number(hour)<17;
  } catch { return false; }
}

export function supplierInput(input, brands) {
  const website = url(input.website);
  const country = text(input.country,2).toUpperCase();
  const details = {};
  for (const field of ['city','address','phone','vat','products','terms','moq','shipsFrance','notes','nextAction',
    'timezone','outreachBasis','recurrence','provenance','priceEvidence','resale','contactEvidence']) {
    details[field] = text(input.details?.[field],field==='notes'?3500:500);
  }
  if(['pending','manual','verified','missing','found'].includes(input.details?.contactSearch))
    details.contactSearch=input.published?'verified':input.details.contactSearch;
  details.contactEvidence = url(details.contactEvidence);
  const rejectedEmail = email(input.email);
  const s = {
    name:text(input.name,200), legal_name:text(input.legal_name,200), legal_key:key(input.legal_name), website,
    domain:domain(website), country:/^[A-Z]{2}$/.test(country)?country:'', category:text(input.category,100),
    email:rejectedEmail, registry:key(text(input.registry,100)), brands:list(input.brands).slice(0,30).join(', '),
    status:STATUS.includes(input.status)?input.status:'Découvert', favorite:input.favorite?1:0,
    published:input.published && rejectedEmail && details.contactEvidence ? 1:0, details,
  };
  return {...s,...qualify(s,brands)};
}

export function qualify(supplier, brands) {
  const wanted = new Map(brands.filter(b=>b.active).map(b=>[normalize(b.name),b.priority]));
  const matches = list(supplier.brands).map(b=>wanted.get(normalize(b))).filter(Boolean);
  const priority = Math.min(...matches);
  const reason = [];
  let score = 0, confidence = 0, risk = 0;
  if (Number.isFinite(priority)) {
    score += [0,42,35,28,21][priority]; reason.push('Marque ciblée documentée');
  }
  if (supplier.category && supplier.category!=='Autre') {score+=23; reason.push('Activité B2B renseignée');}
  if (supplier.country==='FR') score+=17;
  else if (EEA.has(supplier.country)) score+=12;
  if (supplier.published) {score+=10; confidence+=20; reason.push('Coordonnée professionnelle avec source');}
  if (supplier.website) confidence+=20;
  if (supplier.registry) {confidence+=25; reason.push('Immatriculation renseignée');}
  if (supplier.legal_name) confidence+=15;
  if (supplier.details.provenance) confidence+=20;
  else {risk+=25; reason.push('Provenance à vérifier');}
  if (supplier.country && !EEA.has(supplier.country)) {risk+=35; reason.push('Obligations d’importation hors EEE');}
  if (!supplier.country) {risk+=15; reason.push('Pays à vérifier');}
  if (/not for resale|interdit|testeur|tester|sample|échantillon/i.test(supplier.details.resale+' '+supplier.details.products)) {
    risk+=50; reason.push('Restrictions de revente à vérifier');
  }
  if (supplier.details.shipsFrance==='oui') score+=8;
  return {score:Math.min(score,100), confidence, risk:Math.min(risk,100), reasons:reason};
}

export function makeQueries(brands, countries, focus) {
  return countries.flatMap((country,countryIndex)=>{
    const [language,,...terms] = MARKET[country] ?? ['en','','cosmetics wholesale','beauty stocklots','hotel amenities'];
    const targets = brands.filter(b=>b.active).sort((a,b)=>a.priority-b.priority).flatMap(b=>[
      {name:b.name, priority:b.priority},
      ...list(b.ranges).map(range=>({name:b.name+' '+range,priority:b.priority})),
    ]);
    if (focus) targets.unshift({name:focus,priority:1});
    targets.unshift({name:'',priority:3});
    return targets.flatMap(({name,priority})=>terms.map((term,index)=>({
      query:[name,term].filter(Boolean).join(' '), country, language,
      rank:priority*10+countryIndex+index,
    })));
  });
}

export function draft(supplier, signature, kind='initial') {
  const fr = supplier.country==='FR';
  const names = list(supplier.brands).slice(0,3).join(', ');
  const commercial = fr ? {
    'Déstockeur':'Proposez-vous des lots de déstockage ou des fins de série avec facture et provenance documentée ?',
    'Hôtel / spa':'Proposez-vous des formats d’accueil ou miniatures dont la revente est autorisée ?',
    'Pharmacie / parapharmacie':'Quels produits de parapharmacie et quelles conditions proposez-vous aux revendeurs ?',
    'Fabricant':'Travaillez-vous directement avec des revendeurs et proposez-vous un catalogue professionnel ?',
    'Distributeur officiel':'Pouvez-vous partager votre catalogue professionnel et les conditions de distribution en France ?',
  } : {
    'Déstockeur':'Do you offer clearance lots with business invoices and documented provenance?',
    'Hôtel / spa':'Do you supply hotel amenities or miniatures that are eligible for resale?',
    'Pharmacie / parapharmacie':'Could you share your dermocosmetic range and wholesale terms?',
    'Fabricant':'Do you work directly with resellers, and could you share your trade catalogue?',
    'Distributeur officiel':'Could you share your trade catalogue and distribution terms for France?',
  };
  const nuxe = list(supplier.brands).some(b=>normalize(b)==='nuxe');
  let question = commercial[supplier.category] ?? (fr ?
    'Pourriez-vous partager votre catalogue professionnel, vos conditions commerciales et vos éventuelles offres de lots ou de surstocks ?' :
    'Could you share your trade catalogue, wholesale terms and any stock lots or surplus offers available?');
  if (kind==='recommendation') question = fr ?
    'Connaissez-vous un distributeur professionnel que nous pourrions contacter pour ce type de produits ?' :
    'Is there a wholesale distributor you would recommend for this type of product?';
  if (kind==='follow7'||kind==='follow21') question = fr ?
    'Je me permets de revenir vers vous au sujet de notre demande. Auriez-vous un catalogue professionnel ou des lots disponibles à nous présenter ?' :
    'I’m following up on our wholesale enquiry. Do you have a trade catalogue or any stock lots available?';
  const intro = fr ?
    'Je vous contacte pour Maison Muezza, une activité indépendante spécialisée dans la revente de cosmétiques, de soins et de parfumerie, avec une volonté de développement à l’international.' :
    'I’m writing on behalf of Maison Muezza, an independent cosmetics, skincare and fragrance reseller looking to develop international partnerships.';
  const interest = names ? (fr ? 'Nous nous intéressons notamment à '+names+'.' : 'We’re particularly interested in '+names+'.') : '';
  return {subject:fr ? (nuxe?'Renseignements professionnels — Nuxe':'Demande de renseignements professionnels') :
    (nuxe?'Nuxe wholesale enquiry':'Wholesale cosmetics enquiry'),
  body:[fr?'Bonjour,':'Hi,',kind.startsWith('follow')?'':intro,kind==='initial'?interest:'',
    question,fr?'Merci beaucoup,':'Thanks in advance,',signature,
    fr?'Pour ne plus être contacté, répondez « stop ».':
      'If you’d prefer not to hear from us again, just reply “stop”.'].filter(Boolean).join('\n\n')};
}

export function classifyReply(subject, body, headers = {}, hasAttachment = false) {
  const message = normalize(body).split(/\n(?:on |le .+ a ecrit|>+|-----original)/i)[0].slice(0,6000);
  const value = normalize(subject)+' '+message;
  if (/^\s*(stop|unsubscribe)\b(?:[.! ,]*)(?:merci|please)?(?:\n|$)/.test(message) ||
      /desinscri|ne plus (me |nous )?contact|retir(?:er|ez).{0,30}(?:liste|adresse)|remove me|do not contact|ne souhaite(?: pas| plus) recevoir|ne voulons plus recevoir|unsubscribe me/.test(message)) return 'Désinscription';
  if (/mailer-daemon|mail delivery subsystem/i.test(headers.from||'') ||
      /address not found|recipient address rejected|undeliverable|adresse introuvable|delivery status notification/.test(value)) return 'Adresse invalide';
  if (/out of office|absence du bureau|je suis absent|absent jusqu/.test(value)) return 'Absence temporaire';
  if ((headers['auto-submitted'] && headers['auto-submitted']!=='no') || /auto.?reply|reponse automatique/.test(value)) return 'Réponse automatique';
  if (/pas interesse|not interested|ne travaillons pas|decline your/.test(value)) return 'Refus';
  if (/rupture|out of stock|indisponible/.test(value)) return 'Produit indisponible';
  if (/recommandons|recommend contacting|contactez plutot|another distributor/.test(value)) return 'Recommandation d’un autre fournisseur';
  if (/ci-joint|attached|voici|veuillez trouver/.test(value) || hasAttachment) {
    if (/\bdevis\b|quotation|attached quote/.test(value)) return 'Devis reçu';
    if (/liste de prix|price list|tarifs/.test(value)) return 'Liste de prix reçue';
    if (/catalogue|catalog/.test(value)) return 'Catalogue reçu';
  }
  if (/what volume|volume souhaitez|combien d.unites|order volume/.test(value)) return 'Demande de volume';
  if (/kbis|document|certificat|proof of/.test(value)) return 'Demande de documents';
  if (/more information|plus de renseignements|pouvez-vous preciser/.test(value)) return 'Demande de renseignements';
  if (/nous pouvons vous fournir|we can supply|we work with resellers/.test(value)) return 'Fournisseur intéressé';
  return 'Réponse à analyser manuellement';
}

export function margin(input) {
  const positive = k => {
    const number = Number(input[k]);
    if (!Number.isFinite(number)||number<0||number>1e9) throw new Error('Montant invalide');
    return number;
  };
  const percent = k => {
    const amount = positive(k);
    if(amount>100) throw new Error('Pourcentage invalide');
    return amount/100;
  };
  const quantity = positive('quantity');
  if (!Number.isInteger(quantity)||quantity===0) throw new Error('Quantité entière positive requise');
  const purchase = positive('purchase')*quantity;
  const landed = purchase+positive('shipping')+positive('customs')+positive('packaging')*quantity+positive('fixed');
  const recoverable = Boolean(input.recoverVat);
  const vat = percent('vat');
  const investment = landed*(1+vat);
  const cost = recoverable?landed:investment;
  const sold = quantity*(1-percent('loss'))*(1-percent('unsold'))*(1-percent('returns'));
  const sale = positive('sale');
  const revenue = sold*sale;
  const salesNet = revenue/(1+percent('saleVat'));
  const feeRate = percent('commission')+percent('payment');
  const contribution = sale/(1+percent('saleVat'))-sale*feeRate;
  return {unit:cost/quantity,investment,revenue,gross:salesNet-cost,
    net:salesNet-revenue*feeRate-cost,margin:salesNet?(salesNet-revenue*feeRate-cost)/salesNet:null,
    breakEven:contribution>0?Math.ceil(cost/contribution):null,sold};
}
