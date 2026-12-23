"use strict";
const metrics={
  firstPull:{label:"First-pull temperature",index:8,unit:"°F",digits:0,sort:"recent",description:"Temperature at 7 a.m."},
  cold:{label:"Low temperature",index:1,unit:"°F",digits:0,sort:"low",description:"Lower of the 7 and 8 a.m. readings"},
  heat:{label:"High temperature",index:2,unit:"°F",digits:0,sort:"high",description:"Higher of the 7 and 8 a.m. readings"},
  wind:{label:"Sustained wind",index:3,unit:" mph",digits:1,sort:"high",description:"Average of the 7 and 8 a.m. wind speeds"},
  gust:{label:"Wind gust",index:4,unit:" mph",digits:1,sort:"high",description:"Larger of the two sampled gusts"},
  daylight:{label:"Daylight",index:5,unit:" min",digits:1,sort:"low",description:"Minutes after sunrise from 7 to 8 a.m."},
  rain:{label:"Precipitation",index:6,unit:" in",digits:3,sort:"high",description:"Total over the game hour"},
  sun:{label:"Solar irradiance",index:7,unit:" W/m²",digits:0,sort:"high",description:"Average sunlight power reaching each square meter from 7 to 8 a.m. (modeled)"},
};
const records=[
  ["cold","Coldest game"],
  ["heat","Hottest game"],
  ["wind","Windiest game"],
  ["gust","Gustiest game"],
  ["daylight","Darkest game"],
];
const $=id=>document.getElementById(id);
const ui=Object.fromEntries(["view","daylightKeys","daylightHelp","records","metric","year","day","chart","chartTip","hoverDate","hoverValue","chartTitle","coverage","chartKey","metricKey","layerKeys","sunriseLabel","sunriseKey","windKey","rainKey","guide","pinMark","hoverMark","detail","pickedDate","pickedValue","pickedContext","sort","metricHead","rows","prev","next","pageStatus","zoomIn","zoomOut","zoomReset","zoomRange"].map(id=>[id,$(id)]));
function gameDaylightView(){return ui.view.value==="gameDaylight";}
function currentMetric(){return gameDaylightView()?metrics.daylight:metrics[ui.metric.value];}
function sunriseMinutes(row){
  if(!row.v[10])return null;
  const [h,m,s=0]=row.v[10].split(":").map(Number);
  return h*60+m+s/60;
}
function gameLight(row){
  const sunrise=sunriseMinutes(row);
  if(sunrise==null)return null;
  const after=clamp(480-sunrise,0,60);
  return {sunrise,after,before:60-after};
}
function lightSummary(row){
  const light=gameLight(row);
  if(!light)return "Sunrise unavailable";
  const after=Math.round(light.after);
  return after+" min after sunrise · "+(60-after)+" min before sunrise";
}
const PAST_YEAR="past-year";
const defaults={metric:"firstPull",year:PAST_YEAR,day:""};
const clearButtons=[...document.querySelectorAll(".clear-filter")];
const dayNames={0:"Sunday",1:"Monday",2:"Tuesday",3:"Wednesday",4:"Thursday",5:"Friday",6:"Saturday"};
const extraGameEvidence={
  "2022-11-24":"Thanksgiving extra game · announced at 7 a.m.",
  "2023-11-23":"Thanksgiving extra game · confirmed played",
  "2024-11-28":"Thanksgiving extra game · confirmed played",
  "2026-11-26":"Thanksgiving extra game · confirmed played",
};
const formatFull=new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:"UTC"});
const formatShort=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const formatAxis=new Intl.DateTimeFormat("en-US",{month:"short",timeZone:"UTC"});
const pageSize=10;
let games=[],shown=[],chron=[],sorted=[],selected=null,selectedIndex=-1,page=0,points=[];
let ready=false, chartGeometry=null, hovered=null, pinnedTipOpen=false;
const pointForGame=new Map();
let sunrisePreference=null;
const stripHeight=80;
const weatherStrips={
  sunrise:{title:"Sunrise · a.m. Pacific",color:"--sunrise"},
  wind:{title:"Sustained wind · mph",color:"--wind"},
  rain:{title:"Rain · in",color:"--rain"},
};
const ctx=ui.chart.getContext("2d");
// Safari can target GestureEvents at the document and omit their coordinates.
// Track the pointer on the window, including when the chart scrolls underneath it.
let lastPointer=null;
function rememberPointer(e){lastPointer={x:e.clientX,y:e.clientY};}
window.addEventListener("pointermove",rememberPointer,{capture:true,passive:true});
window.addEventListener("mousemove",rememberPointer,{capture:true,passive:true});
document.documentElement.addEventListener("mouseleave",()=>{lastPointer=null;});
function chartPosition(e){
  const r=ui.chart.getBoundingClientRect();
  const contains=p=>p&&p.x>=r.left&&p.x<=r.right&&p.y>=r.top&&p.y<=r.bottom;
  const nativeGesture=e.type.startsWith("gesture");
  // A trackpad pinch happens at the cursor, not at Safari's gesture centroid.
  if(nativeGesture&&lastPointer)return contains(lastPointer)?lastPointer:null;
  const p={x:e.clientX,y:e.clientY};
  if(Number.isFinite(p.x)&&Number.isFinite(p.y)&&(p.x!==0||p.y!==0))return contains(p)?p:null;
  if(e.composedPath().includes(ui.chart))return {x:r.left+r.width/2,y:r.top+r.height/2};
  return contains(lastPointer)?lastPointer:null;
}
const DAY=86400000, pauseStart=Date.UTC(2020,2,18), pauseEnd=Date.UTC(2020,7,31);
let view=null, activeYear=null, touch=null, drag=null, ignoreClickUntil=0, safariGesture=null;
let drawFrame=0, lastSafariGesture=-Infinity;
const zoomLabel=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const tickDate=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:"UTC"});
let visibleChron=[];
const YEAR_SPAN=365*DAY;
function rollingYear(now){
  // Archive dates are Pacific civil dates represented as UTC midnight.
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"numeric",day:"numeric"}).formatToParts(now);
  const date=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  const tomorrow=Date.UTC(+date.year,+date.month-1,+date.day+1);
  return [tomorrow-YEAR_SPAN,tomorrow-1];
}
const pastYearDomain=rollingYear(new Date());
function fullDomain(){
  if(ui.year.value===PAST_YEAR)return pastYearDomain;
  const y=Number(ui.year.value);
  return y?[Date.UTC(y,0,1),Date.UTC(y+1,0,1)-1]:[games[0].t,games.at(-1).t];
}
// Past year is also an entry point to the archive. Let an outward pinch
// or the minus button continue straight into the multi-year view.
function zoomBounds(){
  return ui.year.value===PAST_YEAR
    ? [Math.min(games[0].t,pastYearDomain[0]),Math.max(games.at(-1).t,pastYearDomain[1])]
    : fullDomain();
}
function clamp(n,a,b){return Math.min(b,Math.max(a,n));}
function isZoomed(){return !!view&&view.span<fullDomain()[1]-fullDomain()[0]-DAY/100;}
function setView(start,span){
  hideHover();
  const expand=ui.year.value===PAST_YEAR&&span>YEAR_SPAN;
  if(expand)ui.year.value="";
  const [lo,hi]=fullDomain();
  span=clamp(span,Math.min(14*DAY,hi-lo),hi-lo);
  view={start:clamp(start,lo,hi-span),span};
  if(expand)filter(selected?.iso,{keepView:true});
  else requestDraw();
}
function requestDraw(){if(!drawFrame)drawFrame=requestAnimationFrame(()=>{drawFrame=0;draw();});}
function resetView(){cancelInteractions();view=null;draw();}
function frac(clientX){
  const r=ui.chart.getBoundingClientRect(),g=chartGeometry;
  return g?clamp((clientX-r.left-g.x0)/(g.x1-g.x0),0,1):.5;
}
function visibleDomain(){
  return view?[view.start,view.start+view.span]:fullDomain();
}
function zoomBy(factor,at=.5){
  if(!ready)return;
  const [a,b]=visibleDomain(),anchor=a+(b-a)*at;
  const [lo,hi]=zoomBounds();
  const span=clamp((b-a)*factor,Math.min(14*DAY,hi-lo),hi-lo);
  setView(anchor-span*at,span);
}
function zoomControls(t0,t1){
  const span=t1-t0;
  ui.chart.classList.toggle("zoomed",isZoomed());
  ui.zoomOut.disabled=ui.year.value!==PAST_YEAR&&!isZoomed();
  ui.zoomReset.hidden=!isZoomed();
  ui.zoomIn.disabled=span<=14*DAY+.1;
  ui.zoomRange.textContent=zoomLabel.format(Math.floor(t0/DAY)*DAY)+" to "+zoomLabel.format(Math.floor(t1/DAY)*DAY);
}
function ticks(t0,t1,w){
  const span=(t1-t0)/DAY,count=w<500?3:5;
  if(span<=100){
    const step=Math.max(1,Math.ceil(span/count));
    const out=[];for(let t=Math.ceil(t0/DAY)*DAY;t<=t1;t+=step*DAY)out.push([t,tickDate.format(t)]);
    return out;
  }
  const months=span<=760, base=new Date(t0);
  let step=months?Math.max(1,Math.ceil(span/(30.5*count))):Math.max(1,Math.ceil(span/(365.25*count)));
  if(!months&&step>=4&&step<=5)step=5;
  let t=months?Date.UTC(base.getUTCFullYear(),Math.floor(base.getUTCMonth()/step)*step,1):Date.UTC(Math.ceil(base.getUTCFullYear()/step)*step,0,1);
  const out=[];
  for(let i=0;i<24&&t<=t1;i++){
    if(t>=t0)out.push([t,months?formatAxis.format(t)+(span>365?" ’"+String(new Date(t).getUTCFullYear()).slice(-2):""):String(new Date(t).getUTCFullYear())]);
    const d=new Date(t);t=months?Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+step,1):Date.UTC(d.getUTCFullYear()+step,0,1);
  }
  return out;
}
const unitButtons=[...document.querySelectorAll('[data-temperature-unit]')];
let temperatureUnit="F";
try{if(localStorage.getItem("mu-temperature-unit")==="C")temperatureUnit="C";}catch{}
function displayUnit(m){
  if(m.unit==="°F")return "°"+temperatureUnit;
  if(m.unit===" mph"&&temperatureUnit==="C")return " km/h";
  return m.unit;
}
function displayValue(v,m){
  if(v==null||temperatureUnit!=="C")return v;
  if(m.unit==="°F")return (v-32)*5/9;
  if(m.unit===" mph")return v*1.609344;
  return v;
}
function fmt(v,m){
  if(v==null)return "Not available";
  let value=displayValue(v,m);
  if(m.unit==="°F"&&Math.abs(value)<.5)value=0;
  return value.toLocaleString("en-US",{maximumFractionDigits:m.digits})+displayUnit(m);
}
function paintTemperatureUnits(){
  for(const btn of unitButtons)btn.setAttribute("aria-pressed",String(btn.dataset.temperatureUnit===temperatureUnit));
  const windLabel=$("windLabel");if(windLabel)windLabel.textContent="Wind ("+displayUnit(metrics.wind).trim()+")";
}
function paintMetricKey(){
  const m=currentMetric();
  ui.metricKey.textContent=gameDaylightView()?"Sunrise · Pacific time":"Left axis · "+m.label+" ("+displayUnit(m).trim()+")";
}
function changeTemperatureUnit(unit){
  if(!["F","C"].includes(unit)||unit===temperatureUnit)return;
  temperatureUnit=unit;
  try{localStorage.setItem("mu-temperature-unit",unit);}catch{}
  paintTemperatureUnits();
  if(!ready)return;
  const wasPinned=pinnedTipOpen;hideHover();
  for(const btn of ui.records.querySelectorAll(".record")){
    const key=btn.dataset.metric,row=recordFor(key),m=metrics[key];
    btn.querySelector("strong").textContent=fmt(row.v[m.index],m);
  }
  paintMetricKey();paintDetail();paintTable();draw();
  if(wasPinned)openSelectedTip();
}
paintTemperatureUnits();
for(const btn of unitButtons)btn.addEventListener("click",()=>changeTemperatureUnit(btn.dataset.temperatureUnit));
function formatGameValue(value, metric){
  if(value != null && metric === metrics.daylight) value = Math.round(value);
  return fmt(value, metric);
}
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
    btn.addEventListener("click",()=>{ui.view.value="weather";ui.metric.value=key;ui.year.value="";ui.day.value="";ui.sort.value=metrics[key].sort;filter(row.iso);$("explore").scrollIntoView({block:"start",behavior:"auto"});ui.metric.focus({preventScroll:true});});
    ui.records.append(btn);
  }
}
function writeURL(){
  const u=new URL(location.href);
  for(const [k,v] of Object.entries({view:gameDaylightView()?"gameDaylight":null,metric:ui.metric.value,year:ui.year.value||"all",day:ui.day.value,date:selected?.iso,sort:ui.sort.value})){
    if(v)u.searchParams.set(k,v); else u.searchParams.delete(k);
  }
  history.replaceState(null,"",u);
}
function paintDetail(){
  const row=selected,m=currentMetric();ui.detail.hidden=!row;
  if(!row)return;
  ui.detail.classList.toggle("daylight-detail",gameDaylightView());
  ui.pickedDate.textContent=formatFull.format(row.t);
  ui.pickedValue.textContent=gameDaylightView()?lightSummary(row):formatGameValue(row.v[m.index],m);
  const a=row.v, parts=[];
  if(a[8]!=null&&a[9]!=null)parts.push("7 a.m. "+fmt(a[8],metrics.cold)+", 8 a.m. "+fmt(a[9],metrics.heat));
  if(a[5]!=null)parts.push(formatGameValue(a[5],metrics.daylight)+" of daylight");
  if(a[10]){const [h,minute]=a[10].split(":");parts.push("sunrise "+Number(h)+":"+minute+" a.m.");}
  if(extraGameEvidence[row.iso])parts.push(extraGameEvidence[row.iso]);
  else if(![1,3,5].includes(row.day))parts.push("Extra game · announced at 7 a.m.");
  if(a[11])parts.push("Provisional weather · ECMWF IFS");
  if(!gameDaylightView()&&ui.metric.value==="firstPull")parts.push(...weatherReadings(row));
  ui.pickedContext.textContent=parts.join(" · ");
}
function updateSelected(row,{sync=true,locate=false}={}){
  if(!row)return;
  hideHover();
  selected=row;selectedIndex=chron.findIndex(g=>g.iso===row.iso);
  if(locate){const i=sorted.findIndex(g=>g.iso===row.iso);if(i>=0)page=Math.floor(i/pageSize);}
  paintDetail();draw();paintTable();
  if(sync)writeURL();
}
function filter(preferred,{keepView=false}={}){
  if(!keepView){
    cancelInteractions();
    if(activeYear!==ui.year.value)view=null;
  }
  activeYear=ui.year.value;
  const k=ui.metric.value,m=currentMetric(),gameLightView=gameDaylightView();
  for(const b of clearButtons)b.hidden=(gameLightView&&b.dataset.clear==="metric")||ui[b.dataset.clear].value===defaults[b.dataset.clear];
  const [from,to]=fullDomain();
  shown=games.filter(g=>g.t>=from&&g.t<=to&&(!ui.day.value||g.day===Number(ui.day.value)));
  chron=shown.filter(g=>gameLightView?sunriseMinutes(g)!=null:g.v[m.index]!=null);
  sorted=[...chron].sort((a,b)=>{
    const s=ui.sort.value;
    if(s==="high"||s==="low"){const d=a.v[m.index]-b.v[m.index];return (s==="high"?-d:d)||b.t-a.t;}
    return s==="old"?a.t-b.t:b.t-a.t;
  });
  page=0;
  const keep=chron.find(g=>g.iso===preferred);
  selected=keep??sorted[0]??null;selectedIndex=chron.findIndex(g=>g.iso===selected?.iso);
  const i=sorted.findIndex(g=>g.iso===selected?.iso);if(i>=0)page=Math.floor(i/pageSize);
  ui.metric.disabled=gameLightView;
  ui.daylightHelp.hidden=!gameLightView;
  ui.chart.setAttribute("aria-label",gameLightView?"Game daylight by date, 7 to 8 a.m. Pacific; sunrise separates before and after sunrise":"Archive weather scatter plot");
  ui.chartTitle.textContent=gameLightView?"Daylight during play · 7–8 a.m.":m.label+" by date";
  ui.metricHead.textContent=gameLightView?"Game daylight":m.label;
  paintMetricKey();
  ui.metricKey.classList.toggle("daylight", k==="daylight"||gameLightView);
  ui.metricKey.classList.toggle("sunrise-line",gameLightView);
  ui.coverage.textContent=chron.length.toLocaleString()+" of "+shown.length.toLocaleString()+" archive mornings shown · "+(gameLightView?"Sunrise within the game hour":m.description);
  for(const btn of ui.records.querySelectorAll(".record"))btn.setAttribute("aria-pressed",String(!gameLightView&&k===btn.dataset.metric&&!ui.year.value&&!ui.day.value));
  paintDetail();paintTable();draw();writeURL();
}
function paintTable(){
  const rows=sorted.slice(page*pageSize,page*pageSize+pageSize),m=currentMetric(), frag=document.createDocumentFragment();
  for(const row of rows){
    const tr=document.createElement("tr");if(row.iso===selected?.iso)tr.setAttribute("aria-current","true");
    const a=document.createElement("td"),b=document.createElement("td"),btn=document.createElement("button");btn.type="button";btn.className="date-button";
    btn.textContent=dayNames[row.day]+", "+formatShort.format(row.t);btn.dataset.date=row.iso;
    btn.addEventListener("click",()=>{updateSelected(row);ui.rows.querySelector('[data-date="'+row.iso+'"]')?.focus({preventScroll:true});});
    a.append(btn);b.textContent=gameDaylightView()?lightSummary(row):fmt(row.v[m.index],m);tr.append(a,b);frag.append(tr);
  }
  if(!rows.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=2;td.textContent="No games match these filters.";tr.append(td);frag.append(tr);}
  ui.rows.replaceChildren(frag);
  ui.prev.disabled=page===0;ui.next.disabled=(page+1)*pageSize>=sorted.length;
  ui.pageStatus.textContent=rows.length?(page*pageSize+1).toLocaleString()+"–"+(page*pageSize+rows.length).toLocaleString()+" of "+sorted.length.toLocaleString():"0 games";
}
function drawSunriseBand(t0,t1,px,x0,x1,y0,y1,col){
  const earliest = 5 * 60 + 30;
  const latest = 8 * 60;
  const y = minutes => y0 + (minutes - earliest) / (latest - earliest) * (y1 - y0);
  ctx.save();
  ctx.beginPath();ctx.rect(x0,y0,x1-x0,y1-y0);ctx.clip();
  ctx.strokeStyle=col("--sunrise");ctx.fillStyle=col("--sunrise-fill");
  let segment=[];
  function paintSegment(){
    if(!segment.length)return;
    ctx.beginPath();
    ctx.moveTo(segment[0].x,segment[0].y);
    for(const point of segment.slice(1))ctx.lineTo(point.x,point.y);
    if(segment.length===1)ctx.lineTo(segment[0].x+1,segment[0].y);
    ctx.stroke();
    const first=segment[0], last=segment.at(-1);
    // Shade from sunrise to the end of the game at 8 a.m.
    ctx.lineTo(Math.max(first.x+1,last.x),y1);
    ctx.lineTo(first.x,y1);
    ctx.closePath();ctx.fill();
    segment=[];
  }
  for(const game of chron){
    if(game.t<t0-8*DAY||game.t>t1+8*DAY)continue;
    const sunrise = game.v[10];
    if(!sunrise){
      paintSegment();
      continue;
    }
    if(segment.length&&game.t-segment.at(-1).t>8*DAY)paintSegment();
    const [hour, minute, second = 0] = sunrise.split(":").map(Number);
    segment.push({t:game.t,x:px(game.t),y:y(hour * 60 + minute + second / 60)});
  }
  paintSegment();
  ctx.restore();
  ctx.fillStyle=col("--sunrise");ctx.textAlign="left";
  for(let minutes = earliest; minutes <= latest; minutes += 30){
    const clock = Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0");
    ctx.fillText(clock,x1+7,y(minutes));
  }
}

