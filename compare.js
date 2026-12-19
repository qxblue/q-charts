const $ = id => document.getElementById(id);
const day = 86400000;
const iso = n => new Date(n*day).toISOString().slice(0,10);
const today = Math.floor(Date.now()/day);
const halving = Date.parse('2024-04-20')/day;
const stocks = {
  NVDA:'NVIDIA', ANT:'Anthropic', SPCX:'SpaceX', TSLA:'Tesla', MSFT:'Microsoft', AAPL:'Apple',
  GOOGL:'Google', META:'Meta', AMZN:'Amazon'
};
const groups = {
  Crypto:{btcusd:'Bitcoin',ethusd:'Ethereum',solusd:'Solana'},
  Indexes:{'^GSPC':'S&P 500','^NDX':'Nasdaq 100','^SOX':'Philadelphia Semis','DX-Y.NYB':'US Dollar Index','^VIX':'VIX'},
  Stocks:stocks,
  Commodities:{'GC=F':'Gold futures'}
};
const assets=Object.assign({},...Object.values(groups));
const colors = ['#ffb400','#50c4ff','#42dfad','#cd95ff','#ff8089','#e4ecff','#ff8bc9','#99e64a','#8195ff'];
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const cache = new Map();

async function json(url){
  const r = await fetch(url,{signal:AbortSignal.timeout(20000)});
  if(!r.ok) throw Error('Price request failed ('+r.status+').');
  return r.json();
}

async function prices(code,start,end){
  const points = new Map();
  if(code.endsWith('usd')){
    for(let d=start;d<=end;d+=1000){
      const limit=Math.min(1000,end-d+1);
      const data=await json('https://www.bitstamp.net/api/v2/ohlc/'+code+'/?step=86400&limit='+limit+'&start='+d*86400);
      for(const row of data.data.ohlc) points.set(+row.timestamp/86400,+row.close);
    }
  }else{
    const worker=localStorage.getItem('workerUrl');
    if(!worker) throw Error('Set the Worker URL in Charts → Setup to load this asset.');
    const data=await json(worker+'?symbol='+encodeURIComponent(code)+'&p1='+start*86400+'&p2='+(end+1)*86400+'&i=1d');
    const result=data.chart.result?.[0];
    result?.timestamp?.forEach((t,i)=>{
      const close=result.indicators.quote[0].close[i];
      if(close>0) points.set(Math.floor(t/86400),close);
    });
  }
  const rows=[...points].filter(([d,p])=>d>=start && d<=end && p>0).sort((a,b)=>a[0]-b[0]);
  if(rows.length<2) throw Error('Choose a range with at least two trading days.');
  return rows.map(([d,p])=>({d,price:p,y:100*(p/rows[0][1]-1)}));
}

// Alternating Bitstamp BTC/USD intraday extremes, in UTC.
const turns = ['2013-11-30','2015-01-14','2017-12-17','2018-12-15',
               '2021-11-10','2022-11-21','2025-10-06'].filter(d=>d<=iso(today));

function dateField(container,title,value){
  const label=document.createElement('div');
  label.textContent=title;
  const input=document.createElement('input');
  input.type='date';
  input.max=iso(today);
  input.value=iso(value);
  input.setAttribute('aria-label',title+' date');
  const menu=document.createElement('select');
  menu.setAttribute('aria-label',title+' BTC date');
  menu.add(new Option('BTC dates…',''));
  menu.add(new Option('Today',iso(today)));
  for(const [i,name] of ['Top','Bottom'].entries()){
    const group=document.createElement('optgroup');
    group.label='BTC '+name.toLowerCase()+'s';
    for(const d of turns.filter((_,j)=>j%2===i).reverse()){
      group.append(new Option(name+' · '+d,d));
    }
    menu.append(group);
  }
  menu.onchange=()=>{if(menu.value)input.value=menu.value};
  label.append(input,menu);
  container.append(label);
}

