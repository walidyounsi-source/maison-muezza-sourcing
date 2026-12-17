const today = new Date();
const recent = (days:number) => new Date(+today-days*86400000).toISOString();
export const demoSuppliers = [
  {id:'demo-a',name:'Atelier Dermalys',country:'FR',category:'Grossiste',status:'Qualifié',score:92,brands:'Nuxe, Caudalie',created_at:recent(0)},
  {id:'demo-b',name:'Bellecour Distribution',country:'BE',category:'Distributeur officiel',status:'À contacter',score:84,brands:'Filorga, Garancia',created_at:recent(1)},
  {id:'demo-c',name:'Riviera Stock Beauté',country:'FR',category:'Déstockeur',status:'À vérifier',score:76,brands:'Nuxe',created_at:recent(2)},
];
export const demo = {
  counts:{sent:16,today:2,review:3,queued:1,unread:1,inbox:5,used_initial:2,used_total:2},
  settings:{mode:'manual',cycles:2,max_new:5,max_mail:10,automation_paused:0,sending_paused:1},
  metrics:{today:4,week:12,total:48,qualified:18,to_contact:8,contacted:12,sent:16,replied:5,followups:3,
    catalogues:6,opportunities:4,partners:2,drafts:3,uncertain:0,review:1,leads:7},
  runs:[
    {id:'r1',kind:'Planifié',state:'Terminé',started_at:recent(0),found:4,detail:'Sources autorisées consultées'},
    {id:'r2',kind:'Planifié',state:'Terminé',started_at:recent(1),found:2,detail:'Recherche Europe'},
  ],
  quota:[{unit:'source',count:6},{unit:'gmail-api',count:0}],
  next:new Date(+today+180*60000).toISOString(),lastSuccess:{finished_at:recent(0)},
  recent:demoSuppliers,connected:false,
};
