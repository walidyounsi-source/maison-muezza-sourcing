import {useId} from 'react';
import {Info} from 'lucide-react';

type Quota = {unit:string;count:number;limit:number;confirmed:number;reset:string};
const labels = {
  source:['Recherches de fournisseurs','Exploration des annuaires, registres et sources commerciales.',
    'Chaque requête HTTP lancée par le robot compte, y compris les vérifications robots.txt et les réponses en erreur. Réinitialisation à minuit UTC.'],
  'gmail-api':['Opérations de messagerie','Vérification, lecture et traitement des e-mails Gmail.',
    'Chaque requête Gmail lancée compte pour une opération interne. Google attribue ses propres unités à chaque méthode. Réinitialisation à minuit UTC.'],
  'first-contact':['Nouveaux fournisseurs contactés','Premiers e-mails de prospection commerciale.',
    'Les premiers envois confirmés et les tentatives en cours ou incertaines occupent une place. Réinitialisation à minuit, heure de Paris.'],
  sent:['Total des e-mails envoyés','Prospection, relances, tests et rapports.',
    'Tous les envois confirmés et les tentatives en cours ou incertaines occupent une place. Réinitialisation à minuit, heure de Paris.'],
} as const;

export const demoQuota:Quota[] = [['source',42,300],['gmail-api',820,1000],['first-contact',5,5],['sent',7,10]]
  .map(([unit,used,limit])=>({unit:String(unit),count:Number(used),confirmed:Number(used),limit:Number(limit),reset:new Date(new Date().setUTCHours(24,0,0,0)).toISOString()}));

function QuotaCard({quota}:{quota:Quota}) {
  const id=useId();
  const {unit,count,limit,confirmed,reset}=quota;
  const [label,description,tooltip]=labels[unit as keyof typeof labels];
  const percent=count/limit*100;
  const tone=percent>=100?'red':percent>=80?'orange':'green';
  const resetTime=new Intl.DateTimeFormat('fr-FR',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Paris'}).format(new Date(reset));
  return <article className={'quota-card quota-'+tone}>
    <div className="quota-heading">
      <span id={id}>{label}</span>
      <details className="quota-help"><summary aria-label={'Détail du compteur '+label}><Info size={15}/></summary><span>{tooltip}</span></details>
      <strong>{count} / {limit}</strong>
    </div>
    <progress aria-labelledby={id} value={Math.min(count,limit)} max={limit}/>
    <p>{description}</p>
    <div className="quota-meta"><span>{Math.max(0,limit-count)} restants aujourd’hui</span><strong>{new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(percent)} %</strong></div>
    <small>Remise à zéro à {resetTime} · heure de Paris</small>
    {confirmed<count&&<small>{confirmed} confirmé(s) · {count-confirmed} en cours ou à vérifier</small>}
  </article>;
}

export function QuotaCards({quotas}:{quotas:Quota[]}) {
  return <div className="quota-cards">{quotas.map(quota=><QuotaCard key={quota.unit} quota={quota}/>)}</div>;
}

export function BudgetStatus({demo}:{demo:boolean}) {
  return <span title="Le montant réellement facturé est disponible dans les paramètres de facturation Cloudflare.">
    {demo?'Budget de démonstration · cible 0 €':'Cible 0 € / mois · facturation réelle non vérifiée'}
  </span>;
}
