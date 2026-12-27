// Run from the repository root with node --test tests/chart.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const html = readFileSync('index.html', 'utf8');
function section(start, stop) {
  const a = html.indexOf(start), b = html.indexOf(stop, a);
  assert.ok(a >= 0 && b > a, 'Missing ' + start);
  return html.slice(a,b);
}
// Exercise the actual inline calculations without a chart or a network connection.
const {alignTo,structureHistory,ema} = runInNewContext([
  section('const GS = ', '\n'),
  section('function alignTo(', 'async function onTf'),
  section('function structureHistory(', 'const ms={'),
  section('function ema(', 'const rma ='),
  '({alignTo,structureHistory,ema})'
].join('\n'));
const day = 86400;
const times = (...days) => days.map(d => ({t:d*day}));

test('weekly close cannot leak into Monday or a forming week', () => {
  const weekly = times(4,11);
  const daily = times(4,9,10,11,17);
  const align = cutoff => [...alignTo(weekly,[25,45],daily,'1W','1D',cutoff)];
  assert.deepEqual(align(18*day),[null,null,25,25,45]);
  assert.deepEqual(align(18*day-1),[null,null,25,25,25]);
});

test('month boundaries include leap days and gaps do not extend a bar', () => {
  const feb = Date.UTC(2024,1,1)/1000/day;
  const result = alignTo(times(feb),[5],times(feb+27,feb+28,feb+33),'1M','1D',Infinity);
  assert.deepEqual([...result],[null,5,5]);
  assert.deepEqual([...alignTo(times(2,3,4),[2,3,4],times(2,5),'1D','1D',Infinity)],[2,4]);
});

test('EMA restarts after missing values', () => {
  assert.deepEqual([...ema([1,3,null,5,7],2)],[null,2,null,null,6]);
});

const bars = [3,6,2,7,3,6,8,2,4,5,4,5,4].map((c,i)=>({t:i*day,c,h:c+.1,l:c-.1}));
const history = (a,n,until=Infinity)=>structureHistory(a,'1D',n,until);
test('confirmed pivots, break classification and invalidation', () => {
  const h=history(bars,1);
  assert.equal(h[3].H,'');
  assert.equal(h[4].H,'HH');
  assert.equal(h[5].trend,'Bullish');
  assert.equal(h[6].breakout,'BOS ↑');
  assert.equal(h[7].breakout,'CHoCH ↓');
  assert.equal(h[7].trend,'Mixed');
  assert.equal(history(bars,1,5*day-1).length,4);
  assert.equal(history([bars[0],bars[1],bars[1]],1)[2].high,undefined);
});

test('later bars never revise earlier signals and labels map to their original wicks', () => {
  for(const n of [1,2,3]){
    const all=history(bars,n);
    for(const [i,s] of all.entries()){
      assert.deepEqual(history(bars.slice(0,i+1),n),all.slice(0,i+1));
      if(s.label.length)assert.equal(s.pivotIndex,i-n);
    }
  }
});

test('TDST levels become available only when the setup completes', () => {
  const {tdSeq,tdColumns}=runInNewContext([
    section('function tdSeq(', 'function paintTD'),
    section('function tdColumns(', '// tail ='),
    '({tdSeq,tdColumns})'
  ].join('\n'));
  const opts={sLen:9,sLook:4,cLen:13,cLook:2,flip:false,qual:true};
  for(const direction of [-1,1]){
    const rows=Array.from({length:27},(_,i)=>{
      const c=100+direction*i;
      return {c,h:c+1,l:c-1};
    });
    const data=tdColumns(tdSeq(rows,opts),rows.length);
    assert.equal(data.td_setup[12],9*direction);
    assert.equal(data.td_tdst_res[11],null);
    assert.equal(data.td_tdst_sup[11],null);
    assert.ok((direction>0?data.td_tdst_sup:data.td_tdst_res)[12]!=null);
    for(let i=1;i<=rows.length;i++){
      const prefix=tdColumns(tdSeq(rows.slice(0,i),opts),i);
      for(const field of Object.keys(data))assert.deepEqual(prefix[field],data[field].slice(0,i));
    }
  }
});

