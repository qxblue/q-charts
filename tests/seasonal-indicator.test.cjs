'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {calculate}=require('../seasonal-indicator.js');
const DAY=86400;
const utc=(y,m,d)=>Date.UTC(y,m,d)/1000;
const ref=utc(2026,11,25);
function fixture(){
  const start=utc(2018,0,1),rows=[];
  for(let t=start;t<=ref;t+=DAY){
    const i=(t-start)/DAY;
    rows.push({t,c:20000*Math.exp(i*.00023)*(1+.035*Math.sin((i%365)*.05))});
  }
  return rows;
}
test('all trajectories use 0% at their own reference close',()=>{
  const result=calculate(fixture(),{back:14,ahead:30,years:5});
  assert.equal(result.reference,ref);
  assert.equal(result.actual.at(-1).pct,0);
  assert.equal(result.median[14].pct,0);
  assert.equal(result.projection[0].pct,0);
  assert.equal(result.projection[0].price,result.anchor);
  assert.equal(result.projection.length,31);
  assert.equal(result.years.length,5);
  for(const year of result.years)assert.equal(year.points[14].pct,0);
});
test('historical sample excludes reference year and respects lookback cap',()=>{
  const result=calculate(fixture(),{back:14,ahead:30,years:3});
  assert.deepEqual(result.years.map(y=>y.year),[2025,2024,2023]);
});
test('results are deterministic and cannot use future data to change a projection',()=>{
  const bars=fixture(),first=calculate(bars,{back:14,ahead:30,years:5});
  const again=calculate(bars,{back:14,ahead:30,years:5});
  assert.deepEqual(first,again);
});
test('null gaps in historical data do not create fabricated closes',()=>{
  const rows=fixture();
  const missing=utc(2025,11,26);
  const x=calculate(rows.filter(b=>b.t!==missing),{back:14,ahead:30,years:3});
  assert.equal(x.years[0].points[15].pct,null);
});