// Connect neighboring archive mornings only. Leave long archive gaps blank,
// and show clock changes as steps rather than fictitious gradual sunrises.
const pacificOffset=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",timeZoneName:"shortOffset"});
function clockChangeDate(from,to){
  const offset=t=>pacificOffset.formatToParts(new Date(t+12*3600000)).find(p=>p.type==="timeZoneName").value;
  const before=offset(from);
  for(let t=from+DAY;t<=to;t+=DAY)if(offset(t)!==before)return t;
  return null;
}
function daylightSegments(rows,t0,t1){
  const segments=[];let segment=[];
  const finish=()=>{if(segment.length)segments.push(segment);segment=[];};
  for(const row of rows){
    if(row.t<t0-8*DAY||row.t>t1+8*DAY)continue;
    const minutes=sunriseMinutes(row);
    if(minutes==null){finish();continue;}
    const prev=segment.at(-1);
    if(prev&&row.t-prev.t>8*DAY)finish();
    else if(prev&&Math.abs(minutes-prev.minutes)>30){
      const change=clockChangeDate(prev.t,row.t);
      if(change!=null)segment.push({t:change,minutes:prev.minutes},{t:change,minutes});
    }
    segment.push({t:row.t,minutes});
  }
  finish();return segments;
}
function drawGameDaylight(t0,t1,px,py,x0,x1,y0,y1,col){
  ctx.save();ctx.beginPath();ctx.rect(x0,y0,x1-x0,y1-y0);ctx.clip();
  for(const segment of daylightSegments(shown,t0,t1)){
    const first=segment[0],last=segment.at(-1);
    const boundary=[{t:first.t-DAY/2,minutes:first.minutes},...segment,{t:last.t+DAY/2,minutes:last.minutes}];
    const left=px(boundary[0].t),right=px(boundary.at(-1).t);
    ctx.fillStyle=col("--game-dark");ctx.fillRect(left,y0,right-left,y1-y0);
    ctx.fillStyle=col("--game-light");ctx.beginPath();ctx.moveTo(left,y0);ctx.lineTo(right,y0);
    for(const p of [...boundary].reverse())ctx.lineTo(px(p.t),py(p.minutes));
    ctx.closePath();ctx.fill();
    // Actual sunrise may fall outside the game hour; don't draw a false 7 a.m. line.
    ctx.strokeStyle=col("--game-sunrise");ctx.lineWidth=2;ctx.beginPath();
    boundary.forEach((p,i)=>{if(i)ctx.lineTo(px(p.t),py(p.minutes));else ctx.moveTo(px(p.t),py(p.minutes));});ctx.stroke();
  }
  ctx.restore();
}

