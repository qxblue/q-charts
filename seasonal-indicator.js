/* Seasonal Trajectory chart indicator — deterministic, daily UTC closes only.
   Does not access or modify frozen forecasts on the standalone page. */
(function(root){
  'use strict';
  const DAY=86400;
  const COLORS=['#ff5c8a','#a78bfa','#00f0b5','#ff9f1c','#6ba5ff','#f973f5','#d5f542','#f16e45','#43e8ff','#b3ff7b'];
  function quant(values,q){
    const s=values.filter(Number.isFinite).sort((a,b)=>a-b);
    if(!s.length)return null;
    const k=(s.length-1)*q,i=Math.floor(k);
    return s[i]+(s[Math.ceil(k)]-s[i])*(k-i);
  }
  function calculate(bars,config={}){
    const back=Math.max(7,Math.min(90,Math.trunc(+config.back||14)));
    const ahead=Math.max(7,Math.min(90,Math.trunc(+config.ahead||30)));
    const limit=Math.max(1,Math.min(10,Math.trunc(+config.years||5)));
    const daily=new Map();
    for(const b of bars||[]){
      const t=b.t,c=b.c;
      // The reference is always a completed UTC day, never a partial live candle.
      const currentDay=Math.floor(Date.now()/86400000)*DAY;
      if(Number.isFinite(t)&&Number.isFinite(c)&&c>0&&t%DAY===0&&t<currentDay)daily.set(t,c);
    }
    const dates=[...daily.keys()].sort((a,b)=>a-b);
    if(dates.length<back+15)return {back,ahead,reference:null,years:[],actual:[],median:[],projection:[]};
    const last=dates[dates.length-1];
    let ref=last;
    if(config.reference){
      const requested=typeof config.reference==='number'?config.reference:Date.parse(config.reference+'T00:00:00Z')/1000;
      if(!Number.isFinite(requested)||requested%DAY!==0)throw Error('Use a valid YYYY-MM-DD reference date');
      ref=dates.filter(t=>t<=Math.min(requested,last)).at(-1);
      if(ref==null||requested-ref>4*DAY)throw Error('No completed daily close at the requested reference date');
    }
    const anchor=daily.get(ref);
    const refDate=new Date(ref*1000),month=refDate.getUTCMonth(),day=refDate.getUTCDate(),refYear=refDate.getUTCFullYear();
    const previous=t=>{
      for(let d=0;d<=4;d++)if(daily.has(t-d*DAY))return {t:t-d*DAY,p:daily.get(t-d*DAY)};
      return null;
    };
    let years=[];
    const firstYear=new Date(dates[0]*1000).getUTCFullYear();
    for(let year=refYear-1;year>=firstYear&&years.length<limit;year--){
      const candidate=Date.UTC(year,month,Math.min(day,new Date(Date.UTC(year,month+1,0)).getUTCDate()))/1000;
      const center=previous(candidate);
      if(!center)continue;
      const points=[];
      for(let d=-back;d<=ahead;d++){
        const p=d===0?center.p:daily.get(candidate+d*DAY);
        points.push({d,t:ref+d*DAY,pct:p==null?null:100*(p/center.p-1)});
      }
      if(points.filter(p=>p.pct!=null).length<Math.ceil((back+ahead+1)*.65))continue;
      years.push({year,color:COLORS[years.length%COLORS.length],points});
    }
    const median=[];
    for(let d=-back;d<=ahead;d++){
      const values=years.map(y=>y.points[d+back].pct);
      median.push({d,t:ref+d*DAY,pct:quant(values,.5),p10:quant(values,.1),p90:quant(values,.9)});
    }
    const actual=[];
    for(let d=-back;d<=Math.min(ahead,Math.floor((last-ref)/DAY));d++){
      const p=d===0?anchor:daily.get(ref+d*DAY);
      if(p!=null)actual.push({d,t:ref+d*DAY,pct:100*(p/anchor-1)});
    }
    const projection=median.filter(p=>p.d>=0&&p.pct!=null).map(p=>({d:p.d,t:p.t,price:anchor*(1+p.pct/100),pct:p.pct}));
    return {back,ahead,reference:ref,anchor,years,actual,median,projection};
  }
  const api=Object.freeze({calculate,COLORS});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.QSeasonalIndicator=api;
})(typeof globalThis==='undefined'?this:globalThis);
