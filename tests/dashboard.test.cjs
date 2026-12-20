const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const src=fs.readFileSync('dashboard.js','utf8');
const {metrics,monthsBefore,date,sectors}=require('node:vm').runInNewContext(src.slice(0,src.indexOf('const $='))+';({metrics,monthsBefore,date,sectors})');
const day=86400;
test('calendar ranges clamp month ends and Nasdaq is the stock baseline',()=>{
  assert.equal(date(monthsBefore(Date.parse('2024-03-31')/1000,1)),'2024-02-29');
  assert.equal(sectors.Stocks[0].code,'^NDX');
  assert.equal(sectors.Stocks.length,10);
});
test('daily averages use previous history and weekly EMA excludes forming week',()=>{
  const bars=Array.from({length:211},(_,i)=>({t:(4+i)*day,c:i+1,h:i+2,l:i}));
  const {ma}=metrics(bars,3,bars.at(-1).t);
  [140,186.5,111.5].forEach((v,i)=>assert.ok(Math.abs(ma[i]-(211/v-1)*100)<1e-8));
});
test('daily swing comparison waits for right hand confirmation',()=>{
  const bars=[4,8,5,10,6,9,3,7].map((c,i)=>({t:i*day,c,h:c+1,l:c-1}));
  for(const [n,label] of [[5,'HH'],[6,'HL'],[7,'LH'],[8,'LL']]){
    assert.equal(metrics(bars.slice(0,n),1,8*day).latest[0].label,label);
  }
});
test('Indexes & Gold starts with DXY and VIX off but available',()=>{
  const group=sectors['Indexes & Gold'];
  assert.deepEqual(Array.from(group.filter(s=>s.hidden),s=>s.id),['DXY','VIX']);
  assert.deepEqual(Array.from(group.filter(s=>!s.hidden),s=>s.id),['NDX','SPX','SOX','XAU']);
});
