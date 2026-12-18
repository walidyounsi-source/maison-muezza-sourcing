import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyReply,draft,makeQueries,margin,sendingWindow,supplierInput } from '../worker/domain.js';
import { approvedSource,extractSource,robotRules } from '../worker/sourcing.js';
import { decode,open,seal } from '../worker/security.js';
import { gmailConfigured, mime } from '../worker/gmail.js';

const brands=[{name:'Nuxe',priority:1,active:1,ranges:'Rêve de Miel'},{name:'Caudalie',priority:2,active:0}];

test('Nuxe, gammes et découverte locale sont intégrés aux requêtes',()=>{
  const queries=makeQueries(brands,['DE','IT'],'spa');
  assert.ok(queries.some(q=>q.query.includes('Rêve de Miel')&&q.language==='de'));
  assert.ok(queries.some(q=>q.query==='cosmetici ingrosso'&&q.language==='it'));
  assert.ok(queries.some(q=>q.query.startsWith('spa')));
  assert.ok(!queries.some(q=>q.query.includes('Caudalie')));
});

test('la qualification distingue pertinence, confiance et risque',()=>{
  const supplier=supplierInput({name:'Exemple',country:'US',brands:'NUXE',category:'Hôtel / spa',
    email:'trade@example.com',published:true,details:{products:'Miniatures not for resale'}},brands);
  assert.equal(supplier.published,0);
  assert.equal(supplier.score,65);
  assert.equal(supplier.confidence,0);
  assert.equal(supplier.risk,100);
  assert.match(supplier.reasons.join(' '),/importation/);
});

test('les brouillons sont contextualisés et ne citent que les marques connues',()=>{
  const message=draft({country:'FR',category:'Hôtel / spa',brands:'Nuxe'},'Maison Muezza');
  assert.match(message.subject,/Nuxe/);
  assert.match(message.body,/miniatures/);
  assert.match(message.body,/stop/);
  assert.match(message.body,/activité indépendante[\s\S]*parfumerie[\s\S]*international/);
  assert.doesNotMatch(message.body,/Caudalie|Amazon|vente en live|enchères/i);
  const international=draft({country:'DE',category:'Déstockeur',brands:''},'Maison Muezza');
  assert.match(international.body,/independent[\s\S]*fragrance[\s\S]*international[\s\S]*clearance lots/);
  assert.doesNotMatch(international.body,/live shopping|auction/i);
});

test('la classification distingue catalogue, refus, opposition et message incertain',()=>{
  assert.equal(classifyReply('Catalogue', 'Veuillez trouver ci-joint notre catalogue.'),'Catalogue reçu');
  assert.equal(classifyReply('Re', 'STOP\n\nLe 10 oct. a écrit : texte'),'Désinscription');
  assert.equal(classifyReply('Re: Wholesale enquiry','Please remove me from your list.'),'Désinscription');
  assert.equal(classifyReply('Re: Wholesale enquiry','We do not work with resellers, not interested.'),'Refus');
  assert.equal(classifyReply('Re: Merci','Oui, peut-être.'),'Réponse à analyser manuellement');
  assert.equal(classifyReply('Re: Merci','Bonjour.\n> Si vous souhaitez ne plus recevoir, stop.'),'Réponse à analyser manuellement');
});

test('les créneaux respectent fuseau, limites et week-end',()=>{
  assert.equal(sendingWindow('FR','',new Date('2026-03-16T08:30:00Z')),true);
  assert.equal(sendingWindow('FR','',new Date('2026-03-15T12:00:00Z')),false);
  assert.equal(sendingWindow('FR','',new Date('2026-03-16T16:00:00Z')),false);
  assert.equal(sendingWindow('US','',new Date('2026-03-16T16:00:00Z')),false);
  assert.equal(sendingWindow('US','America/New_York',new Date('2026-03-16T16:00:00Z')),true);
});

