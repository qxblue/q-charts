const SYMS = [
  {id:'NDX', name:'Nasdaq 100',         src:'y', code:'^NDX'},
  {id:'SPX', name:'S&P 500',            src:'y', code:'^GSPC'},
  {id:'SOX', name:'Philadelphia Semis', src:'y', code:'^SOX'},
  {id:'DXY', name:'US Dollar Index',    src:'y', code:'DX-Y.NYB', hidden:true},
  {id:'XAU', name:'Gold (futures)',     src:'y', code:'GC=F'},
  {id:'BTC', name:'Bitcoin',            src:'c', code:'BTC-USD'},
  {id:'ETH', name:'Ethereum',           src:'c', code:'ETH-USD'},
  {id:'SOL', name:'Solana',             src:'c', code:'SOL-USD'},
  {id:'NVDA', name:'NVIDIA', src:'y', code:'NVDA'},
  {id:'ANT', name:'Anthropic', src:'y', code:'ANT'},
  {id:'SPCX', name:'SpaceX', src:'y', code:'SPCX'},
  {id:'TSLA', name:'Tesla', src:'y', code:'TSLA'},
  {id:'MSFT', name:'Microsoft', src:'y', code:'MSFT'},
  {id:'AAPL', name:'Apple', src:'y', code:'AAPL'},
  {id:'VIX', name:'CBOE Volatility Index', src:'y', code:'^VIX', hidden:true},
  {id:'GOOGL', name:'Google (Alphabet A)', src:'y', code:'GOOGL'},
  {id:'META', name:'Meta Platforms', src:'y', code:'META'},
  {id:'AMZN', name:'Amazon', src:'y', code:'AMZN'},
];
async function fetchYahoo(code, from, until) {
  const w = localStorage.getItem(WK);
  if (!w) throw new Error('set Worker URL first');
  const r = await fetch(`${w}?symbol=${encodeURIComponent(code)}&p1=${from}&p2=${until+DAY}&i=1d`,{signal:AbortSignal.timeout(25000)});
  if (!r.ok) throw new Error('Worker ' + r.status);
  const res = (await r.json())?.chart?.result?.[0];
  if (!res?.timestamp?.length) throw Error('No price history returned for '+code);
  const q = res.indicators.quote[0];
  return res.timestamp
    .map((t, i) => ({t: Math.floor(t / DAY) * DAY, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0}))
    .filter(b => b.c != null && b.o != null && b.h != null && b.l != null);
}

const WK='workerUrl', DAY=86400;
const date=t=>new Date(t*1000).toISOString().slice(0,10);
const yesterday=Math.floor(Date.now()/86400000)*DAY-DAY;
const sectors={
  Crypto:SYMS.filter(s=>s.src==='c'),
  'Indexes & Gold':SYMS.filter(s=>s.src==='y' && s.code!==s.id),
  Stocks:SYMS.filter(s=>s.id==='NDX'||s.code===s.id)
};
const palette=['#ffbb36','#53c8ff','#41dfaa','#c39aff','#ff7888','#ff99d9','#aded57','#889fff','#ff9351'];
const pct=v=>Number.isFinite(v)?(v>0?'+':'')+v.toFixed(2)+'%':'—';
const distance=(close,level)=>level>0?(close/level-1)*100:null;
function monthsBefore(t,n){
  const d=new Date(t*1000),m=d.getUTCMonth()-n,y=d.getUTCFullYear();
  return Date.UTC(y,m,Math.min(d.getUTCDate(),new Date(Date.UTC(y,m+1,0)).getUTCDate()))/1000;
}
function metrics(bars,depth,cutoff){
  const close=bars.at(-1)?.c;
  const sma=n=>bars.length<n?null:bars.slice(-n).reduce((sum,b)=>sum+b.c,0)/n;
  // Weeks begin Monday. Only consume a weekly close after Sunday ends.
  const weeks=new Map();
  for(const b of bars){
    const monday=b.t-((new Date(b.t*1000).getUTCDay()+6)%7)*DAY;
    if(monday+6*DAY<=cutoff)weeks.set(monday,b.c);
  }
  const values=[...weeks.values()];
  let ema=null;
  if(values.length>=21){
    ema=values.slice(0,21).reduce((a,b)=>a+b)/21;
    for(const v of values.slice(21))ema+=(v-ema)/11;
  }
  const pivots=[];
  for(const key of ['h','l']){
    const sign=key==='h'?1:-1;
    let last;
    for(let i=bars.length-1-depth;i>=depth;i--){
      const p=bars[i];
      if(bars.slice(i-depth,i+depth+1).some(b=>b!==p && sign*(b[key]-p[key])>=0))continue;
      if(last){
        last.label=(last.price>p[key]?'H':last.price<p[key]?'L':'E')+key.toUpperCase();
        break;
      }
      last={t:p.t,price:p[key],label:key.toUpperCase()};
      pivots.push(last);
    }
  }
  const latest=pivots.filter(p=>p.t===Math.max(...pivots.map(q=>q.t)));
  return {ma:[ema,sma(50),sma(200)].map(v=>distance(close,v)),latest};
}

