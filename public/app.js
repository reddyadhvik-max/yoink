const $=s=>document.querySelector(s);let d,tab='Free now',q='',store='',plat='',mode='';
const TABS=['Free now','Library','Activity','Updates','Setup'];
// All text goes in through textContent, never as HTML, since titles come from the internet.
const el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k.filter(x=>x!=null&&x!==false));return e};
const link=(t,u)=>/^https:\/\//.test(u||'')?el('a',{href:u,target:'_blank',rel:'noreferrer',textContent:t}):el('span',{textContent:t});
const when=t=>new Date(t).toLocaleString([], {dateStyle:'medium',timeStyle:'short'});
const list=(rows,empty)=>rows.length?el('ul',{},...rows):el('ul',{},el('li',{className:'empty'},el('div',{textContent:empty})));
async function act(name,body={},ok=''){try{const r=await yoink.call(name,body);if(r.error)throw Error(r.error);d=r.data;say(ok);draw()}catch(e){say(e.message,1)}}
const say=(t,bad)=>{$('#msg').textContent=t;$('#msg').className=bad?'bad':'dim'};
const phone=g=>g.platforms.includes('Phone')&&!g.platforms.includes('PC');
const most=i=>Math.max(i?.online||0,i?.lan||0,i?.local||0);
function players(g){const i=d.info[g.norm];if(!i||i.kind==='unknown')return 'players unknown';if(i.kind==='single')return 'single-player';
 const n=[['online',i.online],['LAN',i.lan],['on one screen',i.local]].filter(x=>x[1]).map(([w,c])=>'up to '+c+' '+w);
 return [i.coop&&i.versus?'co-op and versus':i.coop?'co-op':i.versus?'versus':'multiplayer',n.length?n.join(', '):'player limit not listed'].join(', ')}