test('rentabilité hors et avec TVA et pertes',()=>{
  const input={quantity:100,purchase:2,shipping:20,customs:0,packaging:.1,fixed:0,vat:20,
    recoverVat:true,sale:5,saleVat:0,commission:10,payment:2,loss:0,unsold:10,returns:0};
  const result=margin(input);
  assert.equal(result.investment,276);
  assert.equal(result.unit,2.3);
  assert.equal(result.revenue,450);
  assert.equal(result.net,166);
  assert.equal(result.breakEven,53);
  assert.equal(margin({...input,recoverVat:false}).net,120);
  assert.throws(()=>margin({...input,quantity:0}));
  assert.throws(()=>margin({...input,commission:101}));
});

test('les connecteurs valident HTTPS, les domaines exacts et robots.txt',()=>{
  const env={SOURCE_HOSTS:'trade.example.com'};
  assert.equal(approvedSource(env,'https://trade.example.com/catalogue'),'https://trade.example.com/catalogue');
  for(const url of ['http://trade.example.com','https://trade.example.com.evil.example','https://u:pass@trade.example.com','https://127.0.0.1','https://trade.example.com:444/']){
    assert.equal(approvedSource(env,url),'');
  }
  const robots='User-agent: *\nDisallow: /\n\nUser-agent: MuezzaSourcing\nDisallow: /private*\nAllow: /private/public$';
  assert.equal(robotRules(robots,'/private/untitled').allowed,false);
  assert.equal(robotRules(robots,'/private/public').allowed,true);
  assert.equal(robotRules(robots,'/trade').allowed,true);
});

test('l’extraction ne transforme pas les coordonnées de l’annuaire en adresses validées',()=>{
  const feed={suppliers:[{name:'Société test',website:'https://test.example.com',email:'sales@test.example.com',published:1}]};
  const results=extractSource('directory',JSON.stringify(feed),'https://source.example.com',brands);
  assert.equal(results[0].supplier.published,0);
  assert.equal(results[0].supplier.status,'À vérifier');
  assert.equal(extractSource('rss','<rss><item><title>Stocks</title><link>https://test.example.com</link></item></rss>','https://source.example.com',brands)[0].title,'Stocks');
  assert.equal(extractSource('sitemap','<urlset><url><loc>https://test.example.com/about</loc></url></urlset>','https://source.example.com',brands)[0].url,'https://test.example.com/about');
});

test('la clé de jeton est nécessaire au déchiffrement et MIME garde un ID stable',async()=>{
  const env={TOKEN_SECRET:'a'.repeat(48)}, other={TOKEN_SECRET:'b'.repeat(48)};
  const cipher=await seal(env,{refresh:'example-fixture'});
  assert.ok(!cipher.includes('example-fixture'));
  assert.deepEqual(await open(env,cipher),{refresh:'example-fixture'});
  await assert.rejects(open(other,cipher));
  const result=decode(mime({id:'id-42',recipient:'ops@example.com',subject:'Objet\r\nBcc: other@example.com',body:'Test'},null,'mailbox@example.com'));
  assert.match(result,/From: Maison Muezza <mailbox@example\.com>/);
  assert.match(result,/Message-ID: <id-42@muezza-sourcing.invalid>/);
  assert.doesNotMatch(result,/\r\nBcc:/);
});

test('OAuth exige une adresse autorisée côté serveur',()=>{
  const config={GMAIL_CLIENT_ID:'fixture',GMAIL_CLIENT_SECRET:'fixture',APP_ORIGIN:'https://example.com',TOKEN_SECRET:'fixture'};
  assert.equal(gmailConfigured(config),false);
  assert.equal(gmailConfigured({...config,GMAIL_ACCOUNT:'invalide'}),false);
  assert.equal(gmailConfigured({...config,GMAIL_ACCOUNT:'mailbox@example.com'}),true);
});

test('le report respecte Retry-After et augmente progressivement sans en-tête',async ()=>{
  const {retryAt}=await import('../worker/sourcing.js');
  const start=Date.UTC(2026,11,16,0,0);
  assert.equal(retryAt('172800',0,start,()=>0),'2026-12-18T00:00:00.000Z');
  assert.equal(retryAt('Wed, 16 Dec 2026 01:00:00 GMT',0,start,()=>0),'2026-12-16T01:00:00.000Z');
  assert.equal(retryAt(null,0,start,()=>0),'2026-12-16T00:15:00.000Z');
  assert.equal(retryAt(null,1,start,()=>0.5),'2026-12-16T00:33:00.000Z');
});
