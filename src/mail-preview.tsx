import {useState} from 'react';
import {api,Feedback,useAction} from './ui';

const formatTags=['a','b','blockquote','br','caption','center','code','dd','div','dl','dt','em','h1','h2','h3','h4',
  'h5','h6','hr','i','li','ol','p','pre','s','small','span','strong','sub','sup','table','tbody','td','tfoot','th',
  'thead','tr','u','ul'];
async function renderOriginal(html:string){
  const {default:DOMPurify}=await import('dompurify');
  const markup=DOMPurify.sanitize(html,{
    ALLOWED_TAGS:formatTags,
    ALLOWED_ATTR:['colspan','dir','lang','rowspan'],
    ALLOW_DATA_ATTR:false,
    ALLOW_ARIA_ATTR:false,
  });
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>body{font:15px/1.5 system-ui,sans-serif;overflow-wrap:anywhere;padding:8px;color:#26231e;background:#fffefa}
    table{width:100%;table-layout:fixed;border-collapse:collapse}th,td{border:1px solid #e6ded0;padding:4px}pre{white-space:pre-wrap}</style>
    </head><body>${markup}</body></html>`;
}

export function MailPreview({body,id}:{body:string;id?:string}){
  const [original,setOriginal]=useState<string|null>(),[show,setShow]=useState(false),action=useAction();
  return <>
    {show&&original?<iframe className="mail-original" title="Structure HTML du message" sandbox="" srcDoc={original}/>:
      <p className="message-body">{body}</p>}
    {show&&original===null&&<p className="muted" role="status">Ce message est disponible en texte uniquement.</p>}
    <Feedback error={action.error}/>
    {id&&<button className="btn quiet" disabled={action.busy} aria-pressed={show} onClick={()=>{
      if(show){setShow(false);return;}
      void action.act(async()=>{
        if(original===undefined){
          const response=await api<{html:string|null}>('/messages/original?'+new URLSearchParams({id}));
          setOriginal(response.html===null?null:await renderOriginal(response.html));
        }
        setShow(true);
      });
    }}>{action.busy?'Chargement…':show?'Afficher le texte':'Afficher la structure HTML'}</button>}
  </>;
}
