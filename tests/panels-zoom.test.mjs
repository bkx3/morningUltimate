import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../test/chart-lab/panels.html",import.meta.url),"utf8");
const script = source.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const archive = JSON.parse(await readFile(new URL("../test/hall-of-fame/games.json",import.meta.url),"utf8"));
const day = 86_400_000;

async function openPanel() {
  const elements = new Map(), frames=[], captured=new Set();
  const get=id=>elements.get(id);
  let now=1000;
  class Element {
    constructor(tag, id) {
      this.tag=tag; this.id=id; this.children=[]; this.events=new Map(); this.value="";
      this.classList={toggle(){},add(){},remove(){}};
      this.clientWidth=854; this.clientHeight=tag==="canvas"?250:420;
    }
    set id(value) { if(value) elements.set(value,this); this._id=value; }
    get id() { return this._id; }
    addEventListener(key,fn) { this.events.set(key,[...(this.events.get(key)||[]),fn]); }
    emit(type,fields={}) {
      const e={type,clientX:0,clientY:0,target:this,composedPath:()=>[this],preventDefault(){this.defaultPrevented=true;},...fields};
      for(const fn of this.events.get(type)||[])fn(e);
      return e;
    }
    getBoundingClientRect() { return {left:20,right:874,top:120,bottom:540,width:854,height:420}; }
    setPointerCapture(id){captured.add(id);}
    hasPointerCapture(id){return captured.has(id);}
    releasePointerCapture(id){captured.delete(id);}
    setAttribute(){}
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=children;}
    add(option){if(!this.children.length)this.value=option.value;this.children.push(option);}
    querySelectorAll(){return [{value:"temp"},{value:"sun"}];}
  }
  const context=new Proxy({}, {get:(t,k)=>t[k]??(()=>{})});
  class Canvas extends Element {getContext(){return context;}}
  for(const [,tag,id] of source.matchAll(/<(\w+)[^>]* id="([^"]+)"/g)) {
    if(tag==="canvas")new Canvas(tag,id);else new Element(tag,id);
  }
  const plot=get("plot"),win=new Element("window");
  const env={
    document:{getElementById:get,documentElement:new Element("html"),createElement:t=>t==="canvas"?new Canvas(t):new Element(t)},
    window:win, HTMLCanvasElement:Canvas, performance:{now:()=>now},
    getComputedStyle:()=>({getPropertyValue:()=>"#555"}), requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},
    ResizeObserver:class{observe(){}}, matchMedia:()=>({addEventListener(){}}),
    Option:class{constructor(t,v){this.value=v;}},fetch:async()=>({ok:true,json:async()=>archive})
  };
  const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
  const api=await new AsyncFunction(...Object.keys(env),script+
    "\nreturn {domain:()=>[start,end],scale:()=>tempBounds,ticks:()=>tempTicks,selected:()=>rows[selected].iso};")(...Object.values(env));
  function flush(){while(frames.length)frames.shift()();}
  flush();
  return {...api,plot, get,win,flush,advance:ms=>{now+=ms;},
    point:(x=262,y=300)=>win.emit("pointermove",{clientX:x,clientY:y}),
    wheel:(props={})=>win.emit("wheel",{clientX:262,clientY:300,deltaX:0,deltaY:0,deltaMode:0,...props}),
    native:(type,scale)=>win.emit(type,{scale}),
    touch:(type,...xs)=>plot.emit(type,{touches:xs.map(clientX=>({clientX,clientY:300}))})};
}
function near(value,expected){assert.ok(Math.abs(value-expected)<1, value+" ≠ "+expected);}
function timeAt([start,end],frac){return start+frac*(end-start);}