test('same-bar confirmation cannot hide a break of the previous swing',()=>{
  // The new higher pivot is confirmed at 7. The close 6.5 breaks the old high 6.
  const a=[3,6,2,7,6.5].map((c,i)=>({t:i*day,c,h:c,l:c}));
  a[3].c=5; a[3].l=4; // wick above 6, close below it
  const last=history(a,1).at(-1);
  assert.equal(last.high,7);
  assert.equal(last.breakout,'Break ↑');
  assert.equal(last.brokenAt,5*day);
});

test('Coinbase pages reject duplicate, invalid and out-of-range candles',async()=>{
  const seen=[];
  const {fetchCoinbase}=runInNewContext([
    section('function validBar(', 'function putBars('),
    section('const badJoins =', 'async function fetchYahoo'),
    '({fetchCoinbase})'
  ].join('\n'),{sleep:async()=>{},fetchRetry:async url=>{
    const params=new URL(url).searchParams;
    const start=Date.parse(params.get('start'))/1000;
    const end=Date.parse(params.get('end'))/1000;
    seen.push([start,end]);
    const data=[];
    for(let i=start-day;i<=end+day;i+=day)data.push([i,8,12,10,10,9]);
    data.push(data[1],[start,20,12,10,10,9]);
    return {json:async()=>data};
  }});
  const data=await fetchCoinbase('BTC-USD',0,day,null,301*day);
  assert.equal(data.length,302);
  assert.ok(data.every((b,i)=>b.t===i*day && b.l===8));
  assert.deepEqual(seen,[[0,299*day],[300*day,301*day]]);
});

test('partial or duplicate sub-candles cannot be used for repair',async()=>{
  const rows=Array.from({length:24},(_,i)=>[i*3600,1,3,2,2,5]);
  const {cbAgg}=runInNewContext([
    section('function validBar(', 'function putBars('),
    section('const isoT =','async function fixJoins'),
    '({cbAgg})'
  ].join('\n'),{fetchRetry:async()=>({json:async()=>rows})});
  assert.equal((await cbAgg('BTC-USD',0,day)).v,120);
  rows.pop();
  assert.equal(await cbAgg('BTC-USD',0,day),null);
  rows.push(rows[0]);
  assert.equal(await cbAgg('BTC-USD',0,day),null);
});

test('changed historical prices trigger backup and changed remote revisions are merged before writing',async()=>{
  const store=new Map(), log=[];
  const data=[{t:0,c:1},{t:1,c:2}];
  let revision='old';
  const {backup}=runInNewContext([
    section('const hash = s =>','async function ghMeta'),
    section('const barSig =','async function restore()'),
    '({backup})'
  ].join('\n'),{
    SYMS:[{id:'BTC'}],BASES:{'1H':{}},key:()=> 'BTC',fname:()=> 'BTC.json',
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    say:()=>{},getBars:async()=>data,backupDrawings:async()=>{},pushSettings:async()=>{},
    ghMeta:async()=>({size:1,sha:revision}),
    mergeGitHub:async()=>{log.push('merge');return 0},
    ghPut:async(path,text,msg,meta)=>{assert.equal(meta.sha,revision);log.push('put');return ++revisionCounter+''}
  });
  let revisionCounter=0;
  await backup();
  revision='1';
  await backup();
  data[0].c=4;
  await backup();
  revision='remote';
  data[0].c=3;
  await backup();
  assert.deepEqual(log,['merge','put','put','merge','put']);
});

