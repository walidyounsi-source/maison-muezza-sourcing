import {useState} from 'react';
import {Bell} from 'lucide-react';
import {PushSettings} from './push';
import {api,Badge,Empty,Feedback,formatDate,Loading,Modal,useAction,useData} from './ui';

type Center={
  events:{id:number;title:string;route:string;created_at:string;seen:0|1}[];
  unread:number;
  latest:number|null;
  more:boolean;
  preferences:{kind:string;label:string;enabled:boolean}[];
};

export function Notifications({navigate}:{navigate:(path:string)=>void}){
  const [open,setOpen]=useState(false),[tab,setTab]=useState('unread'),[before,setBefore]=useState<number[]>([]);
  const params=new URLSearchParams({view:tab});
  if(before.length)params.set('before',String(before.at(-1)));
  const summary=useData<{unread:number}>('/notifications?view=summary',!open,30000);
  const result=useData<Center>('/notifications?'+params,open,30000),action=useAction();
  const data=result.data;
  const count=(open?data?.unread:undefined)??summary.data?.unread??0;
  function show(next:string){setTab(next);setBefore([]);}
  return <>
    <button className="icon-btn bell" aria-label="Notifications" onClick={()=>{show('unread');setOpen(true);result.refresh();}}>
      <Bell size={18}/>{count>0&&<span aria-live="polite">{count}</span>}
    </button>
    {open&&<Modal title="Notifications" close={()=>setOpen(false)}>
      <div className="stack">
        <Feedback error={result.error||action.error} notice={action.notice}/>
        <div className="tabs">
          {[['unread','À lire'],['all','Historique'],['preferences','Préférences']].map(([key,title])=>
            <button type="button" className={tab===key?'active':''} key={key} onClick={()=>show(key)}>{title}{key==='unread'&&count>0?' · '+count:''}</button>)}
        </div>
        {tab==='preferences'?<>
          <p>Les événements activés sont comptés dans « À lire » et envoyés aux appareils abonnés à cet espace.</p>
          <div className="form-grid">{data?.preferences.map(preference=><label className="checkbox" key={preference.kind}>
            <input type="checkbox" checked={preference.enabled} disabled={action.busy} onChange={event=>{
              const enabled=event.target.checked;
              void action.act(async()=>{
                await api('/notifications','POST',{action:'preferences',enabled:{[preference.kind]:enabled}});result.refresh();
              },'Préférence enregistrée.');
            }}/>{preference.label}</label>)}</div>
          <PushSettings/>
        </>:<>
          {!!data?.latest&&<button className="btn" disabled={action.busy} onClick={()=>void action.act(async()=>{
            await api('/notifications','POST',{action:'read-through',id:data.latest});setBefore([]);result.refresh();
          })}>Tout marquer comme lu</button>}
          {!data&&!result.error&&<Loading/>}
          {data?.events.length===0&&<Empty>{tab==='unread'?'Aucune notification à lire.':'Aucune notification récente.'}</Empty>}
          {data?.events.map(event=><button className="activity" key={event.id} disabled={action.busy}
            onClick={()=>void action.act(async()=>{
              if(!event.seen)await api('/notifications','POST',{action:'read',id:event.id});
              setOpen(false);result.refresh();navigate(event.route);
            })}>
            <small>{!event.seen&&<Badge tone="gold">Nouvelle</Badge>} {formatDate(event.created_at,true)}</small>{event.title}
          </button>)}
          {(before.length>0||data?.more)&&<div className="page-actions">
            {before.length>0&&<button className="btn" onClick={()=>setBefore(before.slice(0,-1))}>Plus récentes</button>}
            {data?.more&&<button className="btn" onClick={()=>setBefore([...before,data.events.at(-1)!.id])}>Plus anciennes</button>}
          </div>}
        </>}
      </div>
    </Modal>}
  </>;
}
