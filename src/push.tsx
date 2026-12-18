import {useEffect,useState} from 'react';
import {api,Feedback,formatDate,useAction} from './ui';

function register(action:string,subscription?:PushSubscription){
  return api('/push','POST',{action,subscription:subscription?.toJSON()});
}
async function activeWorker(){
  let timer:number|undefined;
  try{
    return await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>{
      timer=window.setTimeout(()=>reject(new Error('Le service worker ne s’est pas activé. Rechargez l’application puis réessayez.')),8000);
    })]);
  }finally{window.clearTimeout(timer);}
}
export function PushSettings(){
  const [active,setActive]=useState(false),[key,setKey]=useState(''),[error,setError]=useState('');
  const [workerReady,setWorkerReady]=useState(false),[permission,setPermission]=useState<NotificationPermission|null>(null);
  const [delivery,setDelivery]=useState<{otherRole?:boolean;lastStatus?:string;lastAt?:string;retryAt?:string}>({});
  const a=useAction();
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
  const install=ios&&!matchMedia('(display-mode: standalone)').matches&&!(navigator as Navigator&{standalone?:boolean}).standalone;
  const supported=!install&&window.isSecureContext&&'Notification' in window&&'PushManager' in window&&'serviceWorker' in navigator&&import.meta.env.PROD;
  useEffect(()=>{
    if(!supported)return;
    setPermission(Notification.permission);
    void (async()=>{
      const reg=await activeWorker();
      setWorkerReady(true);
      const sub=await reg.pushManager.getSubscription();
      if(sub){const status=await register('status',sub);setActive(status.active);setDelivery(status);}
      setKey((await register('key')).key);
    })().catch(cause=>setError(cause.message));
  },[supported]);
  async function enable(){
    const granted=await Notification.requestPermission();
    setPermission(granted);
    if(granted!=='granted')throw new Error('Autorisez les notifications de Maison Muezza dans les réglages de cet appareil.');
    const reg=await activeWorker();
    const sub=await reg.pushManager.getSubscription()??await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    const result=await register('subscribe',sub);
    if(result.expired){
      setActive(false);
      await sub.unsubscribe();
      throw new Error('Abonnement expiré. Touchez « Activer et tester » pour en créer un nouveau.');
    }
    setActive(true);
    setDelivery(await register('status',sub));
    setError('');
  }
  async function disable(){
    const sub=await (await activeWorker()).pushManager.getSubscription();
    if(sub){await register('remove',sub);await sub.unsubscribe();}
    setActive(false);
    setDelivery({});
  }
  return <section className="contact-box stack">
    <strong>Notifications sur cet appareil {active?'· activées':''}</strong>
    {install?<p>Sur iPhone avec iOS 16.4 ou plus récent, ouvrez ce site dans Safari, touchez Partager puis Sur l’écran d’accueil. Ouvrez ensuite l’icône et revenez dans la cloche.</p>:
    !supported?<p>Notifications système indisponibles sur ce navigateur. Sur iPhone, utilisez iOS 16.4 ou plus récent et lancez l’app depuis l’écran d’accueil.</p>:<>
      <small>Réponses, envois, validations, adresses introuvables et nouvelles pistes, même app fermée. Sur iPhone, vérifiez que l’écran verrouillé est autorisé dans Réglages → Notifications.</small>
      <details className="record"><summary>Diagnostic Web Push</summary>
        <p>Autorisation {permission==='granted'?'accordée':permission==='denied'?'refusée':'à demander'}</p>
        <p>Service worker {workerReady?'actif':'en attente'}</p>
        <p>Clé publique VAPID {key?'disponible':'indisponible'}</p>
        <p>Abonnement serveur {active?'enregistré':'absent'}</p>
        {delivery.lastAt&&<p>Dernière réponse du service push le {formatDate(delivery.lastAt,true)} · {delivery.lastStatus==='network'?'Erreur de connexion':'HTTP '+delivery.lastStatus}</p>}
        {delivery.retryAt&&<p>Nouvelle tentative à partir du {formatDate(delivery.retryAt,true)}</p>}
      </details>
      {delivery.otherRole&&<p>Cet appareil reçoit les alertes d’un autre espace. L’activation le rattache à l’espace ouvert.</p>}
      <div className="page-actions">
        <button className="btn primary" disabled={!key||a.busy} onClick={()=>void a.act(enable,'Le service Web Push a accepté le test. Vérifiez le centre de notifications.')}>{active?'Envoyer une notification de test':'Activer et tester'}</button>
        {active&&<button className="btn" disabled={a.busy} onClick={()=>void a.act(disable,'Notifications désactivées.')}>Désactiver</button>}
      </div>
      <small>L’abonnement reste actif après déconnexion. Désactivez-le avant de partager cet appareil.</small>
    </>}
    <Feedback error={error||a.error} notice={a.notice}/>
  </section>;
}