test("temperature uses a labeled annual range that contains every first pull and preserves its shape while panning",async()=>{
  const h=await openPanel();
  assert.equal(h.get("year").value,"2026");
  assert.deepEqual(h.scale(),[40,70]);
  assert.deepEqual(h.ticks(),[40,45,50,55,60,65,70]);
  for(const r of archive.filter(r=>r[0].startsWith("2026")))assert.ok(r[8]>=40&&r[8]<=70);
  h.get("zoom-in").emit("click"); h.wheel({deltaX:70}); h.flush();
  assert.deepEqual(h.scale(),[40,70]);
  h.get("year").value="2013";h.get("year").emit("change");h.flush();
  assert.ok(h.scale()[0]<=34.9);assert.equal(h.domain()[0], Date.UTC(2013,0,1));
});

test("document-targeted Safari pinch preserves a noncentral date and suppresses duplicated wheel events in either order",async()=>{
  const h=await openPanel(); const full=h.domain(), initialSpan=full[1]-full[0];
  h.point(); // 200px into an 800px drawable area
  const anchor=timeAt(full,.25);
  h.wheel({ctrlKey:true,deltaY:-8});
  assert.ok(h.native("gesturestart",1).defaultPrevented);
  h.native("gesturechange",2); h.wheel({ctrlKey:true,deltaY:-40});h.flush();
  let [start,end]=h.domain();near(end-start,initialSpan/2);near(timeAt([start,end],.25),anchor);
  h.native("gesturechange",1.5);h.flush();near(h.domain()[1]-h.domain()[0],initialSpan/1.5);
  h.native("gestureend",1.5);const after=h.domain();h.wheel({ctrlKey:true,deltaY:-30});
  assert.deepEqual(h.domain(),after);
  h.advance(130);h.wheel({ctrlKey:true,deltaY:-30});near(timeAt(h.domain(),.25),anchor);
  assert.equal(h.selected(),"2026-12-04");
  h.point(10,90);assert.equal(h.native("gesturestart",1).defaultPrevented,undefined);
});

test("wheel and mouse panning retain span, suppress drag selection and don't claim ordinary vertical scrolling",async()=>{
  const h=await openPanel();
  h.get("zoom-in").emit("click");const before=h.domain(), span=before[1]-before[0];
  assert.ok(h.wheel({deltaX:40}).defaultPrevented);
  near(h.domain()[0],before[0]+40/800*span);near(h.domain()[1]-h.domain()[0],span);
  assert.equal(h.wheel({deltaY:28}).defaultPrevented,undefined);
  h.wheel({deltaX:-40});near(h.domain()[0],before[0]);
  const point=(type,x)=>h.plot.emit(type,{pointerId:1,isPrimary:true,button:0,pointerType:"mouse",clientX:x,clientY:300,target:h.get("temp-plot")});
  point("pointerdown",360);point("pointermove",385);point("pointermove",440);
  near(h.domain()[0],before[0]-80/800*span);
  point("pointerup",440);assert.equal(h.selected(),"2026-12-04");
  for(let i=0;i<12;i++)h.plot.emit("keydown",{key:"+"});
  near(h.domain()[1]-h.domain()[0],14*day);
  h.plot.emit("keydown",{key:"0"});assert.equal(h.domain()[0],Date.UTC(2026,0,1));
});

test("touch pinch follows its moving midpoint, transitions to one-finger pan and leaves the year reset available",async()=>{
  const h=await openPanel();const full=h.domain(), anchor=timeAt(full,.25);
  assert.ok(h.touch("touchstart",212,312).defaultPrevented);
  h.touch("touchmove",202,402);const [start,end]=h.domain(),span=end-start;
  near(span,(full[1]-full[0])/2);near(timeAt([start,end],.30),anchor);
  h.point();h.native("gesturechange",2);assert.deepEqual(h.domain(),[start,end]);
  h.touch("touchend",402);
  h.native("gesturechange",2);assert.deepEqual(h.domain(),[start,end]);
  h.touch("touchmove",442);near(h.domain()[0],start-40/800*span);
  h.touch("touchend");assert.equal(h.selected(),"2026-12-04");
  h.get("zoom-reset").emit("click");assert.deepEqual(h.domain(),full);
});
