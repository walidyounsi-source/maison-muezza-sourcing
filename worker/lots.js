import {normalize} from './domain.js';

export const lotLabels={
  off_catalog:'Hors catalogue',
  overstock:'Surstocks et stocks dormants',
  end_of_line:'Fins de série et anciennes collections',
  clearance:'Déstockage et liquidation',
  promotional:'Lots promotionnels et coffrets',
  travel:'Miniatures et formats voyage',
  hospitality:'Produits d’accueil hôteliers',
  packaging:'Changements de packaging',
  mixed:'Lots mixtes de marques',
};

const patterns={
  off_catalog:/hors catalogue|off[- ]catalog(?:ue)?|fuori catalogo|fuera de catalogo|ausserhalb des katalogs|buiten de catalogus/,
  overstock:/surstock|stocks? dormants?|overstock|dead stock|surplus stock|sovrastoc|excedente|uberbestand|overschot/,
  end_of_line:/fins? de series?|anciennes? collections?|end[- ]of[- ]line|discontinued range|fine serie|fin de serie|auslaufmodell|einde reeks/,
  clearance:/destockage|liquidation|liquidacion|clearance|stock[- ]?lots?|restposten|liquidazione|restpartijen|liquidacao/,
  promotional:/lots? promotionnels?|coffrets?|promotional (?:lots?|bundles?)|gift sets?|confezioni regalo|lotes promocionales|geschenksets?/,
  travel:/miniatures?|formats? voyage|travel[- ]siz|formati viaggio|formatos? de viaje|reisegro(ss|s)e|reisformaten/,
  hospitality:/produits? d.accueil|(?:amenities|cosmetics|toiletries) (?:for )?hotels?|hotel (?:amenities|toiletries)|hotel(?:lerie|kosmetik)|cosmetici albergo|amenities hotel/,
  packaging:/changement.{0,14}packaging|anciens? emballages?|repackag|old packaging|packaging change|cambio.{0,14}(?:packaging|envase)|verpackungswechsel/,
  mixed:/lots? mixtes?|lots? multimarques?|mixed (?:brand )?lots?|multi[- ]brand lots?|lotti misti|lotes mixtos|gemischte posten/,
};

export const resaleRestriction=/(?:\bnon[- ]vendab(?:le|les)\b|\bne (?:peut|peuvent|doit|doivent) (?:pas )?etre vendu(?:s|es)?\b|\b(?:(?:re)?vente (?:interdite|non autorisee)|interdit a la (?:re)?vente)\b|\bnot for (?:re)?sale\b|\bnot to be sold\b|\b(?:testeurs?|testers?|echantillons?|samples?)\b|\bnicht zum verkauf\b|\bnon vendibile\b|\bno (?:apto )?para la venta\b)/;

export function lotEvidence(title,excerpt){
  const value=normalize(title+' '+excerpt);
  const kinds=Object.entries(patterns).filter(([,pattern])=>pattern.test(value)).map(([key])=>key);
  const blocked=resaleRestriction.test(value);
  return {kinds,resale:blocked?'restriction':kinds.some(kind=>kind==='travel'||kind==='hospitality')?'review':null};
}

export const lotQueries={
  fr:['lots cosmétiques hors catalogue','surstocks et stocks dormants cosmétiques','fins de série cosmétiques','liquidation professionnelle beauté','lots promotionnels et coffrets beauté','miniatures parfumerie revendables','formats voyage cosmétiques','produits d’accueil hôteliers revente','anciens packagings cosmétiques','lots mixtes multimarques beauté'],
  en:['off-catalogue beauty lots','cosmetics overstock and dead stock','end-of-line cosmetics','wholesale beauty clearance','promotional beauty bundles and gift sets','fragrance miniatures for resale','travel-size cosmetics wholesale','hotel amenities for resale','old packaging cosmetics stock','mixed-brand beauty lots'],
  de:['Kosmetik Restposten außerhalb des Katalogs','Kosmetik Überbestand','Kosmetik Auslaufmodelle','Kosmetik Liquidation Großhandel','Kosmetik Geschenksets','Parfum Miniaturen Wiederverkauf','Kosmetik Reisegröße','Hotelkosmetik Wiederverkauf','Kosmetik Verpackungswechsel','gemischte Kosmetik Restposten'],
  it:['lotti cosmetici fuori catalogo','sovrastock cosmetici','cosmetici fine serie','liquidazione cosmetici ingrosso','confezioni regalo cosmetici','miniature profumi rivendita','cosmetici formati viaggio','cosmetici albergo rivendita','cambio packaging cosmetici','lotti misti cosmetici'],
  es:['lotes cosméticos fuera de catálogo','excedentes cosmética','fin de serie cosméticos','liquidación cosmética mayorista','lotes promocionales cosmética','miniaturas de perfume para reventa','cosméticos formatos de viaje','amenities hotel para reventa','cambio de envase cosméticos','lotes mixtos cosmética'],
  nl:['cosmetica buiten de catalogus','cosmetica overschot','einde reeks cosmetica','restpartijen cosmetica','cosmetica cadeaupakketten','parfum miniaturen wederverkoop','cosmetica reisformaten','hotelbenodigdheden wederverkoop','oude verpakkingen cosmetica','gemengde cosmetica partijen'],
  pt:['lotes cosméticos fora do catálogo','excedentes cosméticos','fim de série cosméticos','liquidação profissional cosméticos','lotes promocionais cosméticos','miniaturas de perfume para revenda','cosméticos formatos de viagem','amenities hotel para revenda','mudança de embalagem cosméticos','lotes mistos cosméticos'],
};