async function coinbase(code,from,to){
  const bars=[];
  for(let t=from;t<=to;t+=290*DAY){
    const end=Math.min(to,t+289*DAY);
    const url='https://api.exchange.coinbase.com/products/'+code+'/candles?granularity=86400&start='+date(t)+'T00:00:00Z&end='+date(end)+'T23:59:59Z';
    const response=await fetch(url,{signal:AbortSignal.timeout(18000)});
    if(!response.ok)throw Error('Coinbase '+response.status);
    for(const [time,l,h,,c] of await response.json())if(time>=t&&time<=end)bars.push({t:time,l,h,c});
  }
  return bars;
}
async function localBars(id,from){
  const req=indexedDB.open('hourly');
  req.onupgradeneeded=()=>req.transaction.abort();
  const read=r=>new Promise((resolve,reject)=>{
    r.onsuccess=()=>resolve(r.result);
    r.onerror=()=>reject(r.error);
  });
  const db=await read(req);
  try{
    const key=id+'|1D';
    return await read(db.transaction('bars').objectStore('bars').getAll(IDBKeyRange.bound([key,from],[key,yesterday])));
  }finally{db.close()}
}
const cache=new Map();
async function load(s,from,until){
  const old=cache.get(s.id);
  if(old && old.from<=from && old.until>=until)return old.promise;
  const promise=(async()=>{
    let rows,source='';
    try{
      rows=s.src==='c'?await coinbase(s.code,Math.max(from,Date.parse("2015-01-01")/1000),until):await fetchYahoo(s.code,from,until);
      if(!rows.length)throw Error('No history');
    }catch(error){
      rows=await localBars(s.id,from).catch(()=>[]);
      source=rows.length?'Saved data':error.message;
    }
    const unique=new Map();
    for(const b of rows)if(b.t<=yesterday && b.l>0 && b.h>=b.c && b.c>=b.l)unique.set(b.t,b);
    return {bars:[...unique.values()].sort((a,b)=>a.t-b.t),source};
  })();
  cache.set(s.id,{from,until,promise});
  return promise;
}
const $=id=>document.getElementById(id);
let depth=3,style={};
try{
  style=JSON.parse(localStorage.getItem('chartStyle'))||{};
  const n=JSON.parse(localStorage.getItem('structureV1'))?.depth;
  if(Number.isInteger(n)&&n>=1&&n<=10)depth=n;
}catch{}
document.body.style.backgroundColor=style.appBg||'#000';
$('notes').textContent='Daily pivots require '+depth+' candles on each side. Tap a ticker to hide or restore its line.';
function plot(section,series,start,end){
  const svg=section.querySelector('svg'),out=section.querySelector('output');
  const w=svg.clientWidth,h=svg.clientHeight;
  const visible=series.filter(s=>!s.hidden&&s.points.length);
  let min=0,max=0;
  for(const s of visible)for(const p of s.points){
    min=Math.min(min,p.v);max=Math.max(max,p.v);
  }
  if(min===max){min=-.01;max=.01}
  const right=w-72, width=right-68;
  const x=t=>68+width*(t-start)/(end-start);
  const y=v=>18+(h-53)*(max-v)/(max-min);
  let html='';
  for(let i=0;i<=5;i++){
    const v=min+(max-min)*i/5;
    html+='<path stroke="#202937" d="M68 '+y(v)+'H'+right+'"/><text x="60" text-anchor="end" y="'+(y(v)+4)+'">'+(100*Math.expm1(v)).toFixed(1)+'%</text>';
  }
  const ticks=Math.max(1,Math.floor(width/115));
  for(let i=0;i<=ticks;i++){
    const t=start+Math.round((end-start)/DAY*i/ticks)*DAY;
    html+='<text x="'+x(t)+'" text-anchor="'+(i===ticks?'end':i?'middle':'start')+'" y="'+(h-10)+'">'+date(t)+'</text>';
  }
  html+='<path stroke="#617189" d="M68 '+y(0)+'H'+right+'"/>';
  for(const s of visible){
    const d=s.points.map(p=>x(p.t).toFixed(1)+','+y(p.v).toFixed(1)).join(' ');
    const p=s.points.at(-1);
    html+='<polyline fill="none" stroke="'+s.color+'" stroke-width="2" '+(s.base?'stroke-dasharray="7 4"':'')+' points="'+d+'"/><circle fill="'+s.color+'" cx="'+x(p.t)+'" cy="'+y(p.v)+'" r="3"/>';
  }
  // Keep ticker order aligned with the endpoints, even when several coincide.
  const labels=visible.map(s=>{
    const p=s.points.at(-1);
    return {s,x:x(p.t),y:y(p.v)};
  }).sort((a,b)=>a.y-b.y);
  let next=16;
  for(const label of labels){
    label.row=Math.max(next,label.y);
    next=label.row+19;
  }
  next=h-34;
  for(const label of labels.reverse()){
    const {s}=label;
    const row=Math.min(next,label.row);
    next=row-19;
    html+=`<path d="M${label.x} ${label.y}H${right+3}L${right+17} ${row}" fill="none" stroke="${s.color}" opacity=".7"/>
      <text class="ticker" x="${right+21}" y="${row+4}" style="fill:${s.color};font-weight:650">${s.id}</text>`;
  }
  svg.innerHTML=html+'<path stroke="#879ab0" stroke-dasharray="3 4"/>';
  const reset=()=>{
    out.textContent=visible.length?'Move or tap to inspect returns':'No visible series';
    svg.lastChild.removeAttribute('d');
  };
  reset();
  svg.onpointerleave=reset;
  svg.onpointerdown=svg.onpointermove=e=>{
    const f=Math.max(0,Math.min(1,(e.clientX-svg.getBoundingClientRect().left-68)/width));
    const t=start+Math.round(f*(end-start)/DAY)*DAY;
    svg.lastChild.setAttribute('d','M'+x(t)+' 12V'+(h-30));
    out.textContent=[date(t),...visible.map(s=>s.id+' '+pct(100*Math.expm1(s.points.find(p=>p.t===t)?.v)))].join('   ·   ');
  };
}
const panels=Object.entries(sectors).map(([name,assets])=>{
  const section=document.createElement('section');
  section.innerHTML='<header><h2>'+name+'</h2><small>Log scale'+(name==='Stocks'?' · Dashed Nasdaq 100 baseline':'')+'</small></header><div class="key"></div><svg role="img" aria-label="'+name+' performance"></svg><output></output><div class="scroll"><table><thead><tr><th>Asset</th><th>Last close</th><th>Return</th><th>21W EMA</th><th>50D SMA</th><th>200D SMA</th><th>Last pivot</th><th>From pivot</th></tr></thead><tbody></tbody></table></div>';
  document.querySelector('main').append(section);
  section.querySelector('svg').style.backgroundColor=style.compareBg||'#000';
  const series=assets.map((s,i)=>{
    const base=name==='Stocks'&&s.id==='NDX';
    const color=base?'#edf4ff':palette[base?0:name==='Stocks'?i-1:i];
    const button=document.createElement('button');
    button.innerHTML='<i style="--c:'+color+(base?';border-top-style:dashed':'')+'"></i>'+s.id;
    button.title=s.name;
    button.classList.toggle('dim',!!s.hidden);
    button.setAttribute('aria-pressed',String(!s.hidden));
    section.querySelector('.key').append(button);
    const row=section.querySelector('tbody').insertRow();
    row.insertCell().innerHTML='<b style="color:'+color+'">'+s.id+'</b><br><small>'+s.name+'</small>';
    const item={...s,color,base,row,points:[]};
    button.onclick=()=>{
      item.hidden=!item.hidden;
      button.classList.toggle('dim',item.hidden);
      button.setAttribute('aria-pressed',String(!item.hidden));
      draw();
    };
    return item;
  });
  const draw=()=>plot(section,series,from,to);
  new ResizeObserver(draw).observe(section.querySelector('svg'));
  return {series,draw};
});
function cell(row,v){
  const td=row.insertCell();
  td.textContent=pct(v);
  td.className=v>0?'up':v<0?'down':'';
}
function render(s,{bars,source}){
  const row=s.row;
  row.cells[1].remove();
  const history=bars.filter(b=>b.t<=to);
  const range=history.filter(b=>b.t>=from);
  if(!range.length){
    const td=row.insertCell();
    td.colSpan=7;td.textContent=source && !bars.length?source:'No prices in range';
    return;
  }
  const first=range[0],last=range.at(-1);
  s.points=range.map(b=>({t:b.t,v:Math.log(b.c/first.c)}));
  const {ma,latest}=metrics(history,depth,to-last.t<=3*DAY?to:last.t);
  const price=row.insertCell();
  price.innerHTML=last.c.toLocaleString('en-US',{maximumFractionDigits:4})+'<br><small>'+date(last.t)+(source?' · Saved':'')+'</small>';
  cell(row,distance(last.c,first.c));
  row.cells[2].innerHTML+='<br><small>from '+date(first.t)+'</small>';
  ma.forEach(v=>cell(row,v));
  row.insertCell().innerHTML=latest.length?latest.map(p=>p.label).join(' / ')+'<br><small>'+date(latest[0].t)+'</small>':'—';
  row.insertCell().innerHTML=latest.map(p=>'<span class="'+(last.c>=p.price?'up':'down')+'">'+pct(distance(last.c,p.price))+'</span>').join('<br>')||'—';
}
let from,to,version=0;
function update(a,b,active){
  from=a;to=b;
  $('start').value=date(a);$('end').value=date(b);
  $('period').textContent=date(a)+' → '+date(b)+'  ·  Daily closes  ·  Percentage change since start';
  document.querySelectorAll('.ranges button').forEach(btn=>btn.setAttribute('aria-pressed',String(btn===active)));
  const request=++version;
  for(const {series,draw} of panels){
    for(const s of series){
      s.points=[];
      while(s.row.cells.length>1)s.row.deleteCell(1);
      const pending=s.row.insertCell();pending.colSpan=7;pending.textContent='Loading…';
      load(s,Math.min(a,b-840*DAY),b).then(data=>{
        if(request!==version)return;
        render(s,data);draw();
      });
    }
    draw();
  }
}
const form=document.querySelector('form');
for(const input of form.querySelectorAll('input')){
  input.max=date(yesterday);input.min='1970-01-01';
  input.oninput=()=>$('end').setCustomValidity('');
}
$('custom').onclick=()=>form.hidden=!form.hidden;
form.onsubmit=e=>{
  e.preventDefault();
  const a=$('start').valueAsNumber/1000,b=$('end').valueAsNumber/1000;
  if(a>=b){$('end').setCustomValidity('Choose an end date after the start.');form.reportValidity();return}
  update(a,b,$('custom'));
};
$('refresh').onclick=()=>{cache.clear();update(from,to,document.querySelector('.ranges [aria-pressed=true]'))};
for(const btn of document.querySelectorAll('[data-months]'))btn.onclick=()=>{
  form.hidden=true;update(monthsBefore(yesterday,+btn.dataset.months),yesterday,btn);
};
document.querySelector('[data-months="3"]').click();