test('moving averages, RSI, Stoch RSI and MACD match independent reference values',()=>{
  const {sma,ema,wma,rsiOf,stochOf}=runInNewContext([
    section('function sma(', 'const hexA'),
    '({sma,ema,wma,rsiOf,stochOf})'
  ].join('\n'));
  const close=Array.from({length:100},(_,i)=>100+(i*17%43)+(i%3)*1.25);
  const r=rsiOf(close,14),k=sma(stochOf(r,14),3);
  const slow=ema(close,26),m=ema(close,12).map((v,i)=>slow[i]==null?null:v-slow[i]);
  // TA-Lib 0.8.4 SMA, EMA, WMA, RSI, STOCH(RSI), EMA12-EMA26 and EMA9 of that spread.
  const expected=[122.05,122.53607579776056,123.01309523809523,46.95185353920518,
    33.80093427338088,51.8873164661801,0.1795493960449619,0.8080150645013585];
  [sma(close,20),ema(close,20),wma(close,20),r,k,sma(k,3),m,ema(m,9)].forEach((a,i)=>{
    assert.ok(Math.abs(a.at(-1)-expected[i])<1e-9);
  });
  assert.deepEqual([...rsiOf([],14)],[]);
  assert.equal(stochOf([1,null,3],3)[2],null);
});

test('cross-asset loads only selected missing daily histories, preserves valid cached curves and reports failures',async()=>{
 const end=Date.UTC(2025,0,31)/1000, start=end-30*day;
 const rows=Array.from({length:31},(_,i)=>({t:start+i*day,c:100+i}));
 const symbols=[{id:'BTC',src:'c'},{id:'ETH',src:'c',code:'ETH-USD'},{id:'NDX',src:'y',code:'^NDX'},{id:'SOL',src:'c',code:'SOL-USD'},{id:'XAU',src:'y'}];
 const cache={'BTC|1D':rows,'ETH|1D':rows,'NDX|1D':rows.slice(0,5)};
 const calls=[],IDATA={},published=[];
 const {crossLoad}=runInNewContext(section('function crossDaily(', 'function paintCrossAsset')+'\n({crossLoad})',{
   getBars:async k=>cache[k]||[],key:(id,tf)=>id+'|'+tf,SYMS:symbols,IDATA,dirty:false,
   buildLegends:()=>published.push(IDATA.crossasset.loading),
   fetchYahoo:async(code,from,interval,until)=>{calls.push([code,from,interval,until]);return rows},
   fetchCoinbase:async code=>{calls.push([code]);throw Error('offline')}
 });
 const result=await crossLoad({back:30,referenceDate:'2025-01-31',s_ETH:true,s_NDX:true,s_SOL:true},'BTC',()=>true);
 assert.equal(result.anchor,130);
 assert.equal(result.assets.find(a=>a.id==='ETH').points.length,31);
 assert.equal(result.assets.find(a=>a.id==='NDX').points.at(-1).r,1);
 assert.equal(result.assets.find(a=>a.id==='SOL').error,'offline');
 assert.equal(result.assets.find(a=>a.id==='XAU').points.length,0);
 assert.deepEqual(calls,[['^NDX',start,'1d',end+day],['SOL-USD']]);
 assert.equal(published[0],true);
 assert.equal(published.at(-1),false);
 assert.equal(cache['NDX|1D'].length,5);
});
test('cross-asset draws rebased daily data at chart coordinates and skips stale histories',()=>{
 const end=30*day,rows=[{t:end-day,c:90},{t:end,c:100}];
 const paths=[];
 const ctx={save(){},restore(){},setLineDash(){},beginPath(){},moveTo(x,y){paths.push(['M',x,y])},lineTo(x,y){paths.push(['L',x,y])},stroke(){}};
 const IDATA={crossasset:{anchor:50000,symbol:'BTC',assets:[]}};
 const {crossAssetResult,paintCrossAsset}=runInNewContext(section('function crossDaily(', 'const tmOf')+'\n({crossAssetResult,paintCrossAsset})',{
   IDATA,INS:{crossasset:{s_ETH:true,c_ETH:'#00ff00',opacity:65}},RT:{crossasset:{}},priceOnly:false,T:[1],cur:'BTC',GM:{x0:0,sp:1},tToL:t=>t/day,act:()=>({priceToCoordinate:p=>p/1000})
 });
 const item=crossAssetResult({id:'ETH'},rows,rows,0,end);
 IDATA.crossasset.assets=[item];
 paintCrossAsset(ctx);
 assert.deepEqual(paths,[['M',29,45],['L',30,50]]);
 assert.equal(crossAssetResult({id:'ETH'},rows,rows,0,end+5*day).points.length,0);
});