function add(code,start,end){
  const row=document.createElement('div');
  row.className='row';
  row.style.setProperty('--color',colors.find(c=>![...$('rows').children].some(r=>r.style.getPropertyValue('--color')===c)));
  row.innerHTML='<select aria-label="Asset"></select><div class="dates"></div><output></output><button aria-label="Remove line">×</button>';
  const [select,dates,out,remove]=row.children;
  for(const [label,entries] of Object.entries(groups)){
    const group=document.createElement('optgroup');
    group.label=label;
    for(const [key,name] of Object.entries(entries)){
      group.append(new Option(key in stocks ? name+' ('+key+')' : name,key));
    }
    select.append(group);
  }
  select.value=code;
  dateField(dates,'Start',start);
  dateField(dates,'End',end);
  remove.onclick=()=>{row.remove();custom()};
  $('rows').append(row);
}

let series=[],generation=0;
function refresh(){
  const version=++generation;
  const rows=[...$('rows').children];
  $('add').disabled=rows.length>=colors.length;
  series=[];
  $('legend').replaceChildren();
  $('error').textContent='';
  draw();
  rows.forEach(async (row,index)=>{
    const [select,dates,out,remove]=row.children;
    const [a,b]=dates.querySelectorAll('input');
    for(const input of [a,b]){
      const menu=input.nextElementSibling;
      menu.value=input.value;
      if(menu.selectedIndex<0)menu.selectedIndex=0;
    }
    remove.disabled=rows.length===1;
    const start=a.valueAsNumber/day,end=b.valueAsNumber/day,code=select.value;
    out.value='Loading…';
    if(!(start<end && end<=today)){out.value='Check date range';return}
    const key=[code,start,end].join('/');
    try{
      if(!cache.has(key)) cache.set(key,prices(code,start,end).catch(e=>{cache.delete(key);throw e}));
      const data=await cache.get(key);
      if(version!==generation)return;
      out.value=iso(data[0].d)+' → '+iso(data.at(-1).d)+'   '+pct(data.at(-1).y);
      series.push({data,index,code,color:row.style.getPropertyValue('--color')});
      buildLegend();
      draw();
    }catch(e){
      if(version!==generation)return;
      out.value='Unavailable';
      $('error').textContent=assets[code]+': '+e.message;
    }
  });
}

const pct=v=>v.toLocaleString('en-US',{signDisplay:'exceptZero',maximumFractionDigits:2})+'%';
const dateLabel=d=>new Date(d*day).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const events=new Map(turns.map((t,i)=>[Date.parse(t)/day,i%2?'Bottom':'Top']));
for(const t of ['2012-11-28','2016-07-09','2020-05-11','2024-04-20'])events.set(Date.parse(t)/day,'Halving');

function buildLegend(){
  $('legend').replaceChildren();
  series.sort((a,b)=>a.index-b.index);
  for(const s of series){
    const button=document.createElement('button');
    button.style.setProperty('--color',s.color);
    button.innerHTML='<span></span><b></b><small></small>';
    const start=s.data[0].d;
    button.firstChild.textContent=(s.code==='btcusd'?'BTC':assets[s.code])+' · '+(events.get(start)||'Start')+' '+iso(start).slice(0,4);
    button.onclick=()=>{
      if(!s.hidden && series.filter(l=>!l.hidden).length===1)return;
      s.hidden=!s.hidden;
      draw();
    };
    s.button=button;
    $('legend').append(button);
  }
}