const where=g=>el('span',{className:'tag'+(phone(g)?' ph':''),textContent:g.platforms.replace(', ',' + ')});
const STATUS={claimed:'Yoinked',owned:'Already yours',needs_you:'Needs you'};
const views={
 'Free now'(){const rows=(f)=>d.offers.filter(f).map(o=>el('li',{},o.image&&el('img',{src:o.image,alt:'',loading:'lazy',referrerPolicy:'no-referrer'}),
   el('div',{},el('b',{},link(o.title,o.url)),el('small',{textContent:[o.store,o.worth&&'normally '+o.worth,o.ends&&'until '+when(o.ends),o.note].filter(Boolean).join(', ')}),el('small',{textContent:players(o)})),where(o),
   STATUS[o.status]&&el('span',{className:o.status==='owned'?'dim':'mark',textContent:STATUS[o.status]}),
   ['new','needs_you'].includes(o.status)&&el('button',{textContent:'Got it',onclick:()=>act('got',{key:o.key},'Added to your library.')}),
   ['new','needs_you'].includes(o.status)&&el('button',{textContent:'Hide',onclick:()=>act('dismiss',{key:o.key})})));
  const open=o=>['new','needs_you'].includes(o.status),self=o=>o.mode==='auto'&&o.status==='new'&&d.settings.autoClaim&&d.accounts[o.store];
  const epic=d.offers.filter(o=>open(o)&&o.store==='Epic').length;
  return [el('h2',{textContent:'Grab these yourself'}),epic>0&&el('div',{className:'bar'},el('button',{className:'go',textContent:'Open '+epic+(epic===1?' Epic game':' Epic games'),disabled:d.state.signingIn,onclick:()=>act('epic',{},'Click "Get" on each tab, then close the Edge window and press "Got it" here.')}),el('span',{className:'dim',textContent:'Opens every Epic giveaway in the window where you are logged in.'})),list(rows(o=>open(o)&&!self(o)),'Nothing needs you right now.'),
   el('h2',{textContent:'Yoink is on it'}),list(rows(self),Object.values(d.accounts).some(Boolean)?'Nothing waiting to be claimed.':'Log in to a store under Setup and Yoink will claim these for you.'),
   el('h2',{textContent:'Already in your library'}),list(rows(o=>['claimed','owned'].includes(o.status)),'Nothing from the current giveaways yet.'),
   el('p',{className:'dim'},'Giveaway data from the stores and ',link('GamerPower','https://www.gamerpower.com'),'. Player counts from ',link('PCGamingWiki','https://www.pcgamingwiki.com'),' and Steam.')]},
 Library(){const on={};d.library.forEach(g=>(on[g.norm]??=new Set).add(g.store));
  const search=el('input',{type:'search',placeholder:'Search your games',value:q,ariaLabel:'Search your games',oninput(){q=this.value;fill()}});
  const pick=el('select',{ariaLabel:'Filter',onchange(){store=this.value;fill()}},...[['','All stores'],...[...new Set(d.library.map(g=>g.store))].map(s=>[s,s]),['dupes','On more than one store'],['yoinked','Claimed by Yoink']].map(([v,t])=>el('option',{value:v,textContent:t,selected:v===store})));
  const sel=(label,opts,cur,set)=>el('select',{ariaLabel:label,onchange(){set(this.value);fill()}},...opts.map(([v,t])=>el('option',{value:v,textContent:t,selected:v===cur})));
  const p2=sel('Platform',[['','PC and phone'],['pc','PC'],['phone','Phone only']],plat,v=>plat=v);
  const m2=sel('Players',[['','Any players'],['single','Single-player'],['multi','Multiplayer'],['coop','Co-op'],['3','3 or more'],['4','4 or more'],['8','8 or more'],['unknown','Unknown']],mode,v=>mode=v);
  const fits=g=>{const i=d.info[g.norm];return !mode||(+mode?most(i)>=+mode:mode==='coop'?!!i?.coop:(i?.kind||'unknown')===mode)};
  const out=el('div'),count=el('span',{className:'dim'});
  const fill=()=>{const f=d.library.filter(g=>fits(g)&&(!plat||(plat==='phone'?phone(g):g.platforms.includes('PC')))&&g.title.toLowerCase().includes(q.toLowerCase())&&(!store||(store==='dupes'?on[g.norm].size>1:store==='yoinked'?g.yoinked:g.store===store)));
   count.textContent=f.length+(f.length===1?' game':' games');
   out.replaceChildren(list(f.slice(0,1000).map(g=>el('li',{},el('div',{},el('b',{textContent:g.title}),el('small',{textContent:g.store+(g.acquired?', since '+new Date(g.acquired).toLocaleDateString():'')+(on[g.norm].size>1?', also on '+[...on[g.norm]].filter(s=>s!==g.store).join(' and '):'')}),el('small',{textContent:players(g)})),where(g),!!g.yoinked&&el('span',{className:'mark',textContent:'Yoinked'}))),d.library.length?'No games match.':'Log in to a store under Setup to fill your library.'));
   if(f.length>1000)out.append(el('p',{className:'dim',textContent:'Showing the first 1000. Search to narrow it down.'}))};fill();
  return [el('div',{className:'bar'},search,pick,p2,m2,count),out]},
 Activity(){const W={claimed:'Yoinked',owned:'Already owned',found:'Found',failed:'Problem',synced:'Library updated',login:'Login',waiting:'Needs you',update:'Update'};
  return [el('h2',{textContent:'Activity'}),list(d.events.map(e=>el('li',{},el('div',{},el('b',{className:e.kind==='failed'?'bad':'',textContent:(W[e.kind]||e.kind)+(e.title?': '+e.title:'')}),el('small',{textContent:[e.store,e.text].filter(Boolean).join(', ')})),el('span',{className:'dim',textContent:when(e.at)}))),'Nothing yet.')]},
 Updates(){const u=d.updates;return [el('h2',{textContent:u.latest?'Yoink '+u.latest.version+' is out':'Updates'}),
   el('p',{className:'dim',textContent:u.latest?'You have '+u.version+'. Download the new installer and run it over the old one. Your logins and library stay.':'You have Yoink '+u.version+(u.checked?', the newest version. Last checked '+when(u.checked)+'.':'.')}),
   el('div',{className:'bar'},u.latest&&el('button',{className:'go',textContent:'Download '+u.latest.version,onclick:()=>open(u.latest.url,'_blank')}),el('button',{textContent:'Check for updates',onclick:()=>act('updates',{},'Checked just now.')})),
   el('h2',{textContent:"What's new"}),
   list(u.releases.map(r=>el('li',{},el('div',{},el('b',{},link('Yoink '+r.version,r.url)),el('small',{textContent:new Date(r.date).toLocaleDateString([],{dateStyle:'medium'})}),el('p',{className:'notes',textContent:r.notes})),r.version===u.version&&el('span',{className:'tag',textContent:'Your version'}))),'No update history yet. Press "Check for updates".')]},
 Setup(){const hook=el('input',{type:'password',autocomplete:'off',ariaLabel:'Discord webhook URL',placeholder:d.settings.hasWebhook?'Webhook saved. Paste a new one to replace it':'https://discord.com/api/webhooks/…'});
  const row=(t,s,...b)=>el('li',{},el('div',{},el('b',{textContent:t}),el('small',{textContent:s})),...b);
  const off=Object.keys(d.accounts).filter(s=>!d.accounts[s]);
  return [el('h2',{textContent:'Stores'}),el('p',{className:'dim',textContent:'Logging in opens an Edge window that only Yoink uses. Tick "Remember me", finish logging in, then close the window. Yoink never sees your password.'}),
   list([row('Epic',d.library.filter(g=>g.store==='Epic').length+' games, read from the Epic launcher. Log in here so the claim window knows you.',el('button',{textContent:'Log in',disabled:d.state.signingIn,onclick:()=>act('login',{stores:['Epic']},'Log in, then close the Edge window.')}))].concat(Object.entries(d.accounts).map(([s,u])=>row(s,d.state.signingIn?'Waiting: once you have logged in, close the Edge window Yoink opened':u?'Connected as '+u:'Not connected',el('button',{textContent:u?'Log in again':'Log in',disabled:d.state.signingIn,onclick:()=>act('login',{stores:[s]},'Log in, then close the Edge window.')}))))),
   el('div',{className:'bar'},off.length>1&&el('button',{className:'go',textContent:'Log in to all '+off.length,disabled:d.state.signingIn,onclick:()=>act('login',{stores:off},'Log in on each tab, then close the Edge window.')}),el('button',{textContent:'Recheck logins and library',disabled:d.state.signingIn,onclick:()=>act('sync',{},'Rechecking. This takes about a minute.')})),
   el('h2',{textContent:'Alerts'}),el('p',{className:'dim',textContent:'Windows notifications are always on. For Discord: Server settings, Integrations, Webhooks, New webhook, Copy URL.'}),
   el('div',{className:'bar'},hook,el('button',{className:'go',textContent:'Save',onclick:()=>act('settings',{webhook:hook.value.trim()},'Saved.')}),el('button',{textContent:'Send a test',onclick:()=>act('test',{},'Test sent.')})),
   el('h2',{textContent:'Behaviour'}),list([
    row('Claim automatically','When off, Yoink only tells you about free games.',el('button',{textContent:d.settings.autoClaim?'On':'Off',ariaPressed:d.settings.autoClaim,onclick:()=>act('settings',{autoClaim:!d.settings.autoClaim})})),
    row('Start with Windows','Runs quietly in the tray after you sign in.',el('button',{textContent:d.settings.autostart?'On':'Off',ariaPressed:d.settings.autostart,onclick:()=>act('autostart',{on:!d.settings.autostart})}))])]}
};
function draw(){if(d.state.doing)say(d.state.doing);else if(/Edge window/.test($('#msg').textContent)&&!d.state.signingIn)say('');$('#nav').replaceChildren(...TABS.map(t=>{const b=el('button',{textContent:t,onclick(){tab=t;say('');draw()}});if(t==='Updates'&&d.updates.latest)b.append(el('span',{className:'mark new',textContent:'New'}));if(t===tab)b.setAttribute('aria-current','page');return b}));
 $('#check').disabled=d.state.busy;$('#check').textContent=d.state.busy?'Checking…':'Check now';$('#view').replaceChildren(...views[tab]().filter(Boolean))}
$('#check').onclick=()=>act('check',{},'Checking every store.');
async function load(){try{const r=await yoink.call('overview');if(r.error)throw Error(r.error);d=r.data;if(document.activeElement.tagName!=='INPUT'&&document.activeElement.tagName!=='SELECT')draw()}catch(e){say(e.message,1)}}
load();setInterval(load,5000);
