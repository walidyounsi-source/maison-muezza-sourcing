import {useState} from 'react';
import {browserSupportsWebAuthn,startAuthentication,startRegistration} from '@simplewebauthn/browser';
import {api,Badge,Empty,Feedback,Field,formatDate,Form,Loading,useAction,useData} from './ui';

export const supportsPasskeys=()=>window.isSecureContext&&browserSupportsWebAuthn();

export async function connectPasskey(remember:boolean){
  const {id,options}=await api('/passkeys/login/options','POST',{});
  const response=await startAuthentication({optionsJSON:options});
  await api('/passkeys/login/verify','POST',{id,response,remember});
}

type Access={
  passkeys:{id:string;name:string;created_at:string;last_used_at:string|null}[];
  sessions:{id:string;current:0|1;created_at:string|null;expires_at:string;persistent:0|1;passkey:string|null}[];
};
export function AccessPanel({available,onSignOut}:{available:boolean;onSignOut:()=>Promise<void>}){
  const result=useData<Access>('/session/access'),action=useAction();
  const [operation,setOperation]=useState<{action:'register'|'passkey'|'all';id?:string;name?:string}>();
  const [registration,setRegistration]=useState<{id:string;options:Parameters<typeof startRegistration>[0]['optionsJSON']}>();
  async function revoke(kind:string,id?:string,key?:FormDataEntryValue|null){
    const response=await api('/session/revoke','POST',{action:kind,id,key});
    setOperation(undefined);
    if(response.signedOut)await onSignOut();
    else result.refresh();
  }
  return <section className="stack" aria-label="Accès et appareils">
    <Feedback error={action.error||result.error} notice={action.notice}/>
    {!result.data&&!result.error&&<Loading/>}
    {result.data&&<>
      <h3>Passkeys</h3>
      <p>Votre appareil confirme votre identité. La clé d’accès permet de récupérer votre compte.</p>
      {!result.data.passkeys.length&&<Empty>Aucune passkey enregistrée.</Empty>}
      {result.data.passkeys.map(entry=><div className="record row" key={entry.id}>
        <span><strong>{entry.name}</strong><small>Créée le {formatDate(entry.created_at,true)}
          {entry.last_used_at?' · Utilisée le '+formatDate(entry.last_used_at,true):''}</small></span>
        <button className="btn" disabled={action.busy} onClick={()=>{setRegistration(undefined);setOperation({action:'passkey',id:entry.id,name:entry.name});}}>Retirer {entry.name}</button>
      </div>)}
      {available&&supportsPasskeys()?<button className="btn" disabled={action.busy} onClick={()=>{setRegistration(undefined);setOperation({action:'register'});}}>Ajouter une passkey</button>:
        <small>La création de passkeys nécessite un navigateur compatible et une origine sécurisée configurée.</small>}
      {operation&&<div className="record stack">
        {registration?<div className="page-actions">
          <button className="btn primary" disabled={action.busy} onClick={()=>void action.act(async()=>{
            const response=await startRegistration({optionsJSON:registration.options});
            await api('/passkeys/register/verify','POST',{id:registration.id,response});
            setRegistration(undefined);setOperation(undefined);result.refresh();
          },'Passkey enregistrée.')}>Créer la passkey</button>
          <button className="btn" disabled={action.busy} onClick={()=>{setRegistration(undefined);setOperation(undefined);}}>Annuler</button>
        </div>:<Form key={operation.action+(operation.id??'')} busy={action.busy}
          label={operation.action==='register'?'Préparer la passkey':operation.action==='all'?'Déconnecter tous les appareils':'Révoquer '+operation.name}
          onSubmit={form=>void action.act(async()=>{
            const key=form.get('key');
            if(operation.action==='register'){
              const next=await api('/passkeys/register/options','POST',{key,name:form.get('name')});
              setRegistration({id:next.id,options:next.options});
            }else await revoke(operation.action,operation.id,key);
          })}>
          {operation.action==='register'&&<Field label="Nom de l’appareil" name="name" required maxLength={60}/>}
          <label className="field">Confirmer avec la clé d’accès<input name="key" type="password" autoComplete="current-password" required/></label>
          <button type="button" className="btn" disabled={action.busy} onClick={()=>setOperation(undefined)}>Annuler</button>
        </Form>}
      </div>}
      <h3>Sessions actives</h3>
      <div className="stack">{result.data.sessions.map(entry=><div className="record row" key={entry.id}>
        <span><strong>{entry.passkey||'Clé d’accès'}</strong> {entry.current===1&&<Badge>Cette session</Badge>}
          <small>{entry.persistent?'Session persistante':'Session de navigateur'} · Expire le {formatDate(entry.expires_at,true)}</small></span>
        {entry.current!==1&&<button className="btn" disabled={action.busy} onClick={()=>void action.act(()=>revoke('session',entry.id),'Session révoquée.')}>Révoquer cette session</button>}
      </div>)}</div>
      <button className="btn" disabled={action.busy} onClick={()=>{
        setRegistration(undefined);setOperation({action:'all'});
      }}>Déconnexion de tous les appareils</button>
    </>}
  </section>;
}
