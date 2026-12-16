import {useEffect,useState} from 'react';
import {api,Feedback,useAction} from './ui';

function register(action:string,subscription?:PushSubscription){
  return api('/push','POST',{action,subscription:subscription?.toJSON()});
}
export function PushSettings(){
  const [active,setActive]=useState(false),[key,setKey]=useState(''),[error,setError]=useState('');
  const a=useAction();
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
  const install=ios&&!matchMedia('(display-mode: standalone)').matches&&!(navigator as Navigator&{standalone?:boolean}).standalone;
  const supported=!install&&'Notification' in window&&'PushManager' in window&&'serviceWorker' in navigator&&import.meta.env.PROD;
  useEffect(()=>{
    if(!supported)return;
    void (async()=>{
      const reg=await navigator.serviceWorker.ready;
      const sub=await reg.pushManager.getSubscription();
      if(sub)setActive((await register('status',sub)).active);
      setKey((await register('key')).key);
    })().catch(()=>setError('Impossible de préparer les notifications. Rouvrez l’application.'));
  },[supported]);
  async function enable(){
    if(await Notification.requestPermission()!=='granted')throw new Error('Autorisez les notifications de Maison Muezza dans les réglages de cet appareil.');
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.getSubscription()??await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    await register('subscribe',sub);
    setActive(true);
  }
  async function disable(){
    const sub=await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if(sub){await register('remove',sub);await sub.unsubscribe();}
    setActive(false);
  }
  return <section className="contact-box stack">
    <strong>Notifications sur cet appareil {active?'· activées':''}</strong>
    {install?<p>Sur iPhone avec iOS 16.4 ou plus récent, ouvrez ce site dans Safari, touchez Partager puis Sur l’écran d’accueil. Ouvrez ensuite l’icône et revenez dans la cloche.</p>:
    !supported?<p>Notifications système indisponibles sur ce navigateur. Sur iPhone, utilisez iOS 16.4 ou plus récent et lancez l’app depuis l’écran d’accueil.</p>:<>
      <small>Réponses, envois, validations, adresses introuvables et nouvelles pistes, même app fermée. Sur iPhone, vérifiez que l’écran verrouillé est autorisé dans Réglages → Notifications.</small>
      <div className="page-actions">
        <button className="btn primary" disabled={!key||a.busy} onClick={()=>void a.act(enable,'Test transmis. Vérifiez le centre de notifications.')}>{active?'Envoyer un test':'Activer et tester'}</button>
        {active&&<button className="btn" disabled={a.busy} onClick={()=>void a.act(disable,'Notifications désactivées.')}>Désactiver</button>}
      </div>
      <small>L’abonnement reste actif après déconnexion. Désactivez-le avant de partager cet appareil.</small>
    </>}
    <Feedback error={error||a.error} notice={a.notice}/>
  </section>;
}