function draw(pointer){
  const w=canvas.clientWidth,h=canvas.clientHeight,r=devicePixelRatio;
  canvas.width=w*r;canvas.height=h*r;ctx.scale(r,r);
  const visible=series.filter(s=>!s.hidden);
  $('cursor').textContent='';
  if(!visible.length)return;
  const mode=$('axis').selectedIndex;
  const log=$('scale').selectedIndex===1;
  const transform=v=>log?Math.log10(1+v/100):v;
  let left=Infinity,right=-Infinity,low=0,high=0;
  for(const {data} of visible){
    const first=data[0].d,last=data.at(-1).d;
    for(const p of data){
      p.x=mode===1?p.d:mode===2?100*(p.d-first)/(last-first):p.d-first;
      left=Math.min(left,p.x);right=Math.max(right,p.x);
      low=Math.min(low,p.y);high=Math.max(high,p.y);
    }
  }
  const raw=(high-low||1)/6;
  const power=10**Math.floor(Math.log10(raw));
  const step=[1,2,2.5,5,10].find(n=>n*power>=raw)*power;
  const levels=[];
  if(log && high-low>=80){
    for(let i=-5;i<=8;i++){
      for(const m of [1,1.5,2,3,5,7]){
        const v=100*(m*10**i-1);
        if(v>=low && v<=high)levels.push(v);
      }
    }
  }else{
    for(let i=Math.floor(low/step);i<=Math.ceil(high/step);i++)levels.push(i*step);
  }
  const min=transform(Math.min(low,levels[0]??0)),max=transform(Math.max(high,levels.at(-1)??0));
  const x=v=>60+(w-98)*(v-left)/(right-left);
  const y=v=>32+(h-78)*(max-transform(v))/(max-min||1);
  const label=v=>mode===1?iso(Math.round(v)):mode===2?Math.round(v)+'%':'Day '+Math.round(v);
  ctx.font='12px system-ui';ctx.textAlign='right';
  let prev=Infinity;
  for(const v of levels){
    if(v && (prev-y(v)<23 || Math.abs(y(v)-y(0))<23))continue;
    prev=y(v);
    ctx.fillStyle='#a5b2c2';
    ctx.fillText(+v.toPrecision(4)+'%',54,y(v)+4);
    ctx.fillStyle=v===0?'#586373':'#222933';
    ctx.fillRect(60,y(v),w-98,1);
  }
  ctx.textAlign='center';
  const ticks=Math.min(Math.max(1,Math.floor((w-98)/95)),right-left);
  for(let i=0;i<=ticks;i++){
    const v=left+i*(right-left)/ticks;
    ctx.fillStyle='#192029';ctx.fillRect(x(v),32,1,h-78);
    ctx.fillStyle='#a5b2c2';ctx.fillText(label(v),x(v),h-15);
  }
  const position=left+(pointer-60)*(right-left)/(w-98);
  const hover=pointer!=null && position>=left && position<=right;
  const target=mode===2?position:Math.round(position);
  const current=visible.find(s=>s.data.at(-1).d===today);
  const guide=hover?target:current?.data.at(-1).x;
  if(guide!=null){
    const gx=x(guide);
    ctx.fillStyle=hover?'#e4edf7':current.color;
    for(let i=26;i<h-46;i+=7)ctx.fillRect(gx,i,1,4);
    ctx.fillText((hover?'':'Today · ')+label(guide),Math.min(w-60,Math.max(65,gx)),16);
  }
  $('cursor').textContent=hover?label(target)+' · Values at or before the cursor':'Move or tap to inspect returns. Select a line in the legend to hide it.';
  for(const s of [...series].reverse()){
    const {button,color,data}=s;
    button.setAttribute('aria-pressed',!s.hidden);
    const p=hover&&!s.hidden?data.findLast(p=>p.x<=target+1e-6):data.at(-1);
    const valid=p && (!hover || target<=data.at(-1).x+1e-6);
    button.children[1].textContent=s.hidden?'Hidden':valid?pct(p.y):'—';
    button.lastChild.textContent=s.hidden?'Tap to show':valid?dateLabel(p.d)+' · '+(p.d-data[0].d)+'d':'Outside period';
    if(s.hidden)continue;
    ctx.strokeStyle=ctx.fillStyle=color;
    ctx.lineWidth=s===current?2.6:1.6;
    ctx.lineJoin='round';
    ctx.beginPath();
    for(const point of data)ctx.lineTo(x(point.x),y(point.y));
    ctx.stroke();
    if(s.code==='btcusd' && $('marks').checked){
      for(const point of data){
        const event=events.get(point.d);
        if(!event)continue;
        const gx=x(point.x),gy=y(point.y);
        ctx.beginPath();
        if(event==='Halving')ctx.rect(gx-4,gy-4,8,8);
        else{
          const sign=event==='Top'?1:-1;
          ctx.moveTo(gx,gy-7*sign);ctx.lineTo(gx-6,gy+4*sign);ctx.lineTo(gx+6,gy+4*sign);
        }
        ctx.fill();
      }
    }
    if(valid){
      ctx.beginPath();ctx.arc(x(p.x),y(p.y),4,0,Math.PI*2);ctx.fill();
    }
  }
}