function weatherReadings(row,all=false){
  const parts=[];
  if(all||ui.windKey.checked)parts.push("Wind "+fmt(row.v[metrics.wind.index],metrics.wind));
  if(all)parts.push("Gust "+fmt(row.v[metrics.gust.index],metrics.gust));
  if(all||ui.rainKey.checked)parts.push("Rain "+fmt(row.v[metrics.rain.index],metrics.rain));
  return parts;
}
function drawWeatherStrip(key,top,x0,x1,px,col){
  const layer=weatherStrips[key], sunrise=key==="sunrise";
  const index=sunrise?10:metrics[key].index;
  const step=key==="wind"?(temperatureUnit==="C"?10:5):.05;
  const upper=sunrise?480:Math.max(step,Math.ceil(Math.max(...chron.map(g=>displayValue(g.v[index],metrics[key])??0))/step)*step);
  const lower=sunrise?330:0;
  const highY=top+20, lowY=top+stripHeight-5;
  const y=value=>sunrise?highY+(value-lower)/(upper-lower)*(lowY-highY):lowY-value/upper*(lowY-highY);
  ctx.fillStyle=col(layer.color);ctx.textAlign="left";ctx.fillText(key==="wind"?"Sustained wind · "+displayUnit(metrics.wind).trim():layer.title,x0,top+8);
  ctx.fillStyle=col("--dim");ctx.textAlign="right";
  ctx.fillText(sunrise?"5:30":upper.toLocaleString("en-US"),x0-8,highY);
  ctx.fillText(sunrise?"8:00":"0",x0-8,lowY);
  ctx.strokeStyle=col("--edge");ctx.beginPath();ctx.moveTo(x0,lowY);ctx.lineTo(x1,lowY);ctx.stroke();
  ctx.strokeStyle=ctx.fillStyle=col(layer.color);
  ctx.globalAlpha=visibleChron.length>1000?.45:.8;
  ctx.beginPath();
  for(const g of visibleChron){
    const reading=g.v[index];
    if(reading==null)continue;
    const x=px(g.t);
    if(key==="rain"){
      if(reading>0){ctx.moveTo(x,lowY);ctx.lineTo(x,y(reading));}
    }else{
      const value=sunrise?Number(reading.slice(0,2))*60+Number(reading.slice(3,5))+Number(reading.slice(6))/60:displayValue(reading,metrics[key]);
      const cy=y(value);ctx.moveTo(x+1.5,cy);ctx.arc(x,cy,1.5,0,2*Math.PI);
    }
  }
  if(key==="rain")ctx.stroke();else ctx.fill();
  ctx.globalAlpha=1;
}

