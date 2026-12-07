"use strict";
const metrics={
  cold:{label:"Low temperature",index:1,unit:"°F",digits:1,sort:"low",description:"Lower of the 7 and 8 a.m. readings"},
  heat:{label:"High temperature",index:2,unit:"°F",digits:1,sort:"high",description:"Higher of the 7 and 8 a.m. readings"},
  wind:{label:"Sustained wind",index:3,unit:" mph",digits:1,sort:"high",description:"Average of the 7 and 8 a.m. wind speeds"},
  gust:{label:"Wind gust",index:4,unit:" mph",digits:1,sort:"high",description:"Larger of the two sampled gusts"},
  daylight:{label:"Daylight",index:5,unit:" min",digits:1,sort:"low",description:"Minutes after sunrise from 7 to 8 a.m."},
  rain:{label:"Precipitation",index:6,unit:" mm",digits:1,sort:"high",description:"Total over the game hour"},
  sun:{label:"Sunlight at the surface",index:7,unit:" W/m²",digits:0,sort:"high",description:"Average modeled solar radiation over the game hour"},
};
const records=[["cold","Coldest"],["heat","Hottest"],["wind","Windiest · sustained"],["gust","Biggest gust"],["daylight","Darkest"]];
const $=id=>document.getElementById(id);
const ui=Object.fromEntries(["records","metric","year","day","chart","chartTitle","coverage","detail","pickedDate","pickedValue","pickedContext","sort","metricHead","rows","prev","next","pageStatus"].map(id=>[id,$(id)]));
const defaults={metric:"cold",year:"",day:""};
const clearButtons=[...document.querySelectorAll(".clear-filter")];
const dayNames={1:"Monday",3:"Wednesday",5:"Friday"};
const formatFull=new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:"UTC"});
const formatShort=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const formatAxis=new Intl.DateTimeFormat("en-US",{month:"short",timeZone:"UTC"});
const pageSize=10;
let games=[],shown=[],chron=[],sorted=[],selected=null,selectedIndex=-1,page=0,points=[];
let ready=false, chartGeometry=null;
const ctx=ui.chart.getContext("2d");
function fmt(v,m){return v==null?"Not available":v.toLocaleString("en-US",{maximumFractionDigits:m.digits})+m.unit;}
function label(v){const x=document.createElement("span");x.textContent=v;return x;}
function appendOption(select,value,text){const el=document.createElement("option");el.value=value;el.textContent=text;select.append(el);}
function recordFor(key){
  const m=metrics[key], field=m.index;
  return games.filter(g=>g.v[field]!=null&&(key==="daylight"||!g.v[11])).reduce((best,g)=>!best||(m.sort==="low"?g.v[field]<best.v[field]:g.v[field]>best.v[field])?g:best,null);
}
function buildRecords(){
  ui.records.replaceChildren();
  for(const [key,name] of records){
    const row=recordFor(key), btn=document.createElement("button");btn.type="button";btn.className="record";btn.dataset.metric=key;
    const n=label(name);n.className="name";const value=document.createElement("strong");value.textContent=fmt(row.v[metrics[key].index],metrics[key]);
    const d=label(formatShort.format(row.t));d.className="date";btn.append(n,value,d);
    btn.addEventListener("click",()=>{ui.metric.value=key;ui.year.value="";ui.day.value="";ui.sort.value=metrics[key].sort;filter(row.iso);$("explore").scrollIntoView({block:"start",behavior:"auto"});ui.metric.focus({preventScroll:true});});
    ui.records.append(btn);
  }
}
function writeURL(){
  const u=new URL(location.href);
  for(const [k,v] of Object.entries({metric:ui.metric.value,year:ui.year.value,day:ui.day.value,date:selected?.iso,sort:ui.sort.value})){
    if(v)u.searchParams.set(k,v); else u.searchParams.delete(k);
  }
  history.replaceState(null,"",u);
}
function paintDetail(){
  const row=selected,m=metrics[ui.metric.value];ui.detail.hidden=!row;
  if(!row)return;
  ui.pickedDate.textContent=formatFull.format(row.t);
  ui.pickedValue.textContent=fmt(row.v[m.index],m);
  const a=row.v, parts=[];
  if(a[8]!=null&&a[9]!=null)parts.push("7 a.m. "+fmt(a[8],metrics.cold)+", 8 a.m. "+fmt(a[9],metrics.heat));
  if(a[5]!=null)parts.push(fmt(a[5],metrics.daylight)+" of daylight");
  if(a[10]){const [h,minute]=a[10].split(":");parts.push("sunrise "+Number(h)+":"+minute+" a.m.");}
  parts.push(a[11]?"ECMWF IFS estimate":"ERA5 weather estimate");
  ui.pickedContext.textContent=parts.join(" · ");
}
function updateSelected(row,{sync=true,locate=false}={}){
  if(!row)return;
  selected=row;selectedIndex=chron.findIndex(g=>g.iso===row.iso);
  if(locate){const i=sorted.findIndex(g=>g.iso===row.iso);if(i>=0)page=Math.floor(i/pageSize);}
  paintDetail();draw();paintTable();
  if(sync)writeURL();
}
function filter(preferred){
  const k=ui.metric.value,m=metrics[k];
  for(const b of clearButtons)b.hidden=ui[b.dataset.clear].value===defaults[b.dataset.clear];
  shown=games.filter(g=>(!ui.year.value||g.iso.slice(0,4)===ui.year.value)&&(!ui.day.value||g.day===Number(ui.day.value)));
  chron=shown.filter(g=>g.v[m.index]!=null);
  sorted=[...chron].sort((a,b)=>{
    const s=ui.sort.value;
    if(s==="high"||s==="low"){const d=a.v[m.index]-b.v[m.index];return (s==="high"?-d:d)||b.t-a.t;}
    return s==="old"?a.t-b.t:b.t-a.t;
  });
  page=0;
  const keep=chron.find(g=>g.iso===preferred);
  selected=keep??sorted[0]??null;selectedIndex=chron.findIndex(g=>g.iso===selected?.iso);
  const i=sorted.findIndex(g=>g.iso===selected?.iso);if(i>=0)page=Math.floor(i/pageSize);
  ui.chartTitle.textContent=m.label+" by game";
  ui.metricHead.textContent=m.label;
  ui.coverage.textContent=chron.length.toLocaleString()+" of "+shown.length.toLocaleString()+" scheduled games shown · "+m.description;
  for(const btn of ui.records.querySelectorAll(".record"))btn.setAttribute("aria-pressed",String(k===btn.dataset.metric&&!ui.year.value&&!ui.day.value));
  paintDetail();paintTable();draw();writeURL();
}
function paintTable(){
  const rows=sorted.slice(page*pageSize,page*pageSize+pageSize),m=metrics[ui.metric.value], frag=document.createDocumentFragment();
  for(const row of rows){
    const tr=document.createElement("tr");if(row.iso===selected?.iso)tr.setAttribute("aria-current","true");
    const a=document.createElement("td"),b=document.createElement("td"),btn=document.createElement("button");btn.type="button";btn.className="date-button";
    btn.textContent=dayNames[row.day]+", "+formatShort.format(row.t);btn.dataset.date=row.iso;
    btn.addEventListener("click",()=>{updateSelected(row);ui.rows.querySelector('[data-date="'+row.iso+'"]')?.focus({preventScroll:true});});
    a.append(btn);b.textContent=fmt(row.v[m.index],m);tr.append(a,b);frag.append(tr);
  }
  if(!rows.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=2;td.textContent="No games match these filters.";tr.append(td);frag.append(tr);}
  ui.rows.replaceChildren(frag);
  ui.prev.disabled=page===0;ui.next.disabled=(page+1)*pageSize>=sorted.length;
  ui.pageStatus.textContent=rows.length?(page*pageSize+1).toLocaleString()+"–"+(page*pageSize+rows.length).toLocaleString()+" of "+sorted.length.toLocaleString():"0 games";
}
function draw(){
  if(!ctx||!ready)return;
  const box=ui.chart.getBoundingClientRect();if(box.width<50||box.height<50)return;
  const dpr=Math.min(devicePixelRatio||1,2),w=box.width,h=box.height;
  if(ui.chart.width!==Math.round(w*dpr)||ui.chart.height!==Math.round(h*dpr)){ui.chart.width=Math.round(w*dpr);ui.chart.height=Math.round(h*dpr);}
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,w,h);points=[];chartGeometry=null;
  const cs=getComputedStyle(document.documentElement), col=k=>cs.getPropertyValue(k).trim();
  if(!chron.length){ctx.fillStyle=col("--dim");ctx.font="14px system-ui";ctx.fillText("No data for these filters.",14,30);return;}
  const m=metrics[ui.metric.value], x0=54,x1=w-13,y0=16,y1=h-29;
  const vals=chron.map(g=>g.v[m.index]), a=Math.min(...vals), z=Math.max(...vals), raw=Math.max(1,(z-a)/4);
  const step=[1,2,5,10,15,20,25,50,100].find(i=>i>=raw)??Math.ceil(raw/100)*100;
  const lo=Math.floor(a/step)*step, hi=Math.max(lo+step,Math.ceil(z/step)*step);
  const single=Boolean(ui.year.value);
  const t0=single?Date.UTC(Number(ui.year.value),0,1):games[0].t,t1=single?Date.UTC(Number(ui.year.value)+1,0,1):games.at(-1).t;
  const px=t=>x0+(t-t0)/(t1-t0)*(x1-x0), py=v=>y1-(v-lo)/(hi-lo)*(y1-y0);
  chartGeometry={x0,x1,y0,y1,w,h};
  ctx.font="11px system-ui";ctx.textBaseline="middle";ctx.strokeStyle=col("--edge");ctx.fillStyle=col("--dim");
  for(let v=lo;v<=hi;v+=step){const y=py(v);ctx.beginPath();ctx.moveTo(x0,y);ctx.lineTo(x1,y);ctx.stroke();ctx.textAlign="right";ctx.fillText(String(v),x0-8,y);}
  const years=single?(w<500?[0,3,6,9]:[0,2,4,6,8,10]).map(month=>Date.UTC(Number(ui.year.value),month,1)):(w<500?[2005,2015,2025]:[2005,2010,2015,2020,2025]).map(y=>Date.UTC(y,0,1));
  for(const t of years){const x=px(t);ctx.textAlign=x>x1-20?"right":x<x0+20?"left":"center";ctx.fillText(single?formatAxis.format(t):String(new Date(t).getUTCFullYear()),x,y1+15);}
  const radius=chron.length>1000?1.7:chron.length>270?2.25:3.0;
  ctx.fillStyle=col("--dot");ctx.globalAlpha=chron.length>1000?.39:.59;ctx.beginPath();
  for(const g of chron){const x=px(g.t),y=py(g.v[m.index]);points.push({x,y,g});ctx.moveTo(x+radius,y);ctx.arc(x,y,radius,0,Math.PI*2);}
  ctx.fill();ctx.globalAlpha=1;
  if(selected){const x=px(selected.t),y=py(selected.v[m.index]);ctx.strokeStyle=col("--accent");ctx.lineWidth=1.5;ctx.beginPath();ctx.setLineDash([3,4]);ctx.moveTo(x,y0);ctx.lineTo(x,y1);ctx.stroke();ctx.setLineDash([]);ctx.beginPath();ctx.arc(x,y,6,0,2*Math.PI);ctx.fillStyle=col("--sheet");ctx.fill();ctx.stroke();ctx.lineWidth=1;}
}
ui.chart.addEventListener("click",event=>{
  if(!chartGeometry||!points.length)return;const b=ui.chart.getBoundingClientRect(),x=event.clientX-b.left,y=event.clientY-b.top;
  const {x0,x1,y0,y1}=chartGeometry;if(x<x0-8||x>x1+8||y<y0-8||y>y1+8)return;
  const distance=p=>(p.x-x)**2+(p.y-y)**2;
  const best=points.reduce((a,p)=>distance(p)<distance(a)?p:a,points[0]);updateSelected(best.g,{locate:true});
});
ui.chart.addEventListener("keydown",event=>{
  if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key)||!chron.length)return;
  event.preventDefault();const i=event.key==="Home"?0:event.key==="End"?chron.length-1:Math.min(chron.length-1,Math.max(0,selectedIndex+(event.key==="ArrowLeft"?-1:1)));
  updateSelected(chron[i],{locate:true});
});
async function start(){
  const response=await fetch("./games.json");
  if(!response.ok)throw new Error("Archive unavailable");
  const all=await response.json();
  games=all.map(v=>{const t=Date.parse(v[0]+"T00:00:00Z");return {v,iso:v[0],t,day:new Date(t).getUTCDay()};});
  for(const [k,m] of Object.entries(metrics))appendOption(ui.metric,k,m.label);
  for(const year of [...new Set(games.map(g=>g.iso.slice(0,4)))].reverse())appendOption(ui.year,year,year);
  const q=new URLSearchParams(location.search), key=q.get("metric");
  ui.metric.value=Object.hasOwn(metrics,key)?key:"cold";
  if([...ui.year.options].some(o=>o.value===q.get("year")))ui.year.value=q.get("year");
  if(["1","3","5"].includes(q.get("day")))ui.day.value=q.get("day");
  if(["recent","old","high","low"].includes(q.get("sort")))ui.sort.value=q.get("sort");
  else if(Object.hasOwn(metrics,key))ui.sort.value=metrics[key].sort;
  buildRecords();ready=true;
  for(const field of [ui.metric,ui.year,ui.day,ui.sort])field.addEventListener("change",()=>filter(field===ui.sort?null:selected?.iso));
  for(const b of clearButtons)b.addEventListener("click",()=>{
    const k=b.dataset.clear;ui[k].value=defaults[k];ui[k].focus({preventScroll:true});filter(selected?.iso);
  });
  ui.prev.addEventListener("click",()=>{if(page>0){page--;paintTable();}});
  ui.next.addEventListener("click",()=>{if((page+1)*pageSize<sorted.length){page++;paintTable();}});
  new ResizeObserver(draw).observe(ui.chart);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change",draw);
  const exact=q.get("date")??(Object.hasOwn(metrics,key)&&!ui.year.value&&!ui.day.value?recordFor(key)?.iso:null);
  filter(exact);
}
start().catch(()=>{ui.coverage.textContent="The game archive didn’t load. Refresh to try again.";ui.detail.hidden=true;});