async function cycleSummary(){
  const peak=Date.parse('2025-10-06')/day;
  try{
    const data=await cache.get(['btcusd',halving,today].join('/'));
    const last=data.at(-1);
    const top=data.find(p=>p.d===peak);
    if(!top || last.d!==today)return;
    $('summary').hidden=false;
    $('spot').textContent='$'+Math.round(last.price).toLocaleString('en-US');
    $('asof').textContent=dateLabel(last.d)+' UTC';
    $('since').textContent=(last.d-halving).toLocaleString()+' days';
    $('elapsed').textContent=(last.d-peak)+' days';
    $('change').textContent=pct(100*(last.price/top.price-1));
  }catch{ $('summary').hidden=true }
}
function preset(i){
  $('rows').replaceChildren();
  $('scale').selectedIndex=i===0||i===4?1:0;
  $('axis').selectedIndex=i && i<4?1:0;
  if(i===6){
    $('axis').selectedIndex=1;
    const commonStart=Date.parse('2026-11-19')/day; // Anthropic's first trading day
    for(const code of Object.keys(stocks))add(code,commonStart,today);
  }else if(i>=4){
    const fromBottom=i===4;
    for(let j=turns.length-1;j>=0;j--){
      if(Boolean(j%2)!==fromBottom)continue;
      const end=turns[j+1] || iso(today);
      if(turns[j]<end)add('btcusd',Date.parse(turns[j])/day,Date.parse(end)/day);
    }
  }else{
    add('btcusd',halving,today);
    if(!i){
      add('btcusd',Date.parse('2020-05-11')/day,halving-1);
      add('btcusd',Date.parse('2016-07-09')/day,Date.parse('2020-05-10')/day);
    }
    if(i&1)add('^GSPC',halving,today);
    if(i&2)add('GC=F',halving,today);
  }
  [...$('presets').children].forEach((b,j)=>b.setAttribute('aria-pressed',j===i));
  refresh();
}
[...$('presets').children].forEach((b,i)=>b.onclick=()=>preset(i));
function custom(){
  for(const b of $('presets').children)b.setAttribute('aria-pressed',false);
  refresh();
}
[...$('ranges').children].forEach((b,i)=>b.onclick=()=>{
  const date=new Date(today*day);
  const month=date.getUTCMonth()-[1,6,12,48,0][i];
  date.setUTCMonth(month,1);
  date.setUTCDate(Math.min(new Date(today*day).getUTCDate(),new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate()));
  for(const row of $('rows').children){
    const [a,b]=row.querySelectorAll('input');
    a.value=iso(i===4?halving:date/day);
    b.value=iso(today);
  }
  custom();
});
$('add').onclick=()=>{
  const [a,b]=$('rows').firstElementChild.querySelectorAll('input');
  add('btcusd',a.valueAsNumber/day||halving,b.valueAsNumber/day||today);
  custom();
};
$('rows').onchange=custom;
$('axis').onchange=()=>draw();
canvas.onpointermove=e=>draw(e.offsetX);
canvas.onpointerleave=e=>{if(e.pointerType!=='touch')draw()};
new ResizeObserver(()=>draw()).observe(canvas);
$('marks').onchange=$('scale').onchange=()=>draw();
canvas.onpointerdown=e=>draw(e.offsetX);
preset(0);
cycleSummary();