function draw(){
  if(!ctx||!ready)return;
  const [t0,t1]=visibleDomain();
  const gameLightView=gameDaylightView();
  const firstPull=!gameLightView&&ui.metric.value==="firstPull", detailed=t1-t0<=5*365.25*DAY;
  const sunriseOn=firstPull&&(sunrisePreference??detailed);
  ui.sunriseKey.checked=sunriseOn;
  ui.sunriseLabel.textContent=sunriseOn&&detailed?"Sunrise (right axis · Pacific)":"Sunrise (Pacific)";
  ui.chartKey.hidden=!chron.length;
  ui.layerKeys.hidden=!firstPull;
  ui.daylightKeys.hidden=!gameLightView;
  const strips=[];
  if(firstPull&&chron.length){
    if(sunriseOn&&!detailed)strips.push("sunrise");
    if(ui.windKey.checked)strips.push("wind");
    if(ui.rainKey.checked)strips.push("rain");
  }
  const extraHeight=strips.length*stripHeight;
  ui.chart.style.height=extraHeight?"calc(var(--plot-height) + "+extraHeight+"px)":"";
  const box=ui.chart.getBoundingClientRect();if(box.width<50||box.height<50)return;
  const dpr=Math.min(devicePixelRatio||1,2),w=box.width,h=box.height;
  if(ui.chart.width!==Math.round(w*dpr)||ui.chart.height!==Math.round(h*dpr)){ui.chart.width=Math.round(w*dpr);ui.chart.height=Math.round(h*dpr);}
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,w,h);points=[];pointForGame.clear();chartGeometry=null;
  const cs=getComputedStyle(document.documentElement), col=k=>cs.getPropertyValue(k).trim();
  zoomControls(t0,t1);
  if(!chron.length){visibleChron=[];paintGuide();ctx.fillStyle=col("--dim");ctx.font="14px system-ui";ctx.fillText("No data for these filters.",14,30);return;}
  const showSunrise=sunriseOn&&detailed;
  const m=currentMetric(), x0=gameLightView?64:54,x1=w-(firstPull?45:13),y0=16,y1=h-extraHeight-29;
  visibleChron=chron.filter(g=>g.t>=t0&&g.t<=t1);
  // Keep the vertical scale steady while moving through dates. Re-scaling it on
  // every horizontal movement makes points appear to jump under the cursor.
  const vals=chron.map(g=>displayValue(g.v[m.index],m)), a=Math.min(...vals), z=Math.max(...vals);
  const raw=Math.max(m===metrics.rain ? 0.01 : 1,(z-a)/4);
  const daylightOnly = ui.metric.value === "daylight";
  const step = gameLightView ? 15 : daylightOnly ? 15 : ([.01,.02,.05,.1,.2,.5,1,2,5,10,15,20,25,50,100].find(i=>i>=raw) ?? Math.ceil(raw/100)*100);
  const lo = gameLightView ? 420 : daylightOnly ? 0 : Math.floor(a/step)*step;
  const hi = gameLightView ? 480 : daylightOnly ? 60 : Math.max(lo+step,Math.ceil(z/step)*step);
  const px=t=>x0+(t-t0)/(t1-t0)*(x1-x0), py=v=>y1-(v-lo)/(hi-lo)*(y1-y0);
  const radius=visibleChron.length>1000?1.7:visibleChron.length>270?2.25:3;
  chartGeometry={x0,x1,y0,y1,bottom:h-29,w,h,radius};
  ctx.font="11px system-ui";ctx.textBaseline="middle";ctx.strokeStyle=col("--edge");ctx.fillStyle=col("--dim");
  if(t0<pauseEnd&&t1>pauseStart){
    const l=px(Math.max(t0,pauseStart)), r=px(Math.min(t1,pauseEnd));
    ctx.fillStyle=col("--accentbg");ctx.fillRect(l,y0,r-l,y1-y0);
    if(r-l>86){ctx.fillStyle=col("--accent");ctx.textAlign="center";ctx.fillText("COVID pause",(l+r)/2,y0+12);}
    ctx.fillStyle=col("--dim");
  }
  if(gameLightView)drawGameDaylight(t0,t1,px,py,x0,x1,y0,y1,col);
  for(let v=lo;v<=hi;v+=step){const y=py(v);ctx.beginPath();ctx.moveTo(x0,y);ctx.lineTo(x1,y);ctx.stroke();ctx.textAlign="right";ctx.fillText(gameLightView?Math.floor(v/60)+":"+String(v%60).padStart(2,"0"):v.toLocaleString("en-US"),x0-8,y);}
  if(showSunrise)drawSunriseBand(t0,t1,px,x0,x1,y0,y1,col);
  strips.forEach((key,i)=>drawWeatherStrip(key,y1+4+i*stripHeight,x0,x1,px,col));
  ctx.fillStyle=col("--dim");
  for(const [t,label] of ticks(t0,t1,w)){const x=px(t);ctx.textAlign=x>x1-20?"right":x<x0+20?"left":"center";ctx.fillText(label,x,h-14);}
  ctx.fillStyle=col(daylightOnly ? "--sunrise" : "--dot");ctx.globalAlpha=visibleChron.length>1000?.39:.59;ctx.beginPath();
  for(const g of visibleChron){
    const x=px(g.t),y=py(gameLightView?clamp(sunriseMinutes(g),420,480):displayValue(g.v[m.index],m));
    const point={x,y,g};
    points.push(point);pointForGame.set(g,point);
    if(!gameLightView){ctx.moveTo(x+radius,y);ctx.arc(x,y,radius,0,Math.PI*2);}
  }
  ctx.fill();ctx.globalAlpha=1;
  paintGuide();
}
function placeMarker(marker,point){
  marker.hidden=!point;
  if(point){marker.style.left=point.x+"px";marker.style.top=point.y+"px";}
}
function paintGuide(){
  const pin=pointForGame.get(selected), preview=pointForGame.get(hovered);
  placeMarker(ui.pinMark,pin);
  placeMarker(ui.hoverMark,preview);
  const focus=preview??pin;
  ui.guide.hidden=!focus;
  if(!focus)return;
  ui.guide.style.left=focus.x+"px";
  ui.guide.style.top=chartGeometry.y0+"px";
  ui.guide.style.height=(chartGeometry.bottom-chartGeometry.y0)+"px";
}
// The archive is chronological. Look up the nearest date using x alone.
function nearestPoint(event,directHit=false){
  if(!chartGeometry||!points.length)return null;
  const b=ui.chart.getBoundingClientRect(),x=event.clientX-b.left,y=event.clientY-b.top;
  const {x0,x1,y0,bottom}=chartGeometry;
  if(x<x0-5||x>x1+5||y<y0-5||y>bottom+5)return null;
  let lo=0,hi=points.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(points[mid].x<x)lo=mid+1;else hi=mid;
  }
  const before=points[Math.max(0,lo-1)],after=points[Math.min(lo,points.length-1)];
  let best=x-before.x<=after.x-x?before:after;
  // At archive scale several dates share a screen pixel. A click directly on
  // an outlier still belongs to that visible dot, even if another date is closer in x.
  if(directHit){
    const hitRadius=chartGeometry.radius+1;
    let distance=hitRadius**2;
    let first=lo;
    while(first>0&&points[first-1].x>=x-hitRadius)first--;
    for(let i=first;i<points.length&&points[i].x<=x+hitRadius;i++){
      const p=points[i], d=(p.x-x)**2+(p.y-y)**2;
      if(d<distance){distance=d;best=p;}
    }
  }
  return best;
}
function clearHover(){
  if(!pinnedTipOpen)ui.chartTip.hidden=true;
  if(hovered){hovered=null;paintGuide();}
}
function hideHover(){
  pinnedTipOpen=false;
  clearHover();
}
function wideView(){
  const [start,end]=visibleDomain();
  return end-start>YEAR_SPAN;
}
function showHover(event){
  if(event.pointerType==="touch"||event.buttons||drag||touch||safariGesture)return clearHover();
  const point=nearestPoint(event);
  if(!point)return clearHover();
  if(hovered===point.g)return;
  hovered=point.g;paintGuide();
  if(!wideView())showGameTip(point);
  else if(!pinnedTipOpen)ui.chartTip.hidden=true;
}
function openSelectedTip(){
  const point=pointForGame.get(selected);
  if(!point||!wideView())return;
  pinnedTipOpen=true;
  showGameTip(point);
}
function showGameTip(point){
  const row=point.g,m=currentMetric();
  const groups=[];
  if(gameDaylightView()){
    groups.push(lightSummary(row));
    if(row.v[10])groups.push("Sunrise "+row.v[10].slice(0,5).replace(/^0/,"")+" a.m.");
  }
  const inSummary=pinnedTipOpen&&[metrics.daylight,metrics.wind,metrics.gust,metrics.rain].includes(m);
  if(!gameDaylightView()&&m!==metrics.firstPull&&!inSummary)groups.push(m.label+" · "+formatGameValue(row.v[m.index],m));
  if(!gameDaylightView()&&(m===metrics.firstPull||pinnedTipOpen)){
    const temps=["7 a.m. "+fmt(row.v[8],metrics.firstPull)];
    if(row.v[9]!=null)temps.push("8 a.m. "+fmt(row.v[9],metrics.firstPull));
    groups.push(temps.join(" · "));
    const light=[];
    const daylight=row.v[metrics.daylight.index];
    if(daylight!=null)light.push(formatGameValue(daylight,metrics.daylight)+" of daylight");
    if(row.v[10])light.push("Sunrise "+row.v[10].slice(0,5).replace(/^0/,"")+" a.m.");
    if(light.length)groups.push(light.join(" · "));
    const weather=weatherReadings(row,pinnedTipOpen);
    if(weather.length)groups.push(weather.join(" · "));
  }
  ui.hoverDate.textContent=formatFull.format(row.t);
  ui.hoverValue.textContent=groups.join(pinnedTipOpen?"\n":" · ");
  ui.chartTip.hidden=false;
  const width=ui.chartTip.offsetWidth,height=ui.chartTip.offsetHeight,g=chartGeometry;
  const left=point.x+width+20>g.w?point.x-width-12:point.x+12;
  const top=point.y-height-12<8?point.y+12:point.y-height-12;
  ui.chartTip.style.left=clamp(left,8,Math.max(8,g.w-width-8))+"px";
  ui.chartTip.style.top=clamp(top,8,Math.max(8,g.h-height-8))+"px";
}
for(const key of [ui.sunriseKey,ui.windKey,ui.rainKey]){
  key.addEventListener("change",()=>{
    if(key===ui.sunriseKey)sunrisePreference=key.checked;
    hideHover();draw();paintDetail();
  });
}
ui.chart.addEventListener("pointermove",showHover);
ui.chart.addEventListener("pointerleave",clearHover);
window.addEventListener("pointerdown",event=>{
  if(pinnedTipOpen&&event.target!==ui.chart)hideHover();
},{capture:true});
ui.chart.addEventListener("blur",hideHover);
ui.chart.addEventListener("pointerdown",hideHover);
window.addEventListener("scroll",hideHover,{capture:true,passive:true});
ui.chart.addEventListener("click",event=>{
  if(Date.now()<ignoreClickUntil)return;
  const point=nearestPoint(event,true);
  if(!point)return;
  updateSelected(point.g,{locate:true});
  openSelectedTip();
});
ui.chart.addEventListener("keydown",event=>{
  if(event.key==="Escape"){hideHover();return;}
  if((event.key==="Enter"||event.key===" ")&&wideView()){
    event.preventDefault();openSelectedTip();return;
  }
  if(["+","=","-","0"].includes(event.key)){event.preventDefault();if(event.key==="0")resetView();else zoomBy(event.key==="-"?1.8:1/1.8);return;}
  if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key)||!visibleChron.length)return;
  event.preventDefault();
  const active=visibleChron.findIndex(g=>g.iso===selected?.iso);
  const i=event.key==="Home"?0:event.key==="End"?visibleChron.length-1:clamp(active+(event.key==="ArrowLeft"?-1:1),0,visibleChron.length-1);
  updateSelected(visibleChron[i],{locate:true});
});
ui.zoomIn.addEventListener("click",()=>zoomBy(1/1.8));
ui.zoomOut.addEventListener("click",()=>zoomBy(1.8));
ui.zoomReset.addEventListener("click",()=>{resetView();ui.zoomIn.focus();});
window.addEventListener("wheel",e=>{
  if(!ready||!chartGeometry)return;
  const position=chartPosition(e);if(!position)return;
  const unit=e.deltaMode===1?16:e.deltaMode===2?chartGeometry.x1-chartGeometry.x0:1;
  if(e.ctrlKey||e.metaKey){
    e.preventDefault();
    // Some Safari versions send both event families for the same pinch.
    if(safariGesture||touch?.kind==="pinch"||performance.now()-lastSafariGesture<100)return;
    const delta=(e.deltaY||e.deltaX)*unit;
    zoomBy(Math.exp(clamp(delta*.008,-1,1)),frac(position.x));
  }else if(Math.abs(e.deltaX)>Math.abs(e.deltaY)){
    e.preventDefault();
    if(safariGesture||touch||drag||!isZoomed())return;
    const [start,end]=visibleDomain(),span=end-start;
    setView(start+e.deltaX*unit/(chartGeometry.x1-chartGeometry.x0)*span,span);
  }
},{capture:true,passive:false});
ui.chart.addEventListener("pointerdown",e=>{
  if(e.pointerType!=="mouse"||e.button!==0||!isZoomed()||!chartGeometry)return;
  const [start,end]=visibleDomain();
  drag={id:e.pointerId,x:e.clientX,start,span:end-start,width:chartGeometry.x1-chartGeometry.x0,moved:false};
  ui.chart.setPointerCapture(e.pointerId);
});
ui.chart.addEventListener("pointermove",e=>{
  if(!drag||e.pointerId!==drag.id)return;
  let dx=e.clientX-drag.x;
  if(Math.abs(dx)<5&&!drag.moved)return;
  drag.moved=true;ui.chart.classList.add("dragging");setView(drag.start-dx/drag.width*drag.span,drag.span);
});
function finishDrag(){
  if(drag?.moved)ignoreClickUntil=Date.now()+500;
  if(drag&&ui.chart.hasPointerCapture(drag.id))ui.chart.releasePointerCapture(drag.id);
  drag=null;ui.chart.classList.remove("dragging");
}
function cancelInteractions(){finishDrag();touch=null;safariGesture=null;hideHover();}
ui.chart.addEventListener("pointerup",finishDrag);
ui.chart.addEventListener("pointercancel",finishDrag);
ui.chart.addEventListener("lostpointercapture",finishDrag);
window.addEventListener("blur",()=>{lastPointer=null;cancelInteractions();});
function pinchTouches(t){const a=t[0],b=t[1];return {mid:(a.clientX+b.clientX)/2,dist:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)};}
function startPinch(t){const [a,b]=visibleDomain(),p=pinchTouches(t);return {kind:"pinch",span:b-a,anchor:a+(b-a)*frac(p.mid),dist:Math.max(1,p.dist)};}
function startTouchPan(f){
  const [start,end]=visibleDomain();
  return {kind:"pan",start,span:end-start,width:chartGeometry.x1-chartGeometry.x0,x:f.clientX,y:f.clientY,active:false};
}
ui.chart.addEventListener("touchstart",e=>{
  if(!ready||!chartGeometry)return;
  if(e.touches.length===2){e.preventDefault();touch=startPinch(e.touches);ignoreClickUntil=Date.now()+500;}
  else if(e.touches.length===1&&isZoomed()){
    touch=startTouchPan(e.touches[0]);
  }
},{passive:false});
ui.chart.addEventListener("touchmove",e=>{
  if(!ready||!chartGeometry)return;
  if(e.touches.length===2){
    e.preventDefault();if(touch?.kind!=="pinch")touch=startPinch(e.touches);
    const p=pinchTouches(e.touches),[lo,hi]=zoomBounds(),span=clamp(touch.span*touch.dist/Math.max(1,p.dist),Math.min(14*DAY,hi-lo),hi-lo);
    setView(touch.anchor-span*frac(p.mid),span);ignoreClickUntil=Date.now()+500;
  }else if(e.touches.length===1&&touch?.kind==="pan"){
    const f=e.touches[0],dx=f.clientX-touch.x,dy=f.clientY-touch.y;
    if(!touch.active&&Math.abs(dy)>Math.abs(dx)){touch=null;return;}
    if(!touch.active&&Math.abs(dx)<6)return;
    e.preventDefault();touch.active=true;setView(touch.start-dx/touch.width*touch.span,touch.span);ignoreClickUntil=Date.now()+500;
  }
},{passive:false});
ui.chart.addEventListener("touchend",e=>{
  if(touch?.kind==="pinch"||touch?.active)ignoreClickUntil=Date.now()+500;
  touch=e.touches.length===1&&touch&&chartGeometry?startTouchPan(e.touches[0]):null;
});
ui.chart.addEventListener("touchcancel",()=>{touch=null;ignoreClickUntil=Date.now()+500;});
function beginSafariGesture(e,position){
  const [a,b]=visibleDomain(),at=frac(position.x);
  safariGesture={at,anchor:a+(b-a)*at,span:b-a,scale:e.scale>0?e.scale:1};
}
// Capture before Safari's page-zoom handler, even when it targets the document.
window.addEventListener("gesturestart",e=>{
  if(!ready||!chartGeometry)return;
  const position=chartPosition(e);if(!position)return;
  e.preventDefault();
  if(touch?.kind==="pinch")return;
  hideHover();finishDrag();beginSafariGesture(e,position);ignoreClickUntil=Date.now()+500;
},{capture:true,passive:false});
window.addEventListener("gesturechange",e=>{
  if(!ready||!chartGeometry)return;
  const position=chartPosition(e);if(!safariGesture&&!position)return;
  e.preventDefault();
  if(touch?.kind==="pinch")return;
  if(!safariGesture)beginSafariGesture({scale:1},position);
  const scale=e.scale>0?e.scale:1;
  const [lo,hi]=zoomBounds(),span=clamp(safariGesture.span*safariGesture.scale/scale,Math.min(14*DAY,hi-lo),hi-lo);
  setView(safariGesture.anchor-span*safariGesture.at,span);
  ignoreClickUntil=Date.now()+500;
},{capture:true,passive:false});
window.addEventListener("gestureend",e=>{
  if(!safariGesture)return;
  e.preventDefault();safariGesture=null;lastSafariGesture=performance.now();ignoreClickUntil=Date.now()+500;
},{capture:true,passive:false});
function readGame(values){
  const v=values.slice(), index=metrics.rain.index;
  if(v[index]!=null)v[index]/=25.4; // Source mm to display inches, before scaling or rounding.
  const iso=v[0], t=Date.parse(iso+"T00:00:00Z");
  return {v,iso,t,day:new Date(t).getUTCDay()};
}
async function start(){
  const response=await fetch("./games.json",{cache:"no-cache"});
  if(!response.ok)throw new Error("Archive unavailable");
  const all=await response.json();
  games=all.map(readGame);
  for(const [k,m] of Object.entries(metrics)){
    const name = k === "sun" ? m.label+" ("+m.unit.trim()+")" : m.label;
    appendOption(ui.metric,k,name);
  }
  for(const year of [...new Set(games.map(g=>g.iso.slice(0,4)))].reverse())appendOption(ui.year,year,year);
  const q=new URLSearchParams(location.search), key=q.get("metric");
  ui.metric.value=Object.hasOwn(metrics,key)?key:defaults.metric;
  ui.view.value=q.get("view")==="gameDaylight"?"gameDaylight":"weather";
  const year = q.get("year");
  const years = Array.from(ui.year.options, option=>option.value);
  if(year==="all"){
    ui.year.value="";
  }else if(year && years.includes(year)){
    ui.year.value = year;
  }else if(ui.metric.value === defaults.metric && !year && q.has("date")){
    const dateYear = q.get("date")?.slice(0,4);
    ui.year.value = years.includes(dateYear) ? dateYear : PAST_YEAR;
  }else{
    ui.year.value = ui.metric.value===defaults.metric ? PAST_YEAR : "";
  }
  if(["1","3","4","5"].includes(q.get("day")))ui.day.value=q.get("day");
  if(["recent","old","high","low"].includes(q.get("sort")))ui.sort.value=q.get("sort");
  else ui.sort.value=metrics[ui.metric.value].sort;
  buildRecords();ready=true;
  for(const field of [ui.view,ui.metric,ui.year,ui.day,ui.sort])field.addEventListener("change",()=>filter(field===ui.sort?null:selected?.iso));
  for(const b of clearButtons)b.addEventListener("click",()=>{
    const k=b.dataset.clear;ui[k].value=defaults[k];ui[k].focus({preventScroll:true});filter(selected?.iso);
  });
  ui.prev.addEventListener("click",()=>{if(page>0){page--;paintTable();}});
  ui.next.addEventListener("click",()=>{if((page+1)*pageSize<sorted.length){page++;paintTable();}});
  new ResizeObserver(()=>{hideHover();draw();}).observe(ui.chart);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change",draw);
  const exact=q.get("date")??(Object.hasOwn(metrics,key)&&key!=="firstPull"&&!ui.year.value&&!ui.day.value?recordFor(key)?.iso:null);
  filter(exact);
}
start().catch(()=>{ui.coverage.textContent="The game archive didn’t load. Refresh to try again.";ui.detail.hidden=true;});

