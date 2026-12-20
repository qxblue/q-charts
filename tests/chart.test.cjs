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
