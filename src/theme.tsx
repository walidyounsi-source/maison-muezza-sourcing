import {useEffect,useState} from 'react';
import {Moon,Sun,SunMoon} from 'lucide-react';

type Theme='light'|'dark'|'system';
const key='muezza-theme';
const system=matchMedia('(prefers-color-scheme: dark)');
function readTheme():Theme{
  try{
    const saved=localStorage.getItem(key);
    if(saved==='light'||saved==='dark')return saved;
  }catch{ /* The current tab can still use the chosen theme. */ }
  return 'system';
}
let preference=readTheme();
function applyTheme(theme:Theme){
  document.documentElement.dataset.theme=theme==='system'?(system.matches?'dark':'light'):theme;
}
applyTheme(preference);

export function ThemeSelect(){
  const [theme,setTheme]=useState(preference);
  useEffect(()=>{
    applyTheme(theme);
    const update=()=>applyTheme(theme);
    if(theme==='system')system.addEventListener('change',update);
    const sync=(event:StorageEvent)=>{if(event.key===key||event.key===null)setTheme(preference=readTheme());};
    window.addEventListener('storage',sync);
    return ()=>{
      system.removeEventListener('change',update);
      window.removeEventListener('storage',sync);
    };
  },[theme]);
  const Icon=theme==='light'?Sun:theme==='dark'?Moon:SunMoon;
  return <label className="theme-select">
    <Icon size={16} aria-hidden="true"/>
    <select aria-label="Thème" title="Thème" value={theme} onChange={event=>{
      preference=event.target.value as Theme;
      try{localStorage.setItem(key,preference);}catch{ /* Preference stays available in memory. */ }
      setTheme(preference);
    }}>
      <option value="light">Clair</option>
      <option value="dark">Sombre</option>
      <option value="system">Système</option>
    </select>
  </label>;
}
