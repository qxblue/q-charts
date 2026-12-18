const $ = id => document.getElementById(id);
const day = 86400000;
const iso = n => new Date(n*day).toISOString().slice(0,10);
const today = Math.floor(Date.now()/day);
const halving = Date.parse('2024-04-20')/day;
const assets = {
  btcusd:'Bitcoin', '^GSPC':'S&P 500', 'GC=F':'Gold futures', ethusd:'Ethereum',
  solusd:'Solana', '^NDX':'Nasdaq 100', '^SOX':'Philadelphia Semis', 'DX-Y.NYB':'US Dollar Index'
};
const colors = ['#ffb400','#50c4ff','#42dfad','#cd95ff','#ff8089'];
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
  return rows.map(([d,p])=>({d,y:100*(p/rows[0][1]-1)}));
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
  for(const [key,name] of Object.entries(assets)) select.add(new Option(name,key));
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
  $('error').textContent='';
  draw();
  rows.forEach(async row=>{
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
      series.push({data,out,color:row.style.getPropertyValue('--color')});
      draw();
    }catch(e){
      if(version!==generation)return;
      out.value='Unavailable';
      $('error').textContent=assets[code]+': '+e.message;
    }
  });
}

function draw(pointer){
  const w=canvas.clientWidth,h=canvas.clientHeight,r=devicePixelRatio;
  canvas.width=w*r;canvas.height=h*r;ctx.scale(r,r);
  $('cursor').textContent='';
  if(!series.length)return;
  const mode=$('axis').selectedIndex;
  let left=Infinity,right=-Infinity,low=0,high=0;
  for(const {data} of series){
    const first=data[0].d,last=data.at(-1).d;
    for(const p of data){
      p.x=mode===1?p.d:mode===2?100*(p.d-first)/(last-first):p.d-first;
      left=Math.min(left,p.x);right=Math.max(right,p.x);
      low=Math.min(low,p.y);high=Math.max(high,p.y);
    }
  }
  const step=Math.max(.01,(high-low)/5);
  low=Math.floor(low/step)*step; high=Math.max(low+step,Math.ceil(high/step)*step);
  const x=v=>56+(w-92)*(v-left)/(right-left);
  const y=v=>20+(h-60)*(high-v)/(high-low);
  const label=v=>mode===1?iso(Math.round(v)):mode===2?Math.round(v)+'%':'Day '+Math.round(v);
  ctx.font='11px system-ui';ctx.textAlign='right';ctx.fillStyle='#98a6b6';
  for(let i=0;i<=Math.round((high-low)/step);i++){
    const v=low+i*step;
    ctx.fillText(+v.toFixed(step<1?2:1)+'%',50,y(v)+4);
    ctx.fillStyle=Math.abs(v)<.00001?'#586373':'#20262e';
    ctx.fillRect(56,y(v),w-92,1);ctx.fillStyle='#98a6b6';
  }
  ctx.textAlign='center';
  const ticks=Math.min(Math.max(1,Math.floor((w-92)/95)),right-left);
  for(let i=0;i<=ticks;i++){
    const v=left+i*(right-left)/ticks;
    ctx.fillText(label(v),x(v),h-13);
  }
  const position=left+(pointer-56)*(right-left)/(w-92);
  const target=pointer==null?null:mode===2?position:Math.round(position);
  const hover=target!==null && target>=left && target<=right;
  $('cursor').textContent=hover?label(target):'Move across the chart to inspect returns.';
  if(hover)ctx.fillRect(x(target),20,1,h-60);
  for(const {data,out,color} of series){
    ctx.strokeStyle=ctx.fillStyle=color;ctx.lineWidth=2;
    ctx.beginPath();
    for(const p of data)ctx.lineTo(x(p.x),y(p.y));
    ctx.stroke();
    const p=hover?data.findLast(p=>p.x<=target+.000001):data.at(-1);
    if(!p || (hover && target>data.at(-1).x+.000001)){out.value='—';continue}
    ctx.beginPath();ctx.arc(x(p.x),y(p.y),4,0,Math.PI*2);ctx.fill();
    out.value=(hover?'':iso(data[0].d)+' → ')+iso(p.d)+'   '+(p.y>0?'+':'')+p.y.toFixed(2)+'%';
  }
}

function preset(i){
  $('rows').replaceChildren();
  $('axis').selectedIndex=i && i<4?1:0;
  if(i>=4){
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
canvas.onpointerleave=()=>draw();
new ResizeObserver(()=>draw()).observe(canvas);
preset(0);
