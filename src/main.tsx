import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDown, ArrowRight, Bell, BookOpen, Building2, Calculator, ChevronDown, ChevronRight, CircleHelp, FileStack, Gem, LayoutDashboard, LogIn, LogOut, Mail, Menu, Radar, Search, Settings as SettingsIcon, ShieldCheck, Tags, X } from 'lucide-react';
import Dashboard from './dashboard';
import { Catalogues, Gems, Profitability } from './commercial';
import { Messaging, Settings } from './messaging';
import { Brands, GlobalSearch, Reports, Sourcing } from './sourcing';
import { SupplierDetail, Suppliers } from './suppliers';
import { api, Badge, Feedback, Field, Form, Loading, Modal, type Role, Select, useAction } from './ui';
import './style.css';

const nav=[
  {path:'/',label:'Accueil',icon:LayoutDashboard},
  {path:'/sourcing',label:'Sourcing',icon:Radar},
  {path:'/fournisseurs',label:'Fournisseurs',icon:Building2},
  {path:'/marques',label:'Marques et produits',icon:Tags},
  {path:'/messagerie',label:'Messagerie',icon:Mail},
  {path:'/catalogues',label:'Catalogues',icon:FileStack},
  {path:'/hidden-gems',label:'Hidden Gems',icon:Gem},
  {path:'/rentabilite',label:'Rentabilité',icon:Calculator},
  {path:'/rapports',label:'Rapports',icon:BookOpen},
  {path:'/parametres',label:'Paramètres',icon:SettingsIcon},
];
type Session = {role:Role|null;configured:boolean};
const mark=<span className="brand-mark" aria-hidden="true">M<span>✧</span></span>;
const currentPath=()=>location.pathname+location.search;
function App(){
  const [route,setRoute]=useState(currentPath),[session,setSession]=useState<Session>(),
    [login,setLogin]=useState(false),[mobile,setMobile]=useState(false),[dialog,setDialog]=useState('');
  const [demoMode,setDemoMode]=useState(new URLSearchParams(location.search).get('demo')==='1'||import.meta.env.DEV);
  const a=useAction();
  const loc=new URL(route,location.origin);
  const pathname=loc.pathname;
  const isDemo=!session?.role&&demoMode&&!login;
  const isAdmin=session?.role==='admin';
  async function loadSession(){
    try{setSession(await api<Session>('/session'));}
    catch{setSession({role:null,configured:false});}
  }
  useEffect(()=>{
    void loadSession();
    const pop=()=>setRoute(currentPath());
    window.addEventListener('popstate',pop);
    return ()=>window.removeEventListener('popstate',pop);
  },[]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setDialog('search');}
    };
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[]);
  function navigate(path:string){
    history.pushState(null,'',path);setRoute(path);setMobile(false);window.scrollTo(0,0);
  }
  function follow(e:MouseEvent<HTMLAnchorElement>,path:string){
    if(e.metaKey||e.ctrlKey)return;
    e.preventDefault();navigate(path);
  }
  if(!session)return <div className="login-shell"><Loading/></div>;
  if(!session.role&&!isDemo)return <div className="login-shell">
    <div className="login-card panel">
      <div className="brand">{mark}<span><strong>Maison Muezza</strong><small>SOURCING</small></span></div>
      <h1>Connexion</h1><p className="muted">Accédez à l’espace de travail Maison Muezza.</p>
      {!session.configured&&<div className="notice">Accès serveur à configurer avant la première connexion.</div>}
      <Feedback error={a.error}/>
      <Form label="Se connecter" busy={a.busy} onSubmit={form=>void a.act(async()=>{
        await api('/login','POST',Object.fromEntries(form));await loadSession();setLogin(false);navigate('/');
      })}>
        <Select label="Espace" name="role"><option value="manager">Gestion Maison Muezza</option><option value="admin">Administration WAi Lab</option></Select>
        <Field label="Clé d’accès" name="key" type="password" required/>
      </Form>
      <button className="btn quiet" onClick={()=>{setDemoMode(true);setLogin(false);navigate('/');}}>Découvrir la démonstration <ArrowRight size={16}/></button>
    </div>
    <aside className="login-image" aria-hidden="true"/>
  </div>;
  const active=nav.find(n=>n.path===pathname||n.path!=='/'&&pathname.startsWith(n.path+'/'))??nav[0];
  let page:ReactNode;
  if(pathname.startsWith('/fournisseurs/'))page=<SupplierDetail key={pathname} id={pathname.split('/').at(-1)??''} isDemo={isDemo} navigate={navigate}/>;
  else switch(pathname){
    case '/sourcing':page=<Sourcing isDemo={isDemo} isAdmin={isAdmin} navigate={navigate}/>;break;
    case '/fournisseurs':page=<Suppliers key={route} isDemo={isDemo} navigate={navigate} initialStatus={loc.searchParams.get('status')??''}/>;break;
    case '/marques':page=<Brands isDemo={isDemo}/>;break;
    case '/messagerie':page=<Messaging isDemo={isDemo} isAdmin={isAdmin} navigate={navigate}/>;break;
    case '/catalogues':page=<Catalogues isDemo={isDemo}/>;break;
    case '/hidden-gems':page=<Gems isDemo={isDemo}/>;break;
    case '/rentabilite':page=<Profitability/>;break;
    case '/rapports':page=<Reports isDemo={isDemo}/>;break;
    case '/parametres':page=<Settings key={route} isDemo={isDemo} isAdmin={isAdmin} initial={loc.searchParams.get('section')??''}/>;break;
    default:page=<Dashboard isDemo={isDemo} navigate={navigate} openSearch={()=>setDialog('demo-run')}/>;
  }
  return <div className="app">
    {mobile&&<button className="mobile-backdrop" aria-label="Fermer la navigation" onClick={()=>setMobile(false)}/>}
    <aside className={'sidebar '+(mobile?'visible':'')}>
      <a className="brand" href="/" onClick={e=>follow(e,'/')}>{mark}<span><strong>Maison Muezza</strong><small>SOURCING</small></span></a>
      <nav aria-label="Navigation principale">
        <p className="nav-section">ESPACE DE TRAVAIL</p>
        {nav.map(({path,label,icon:Icon},i)=><a key={path} href={path} onClick={e=>follow(e,path)} aria-current={path===active.path?'page':undefined}
          className={'nav-link '+(path===active.path?'selected':'')+(i===9?' nav-setup':'')}><Icon size={17} strokeWidth={1.75}/>{label}</a>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-plan"><span className="plan-icon"><ShieldCheck size={17}/></span><span><strong>Mode gratuit</strong><small>Plafonds de sécurité actifs</small></span></div>
        <button className="sidebar-footer" onClick={()=>setDialog('help')}><CircleHelp size={15}/> À propos <span>WAi Lab</span></button>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="breadcrumbs">
          <button className="icon-btn menu-toggle" aria-label="Ouvrir la navigation" onClick={()=>setMobile(true)}>{mobile?<X size={21}/>:<Menu size={21}/>}</button>
          <span>Espace de travail</span><ChevronRight size={13}/><strong>{active.label}</strong>
        </div>
        <div className="top-actions">
          <button className="quick-search" onClick={()=>setDialog('search')} aria-label="Rechercher dans le CRM"><Search size={16}/><span>Rechercher</span><kbd>⌘ K</kbd></button>
          <button className="icon-btn bell" aria-label="Actions à suivre" onClick={()=>setDialog('notifications')}><Bell size={18}/></button>
          <button className="profile" aria-label="Menu du compte" onClick={()=>setDialog('account')}><span>MM</span><ChevronDown size={13}/></button>
        </div>
      </header>
      <main className="content">
        {isDemo&&<div className="demo-strip"><span><span className="dot"/> <strong>Démonstration</strong> · Données d’exemple</span><button onClick={()=>setLogin(true)}>Se connecter <ArrowRight size={13}/></button></div>}
        {page}
        <footer className="footer"><span>Maison Muezza Sourcing</span><span>Developed by WAi Lab</span></footer>
      </main>
    </div>
    {dialog==='search'&&<GlobalSearch isDemo={isDemo} navigate={navigate} close={()=>setDialog('')}/>}
    {dialog==='demo-run'&&<Modal title="Lancer une recherche réelle" close={()=>setDialog('')}>
      <p className="muted">Connectez-vous à votre espace de travail et activez une source autorisée pour démarrer un cycle.</p>
      <button className="btn primary" onClick={()=>{setDialog('');setLogin(true);}}><LogIn size={16}/> Se connecter</button>
    </Modal>}
    {dialog==='account'&&<Modal title="Compte Maison Muezza" close={()=>setDialog('')}>
      <div className="stack"><Badge>{isDemo?'Démonstration':isAdmin?'Administration WAi Lab':'Gestion Maison Muezza'}</Badge>
        <Feedback error={a.error}/>
        <button className="btn" onClick={()=>{setDialog('');if(isDemo){setLogin(true);return;}void a.act(async()=>{
          await api('/logout','POST',{});setDemoMode(false);await loadSession();
        });}}>{isDemo?<LogIn size={16}/>:<LogOut size={16}/>} {isDemo?'Se connecter':'Se déconnecter'}</button>
      </div>
    </Modal>}
    {dialog==='notifications'&&<Modal title="Actions à suivre" close={()=>setDialog('')}>
      <div className="stack"><button className="btn" onClick={()=>{setDialog('');navigate('/messagerie');}}><Mail size={16}/> Messages à relire <ArrowRight size={14}/></button>
        <button className="btn" onClick={()=>{setDialog('');navigate('/sourcing');}}><Radar size={16}/> Pistes et journal de recherche <ArrowRight size={14}/></button></div>
    </Modal>}
    {dialog==='help'&&<Modal title="Muezza Sourcing" close={()=>setDialog('')}>
      <p>Un espace Maison Muezza pour piloter le sourcing cosmétique, les fournisseurs et la prospection.</p>
      <p className="muted">Sur iPhone, ouvrez le site dans Safari, choisissez Partager, puis « Sur l’écran d’accueil ».</p>
      <div className="row"><small>Developed by WAi Lab</small><ArrowDown size={15}/></div>
    </Modal>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App/>);
if(import.meta.env.PROD&&'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(()=>{});
}
