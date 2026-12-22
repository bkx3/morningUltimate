import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import archive from "./helpers/archive-baseline.mjs";

// Exercise the real handlers without a browser. Native Safari input and layout
// still require a trackpad check on staging; these tests do not simulate Safari.
const root = new URL("../", import.meta.url);
const source = (await readFile(new URL("test/almanac/hall.js", root), "utf8"))
  .replace(/start\(\)\.catch\([\s\S]*$/, "");
const DAY = 86400000;

class Element {
  constructor() {
    this.listeners = new Map(); this.children = []; this.value = ""; this.captures = new Set();this.dataset = {};
    this.left = 20; this.top = 200; this.layoutWidth = 1000; this.layoutHeight = 365;
    this.style = {};this.offsetWidth = 250;this.offsetHeight = 80;
    this.classList = { toggle() {}, add() {}, remove() {} };
  }
  addEventListener(name, fn) { this.listeners.set(name, [...(this.listeners.get(name) ?? []), fn]); }
  dispatch(type, properties = {}) {
    const e = { type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; },
      composedPath: () => [this], ...properties };
    for (const fn of this.listeners.get(type) ?? []) fn(e);
    return e;
  }
  getBoundingClientRect() {
    const height=this.layoutHeight+Number(this.style.height?.match(/\+ (\d+)px/)?.[1]??0);
    return { left:this.left, top:this.top, width:this.layoutWidth, height, right:this.left+this.layoutWidth, bottom:this.top+height };
  }
  getContext() { return new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) }); }
  setPointerCapture(id) { this.captures.add(id); }
  hasPointerCapture(id) { return this.captures.has(id); }
  releasePointerCapture(id) { this.captures.delete(id); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  querySelectorAll() { return []; }
  setAttribute() {}
  focus() {}
}
class FixedDate extends Date {
  constructor(...args){super(...(args.length?args:["2026-12-07T23:00:00Z"]));}
}
function harness() {
  const elements = new Map(), window = new Element(), documentElement = new Element();
  const document = {
    documentElement,
    getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); },
    querySelectorAll: () => [], createElement: () => new Element(), createDocumentFragment: () => new Element(),
  };
  let frames = [], now = 1000;
  const context = vm.createContext({ document, window, archive, Intl, URL, URLSearchParams, Date:FixedDate,
    devicePixelRatio: 2, performance: { now: () => now },
    requestAnimationFrame: fn => { frames.push(fn); return frames.length; },
    getComputedStyle: () => ({ getPropertyValue: () => "#333" }),
    location: { href: "https://morningultimate.com/test/almanac/" }, history: { replaceState() {} },
  });
  const run = expression => vm.runInContext(expression, context);
  run(source);
  run(`ui.metric.value="cold"; ui.sort.value="low";
    games=archive.map(readGame);
    chron=games;shown=games;sorted=games;selected=games[2000];ready=true;draw();`);
  const chart = elements.get("chart");
  return { run, chart, window, elements,
    flush() { const callbacks = frames; frames = []; callbacks.forEach(fn => fn()); },
    advance(ms) { now += ms; },
    domain: () => Array.from(run("visibleDomain()")),
    wheel(properties = {}) { return window.dispatch("wheel", { clientX: 520, clientY: 300, deltaX: 0, deltaY: 0, deltaMode: 0, ...properties }); },
    pointer(x = 520, y = 300) { window.dispatch("pointermove", { clientX: x, clientY: y }); },
  };
}
function near(actual, expected) { assert(Math.abs(actual - expected) < 0.01, `${actual} ≠ ${expected}`); }

test("zoom buttons and keyboard obey the full range and fourteen-day limit", () => {
  const h = harness(), initial = h.domain();
  h.elements.get("zoomIn").dispatch("click");h.flush();
  near(h.domain()[1] - h.domain()[0], (initial[1] - initial[0]) / 1.8);
  for (let i = 0; i < 30; i++) h.chart.dispatch("keydown", { key: "+" });
  h.flush();near(h.domain()[1] - h.domain()[0], 14 * DAY);
  assert(h.elements.get("zoomIn").disabled);
  h.chart.dispatch("keydown", { key: "0" });
  assert.deepEqual(h.domain(), initial);
});
test("Safari document gestures use the pointer and preserve the date under it", () => {
  const h = harness();h.pointer();
  const original = h.domain(), at = (520 - 20 - 54) / (1000 - 13 - 54);
  const anchor = original[0] + (original[1] - original[0]) * at;
  assert(h.window.dispatch("gesturestart", { clientX: 0, clientY: 0, scale: 1 }).defaultPrevented);
  for (const scale of [1.2, 2, 4]) {
    assert(h.window.dispatch("gesturechange", { clientX: 0, clientY: 0, scale }).defaultPrevented);
    h.flush();const [a, b] = h.domain();
    near(b - a, (original[1] - original[0]) / scale);
    near(a + (b - a) * at, anchor);
  }
  const end = h.domain();h.wheel({ ctrlKey: true, deltaY: -20 });
  assert.deepEqual(h.domain(), end, "Duplicate wheel events must not apply a second zoom");
  assert(h.window.dispatch("gestureend").defaultPrevented);
  h.wheel({ ctrlKey: true, deltaY: -20 });assert.deepEqual(h.domain(), end);
  h.advance(150);h.wheel({ ctrlKey: true, deltaY: -20 });
  assert(h.domain()[1] - h.domain()[0] < end[1] - end[0]);
});
test("pinches outside the plot leave page gestures alone, including after scroll", () => {
  const h = harness(), original = h.domain();h.pointer(5, 5);
  assert(!h.window.dispatch("gesturestart", { scale: 1 }).defaultPrevented);
  assert(!h.wheel({ clientX: 5, clientY: 5, ctrlKey: true, deltaY: -20 }).defaultPrevented);
  h.pointer();h.chart.top = 700;
  assert(!h.window.dispatch("gesturestart", { scale: 1 }).defaultPrevented);
  assert.deepEqual(h.domain(), original);
});
test("wheel zoom keeps its anchor; horizontal scrub is reversible and keeps selection", () => {
  const h = harness(), original = h.domain(), at = (520 - 20 - 54) / 933;
  const anchor = original[0] + (original[1] - original[0]) * at;
  assert(h.wheel({ ctrlKey: true, deltaY: -80 }).defaultPrevented);h.flush();
  const [a, b] = h.domain(), selected = h.run("selected.iso");
  near(a + (b - a) * at, anchor);
  const point = h.run("points[Math.floor(points.length/2)]");
  assert(h.wheel({ deltaX: 30 }).defaultPrevented);h.flush();
  near(h.domain()[0] - a, (b - a) * 30 / 933);
  near(h.domain()[1] - h.domain()[0], b - a);
  near(h.run(`points.find(p=>p.g.iso===${JSON.stringify(point.g.iso)}).y`), point.y);
  h.wheel({ deltaX: -30 });h.flush();near(h.domain()[0], a);
  assert.equal(h.run("selected.iso"), selected);
  assert(!h.wheel({ deltaY: 50 }).defaultPrevented, "Vertical page scrolling must remain available");
});
test("mouse drag keeps its original pixel-to-date mapping and suppresses the trailing click", () => {
  const h = harness();h.run("zoomBy(.1)");h.flush();
  const original = h.domain(), selected = h.run("selected.iso");
  h.chart.dispatch("pointerdown", { pointerType: "mouse", button: 0, pointerId: 1, clientX: 520 });
  for (const x of [530, 540, 550]) { h.chart.dispatch("pointermove", { pointerId: 1, clientX: x });h.flush(); }
  near(h.domain()[0], original[0] - (original[1] - original[0]) * 30 / 933);
  h.chart.dispatch("pointerup");h.chart.dispatch("click", { clientX: 520, clientY: 300 });
  assert.equal(h.run("selected.iso"), selected);
  assert(!h.chart.hasPointerCapture(1));
});
test("touch pinch can transition to one-finger pan without resetting its range", () => {
  const h = harness();
  const touches = distance => [{ clientX: 520 - distance / 2, clientY: 300 }, { clientX: 520 + distance / 2, clientY: 300 }];
  const initial = h.domain();
  h.chart.dispatch("touchstart", { touches: touches(100) });
  h.chart.dispatch("touchmove", { touches: touches(200) });h.flush();
  const pinch = h.domain();near(pinch[1] - pinch[0], (initial[1] - initial[0]) / 2);
  h.chart.dispatch("touchend", { touches: [{ clientX: 620, clientY: 300 }] });
  assert.deepEqual(h.domain(), pinch);
  h.chart.dispatch("touchmove", { touches: [{ clientX: 640, clientY: 300 }] });h.flush();
  near(h.domain()[0], pinch[0] - (pinch[1] - pinch[0]) * 20 / 933);
});
test("clamping prevents pans outside the archive; changing year clears old gestures", () => {
  const h = harness(), full = h.domain();
  h.run("setView(games[0].t,14*86400000)");h.flush();
  h.wheel({ deltaX: -1000 });near(h.domain()[0], full[0]);
  h.pointer();h.window.dispatch("gesturestart", { scale: 1 });
  h.elements.get("year").value = "2020";h.run("filter()");
  assert.equal(h.run("safariGesture"), null);
  assert.equal(h.domain()[0], Date.UTC(2020, 0, 1));
  assert.equal(h.domain()[1], Date.UTC(2021, 0, 1) - 1);
});

test("hover previews the date/value without selecting a game or paging the table", () => {
  const h=harness();h.run('ui.year.value="2026";filter()');
  const selected=h.run("selected.iso"),page=h.run("page"),p=h.run("points[20]");
  h.chart.dispatch("pointermove", { pointerType: "mouse", buttons: 0, clientX: p.x + 20, clientY: p.y + 200 });
  assert.equal(h.elements.get("chartTip").hidden, false);
  assert.equal(h.elements.get("hoverValue").textContent, "Low temperature · " + Math.round(p.g.v[1]) + "°F");
  assert(h.elements.get("hoverDate").textContent.includes(p.g.iso.slice(0, 4)));
  assert.equal(h.run("selected.iso"), selected);assert.equal(h.run("page"), page);
  assert(parseFloat(h.elements.get("chartTip").style.left) >= 8);
  h.chart.dispatch("pointerleave");assert(h.elements.get("chartTip").hidden);
});

test("tooltip uses the current metric and stays inside the plot", () => {
  const h = harness();h.run('ui.metric.value="daylight";ui.year.value="2026";filter()');
  const p = h.run("points.at(-1)");
  const hover = () => h.chart.dispatch("pointermove", { pointerType: "mouse", buttons: 0, clientX: p.x + 20, clientY: p.y + 200 });
  hover();assert.equal(h.elements.get("hoverValue").textContent, "Daylight · 53 min");
  const tip = h.elements.get("chartTip");
  assert(parseFloat(tip.style.left) + tip.offsetWidth <= 992);
  assert(parseFloat(tip.style.top) + tip.offsetHeight <= 357);
  h.chart.dispatch("keydown", { key: "Escape" });assert(tip.hidden);
  h.run('ui.metric.value="cold";draw()');
  const last = h.run("points.at(-1)");
  h.chart.dispatch("pointermove", { pointerType: "mouse", buttons: 0, clientX: last.x + 20, clientY: last.y + 200 });
  assert.equal(h.elements.get("hoverValue").textContent, "Low temperature · 47°F");
  h.run("zoomBy(.5)");assert(tip.hidden);
});

test("hover stays hidden for touch and during drag or native pinch", () => {
  const h=harness();h.run('ui.year.value="2026";filter()');
  const p=h.run("points[20]");
  const event = { pointerType: "mouse", buttons: 0, clientX: p.x + 20, clientY: p.y + 200 };
  h.chart.dispatch("pointermove", event);assert(!h.elements.get("chartTip").hidden);
  h.chart.dispatch("pointermove", { ...event, pointerType: "touch" });assert(h.elements.get("chartTip").hidden);
  h.chart.dispatch("pointermove", event);
  h.chart.dispatch("pointerdown", { pointerType: "mouse", button: 0, pointerId: 1, ...event });
  assert(h.elements.get("chartTip").hidden);
  h.pointer(event.clientX,event.clientY);h.window.dispatch("gesturestart", { scale: 1 });
  h.chart.dispatch("pointermove", event);assert(h.elements.get("chartTip").hidden);
});

test("first-pull view plots the 7 a.m. reading and only shades sunrise at closer ranges", () => {
  const h = harness();
  h.run('ui.metric.value="firstPull"; ui.year.value="2026"; filter("2026-12-04")');
  const legend = h.elements.get("chartKey");
  const key = h.elements.get("sunriseKey");
  assert.equal(legend.hidden, false);
  assert.equal(key.checked, true);
  const point = h.run("points.at(-1)");
  h.chart.dispatch("pointermove", {
    pointerType: "mouse", buttons: 0, clientX: point.x + 20, clientY: point.y + 200,
  });
  assert.match(h.elements.get("hoverValue").textContent, /^7 a\.m\. 47°F · 8 a\.m\. 48°F · 53 min of daylight · Sunrise /);
  assert.match(h.elements.get("pickedContext").textContent, /53 min of daylight/);
  h.run('ui.metric.value="daylight"; filter("2026-11-27")');
  assert.equal(h.elements.get("pickedValue").textContent, "59 min");
  assert.match(h.elements.get("pickedContext").textContent, /59 min of daylight/);
  h.run('ui.metric.value="firstPull"; ui.year.value=""; filter()');
  assert.equal(legend.hidden, false, "Temperature dots still need their key at full range");
  assert.equal(key.checked, false);
  h.run("zoomBy(.15)");h.flush();
  assert.equal(key.checked, true);
  h.run('ui.metric.value="wind"; filter()');
  assert.equal(legend.hidden, false);
  assert.equal(h.elements.get("layerKeys").hidden, true);
  assert.equal(h.elements.get("metricKey").textContent, "Left axis · Sustained wind (mph)");
  h.run('ui.metric.value="sun"; filter()');
  assert.equal(h.elements.get("metricKey").textContent, "Left axis · Solar irradiance (W/m²)");
});

test("sunrise band uses Pacific clock time even when two games have full daylight", () => {
  const h = harness();
  const plotted = h.run(`(() => {
    const ticks = [], points = [];
    ctx.fillText = (label, x, y) => ticks.push([label, y]);
    ctx.moveTo = (x, y) => points.push([x, y]);
    ctx.lineTo = (x, y) => points.push([x, y]);
    chron = ["06:00:00", "06:45:00", "07:30:00"].map((sunrise, i) => ({
      t: i * DAY, v: {5: i === 2 ? 30 : 60, 10: sunrise}
    }));
    drawSunriseBand(0, 2 * DAY, t => t / DAY, 0, 2, 10, 130, () => "#333");
    return JSON.stringify({ ticks, points });
  })()`);
  assert.deepEqual(JSON.parse(plotted), {
    ticks: [["5:30", 10], ["6:00", 34], ["6:30", 58], ["7:00", 82], ["7:30", 106], ["8:00", 130]],
    points: [[0, 34], [1, 70], [2, 106], [2, 130], [0, 130]],
  });
});

test("opening the explorer defaults to Past year and preserves explicit dates and archive record links", async () => {
  for (const [query, metric, year] of [
    ["", "firstPull", "past-year"],
    ["?metric=firstPull", "firstPull", "past-year"],
    ["?year=past-year", "firstPull", "past-year"],
    ["?date=2013-12-09", "firstPull", "2013"],
    ["?metric=firstPull&year=all", "firstPull", ""],
    ["?metric=cold", "cold", ""],
    ["?metric=sun&year=2024", "sun", "2024"],
  ]) {
    const h = harness();
    h.run(`location.search = ${JSON.stringify(query)};
      appendOption(ui.year,PAST_YEAR,"Past year");appendOption(ui.year,"","All years");
      ui.year.options = ui.year.children;
      globalThis.fetch = async () => ({ ok: true, json: async () => archive });
      globalThis.ResizeObserver = class { observe() {} };
      globalThis.matchMedia = () => ({ addEventListener() {} });`);
    await h.run("start()");
    assert.equal(h.elements.get("metric").value, metric, query);
    assert.equal(h.elements.get("year").value, year, query);
    if(year==="past-year"){
      assert.deepEqual(h.domain(),[Date.UTC(2025,11,8),Date.UTC(2026,11,8)-1]);
      const dates=archive.filter(row=>row[0]>="2025-12-08"&&row[0]<="2026-12-07").map(row=>row[0]);
      assert.deepEqual(Array.from(h.run("shown.map(g=>g.iso)")),dates);
      assert.equal(h.run("selected.iso"),dates.at(-1));
    }
    if (metric === "firstPull" && year) {
      assert.equal(h.elements.get("sunriseKey").checked, true);
    }
  }
});

test("horizontal hover moves the guide to the nearest visible date at any plot height; leave restores the pin", () => {
  const h=harness(), pinned=h.run("selected.iso"), pinnedX=h.elements.get("guide").style.left;
  const [a,b]=h.run("points.slice(499,501)");
  const move=(x,y)=>h.chart.dispatch("pointermove",{pointerType:"mouse",buttons:0,clientX:h.chart.left+x,clientY:h.chart.top+y});
  const guide=h.elements.get("guide");
  const x=a.x+.2*(b.x-a.x);
  for(const y of [16,170,335]){
    move(x,y);
    assert.equal(guide.style.left,a.x+"px");
    assert.equal(h.run("hovered.iso"),a.g.iso);
  }
  move(b.x,22);
  assert.equal(guide.style.left,b.x+"px");
  assert.equal(h.run("selected.iso"),pinned);
  h.chart.dispatch("pointerleave");
  assert.equal(guide.style.left,pinnedX);
  assert.equal(h.elements.get("hoverMark").hidden,true);
  move(b.x,22);
  h.chart.dispatch("click",{clientX:h.chart.left+b.x,clientY:h.chart.top+22});
  assert.equal(h.run("selected.iso"),b.g.iso);
  assert.equal(guide.style.left,b.x+"px");
  assert.equal(h.elements.get("chartTip").hidden,false);
});

test("a direct click on an outlying dot wins over a different date closer to the pointer's x",()=>{
  const h=harness();
  const target=h.run("points.reduce((low,p)=>p.y>low.y?p:low)");
  const neighbor=h.run("points[points.findIndex(p=>p.g.iso==="+JSON.stringify(target.g.iso)+")+1]");
  const event={clientX:h.chart.left+neighbor.x,clientY:h.chart.top+target.y};
  h.chart.dispatch("pointermove",{pointerType:"mouse",buttons:0,...event});
  assert.equal(h.run("hovered.iso"),neighbor.g.iso);
  h.chart.dispatch("click",event);
  assert.equal(h.run("selected.iso"),target.g.iso);
});

test("all three optional layers preserve every temperature dot, the pinned game, and zoom",()=>{
  const h=harness();
  h.run('ui.metric.value="firstPull";filter("2020-02-03")');
  const base=h.run("JSON.stringify(points.map(p=>[p.x,p.y]))"), domain=h.domain();
  const toggle=(key,on)=>{const input=h.elements.get(key+"Key");input.checked=on;input.dispatch("change");};
  for(const key of ["sunrise","wind","rain"]){
    toggle(key,true);
    assert.equal(h.run("JSON.stringify(points.map(p=>[p.x,p.y]))"),base);
    assert.deepEqual(h.domain(),domain);
    assert.equal(h.run("selected.iso"),"2020-02-03");
  }
  assert.equal(h.run("chartGeometry.bottom-chartGeometry.y1"),240);
  const p=h.run("points[2500]");
  h.chart.dispatch("pointermove",{pointerType:"mouse",buttons:0,clientX:h.chart.left+p.x,clientY:h.chart.top+h.run("chartGeometry.bottom-12")});
  assert.equal(h.run("hovered.iso"),p.g.iso);
  assert.equal(h.elements.get("chartTip").hidden,true);
  assert.match(h.elements.get("pickedContext").textContent,/Wind .*mph · Rain .*in/);
  h.run("zoomBy(.08)");h.flush();
  assert.equal(h.run("chartGeometry.bottom-chartGeometry.y1"),160,"At close range sunrise gets its original right axis");
  const zoomed=h.domain();
  toggle("sunrise",false);toggle("wind",false);toggle("rain",false);
  assert.deepEqual(h.domain(),zoomed);
  assert.equal(h.run("chartGeometry.bottom-chartGeometry.y1"),0);
  assert.doesNotMatch(h.elements.get("pickedContext").textContent,/Wind|Rain/);
});

test("popover cutoff follows viewport duration and preserves guide and click selection at wide zoom",()=>{
  const h=harness(), start=Date.UTC(2010,0,1);
  const move=()=>h.chart.dispatch("pointermove",{pointerType:"mouse",buttons:0,clientX:450,clientY:250});
  for(const [span,hidden] of [[365*DAY,false],[365*DAY+1,true],[366*DAY,true],[364*DAY,false]]){
    h.run(`setView(${start},${span})`);h.flush();move();
    assert.equal(h.elements.get("chartTip").hidden,hidden);
    assert(h.run("hovered"));
    assert.equal(h.elements.get("guide").hidden,false);
    h.chart.dispatch("click",{clientX:450,clientY:250});
    assert.equal(h.elements.get("chartTip").hidden,!hidden);
  }
});

test("Past year uses 365 Pacific dates across leap day and a UTC date rollover",()=>{
  const h=harness();
  const period=Array.from(h.run('rollingYear(new Date("2024-03-01T07:15:00Z"))'));
  assert.deepEqual(period,[Date.UTC(2023,2,2),Date.UTC(2024,2,1)-1]);
  assert.equal(period[1]-period[0]+1,365*DAY);
});

test("zooming out from Past year opens older games and reselecting the preset restores its exact bounds",()=>{
  const h=harness();h.run('ui.year.value=PAST_YEAR;filter()');
  const initial=h.domain(),pin=h.run("selected.iso");
  assert.equal(h.elements.get("zoomOut").disabled,false);
  h.elements.get("zoomOut").dispatch("click");h.flush();
  assert.equal(h.elements.get("year").value,"");
  assert(h.domain()[0]<initial[0]);
  assert(h.domain()[1]-h.domain()[0]>365*DAY);
  assert.equal(h.run("chron.length"),archive.length);
  assert.equal(h.run("selected.iso"),pin);
  h.run('ui.year.value=PAST_YEAR;filter()');
  assert.deepEqual(h.domain(),initial);
  h.pointer();h.window.dispatch("gesturestart",{scale:1});
  h.window.dispatch("gesturechange",{scale:.8});h.flush();
  assert.equal(h.elements.get("year").value,"");
  assert(h.run("safariGesture"));
  const [left,right]=h.domain();
  h.window.dispatch("gesturechange",{scale:.7});h.flush();
  assert(h.domain()[1]-h.domain()[0]>right-left);
});

test("rain is converted once for the plot, game details and archive log, preserving traces and missing readings",()=>{
  const h=harness();
  assert.equal(h.run('readGame(["2000-01-03",0,0,0,0,60,null]).v[6]'),null);
  assert.equal(h.run('fmt(readGame(["2000-01-03",0,0,0,0,60,0.1]).v[6],metrics.rain)'),"0.004 in");
  h.run('ui.metric.value="rain";ui.sort.value="high";filter()');
  assert.equal(h.elements.get("pickedValue").textContent,"0.291 in");
  assert.equal(h.elements.get("metricKey").textContent,"Left axis · Precipitation (in)");
  assert.equal(h.elements.get("rows").children[0].children[0].children[1].textContent,"0.291 in");
  assert.equal(h.run('archive.find(v=>v[0]===selected.iso)[6]'),7.4);
});

test("wide click details stay on the pinned game while the guide follows another date",()=>{
  const h=harness();
  h.run('ui.metric.value="firstPull";filter("2026-12-04")');
  const tip=h.elements.get("chartTip"), first=h.run("points.at(-1)"), next=h.run("points[100]");
  const event=p=>({pointerType:"mouse",buttons:0,clientX:h.chart.left+p.x,clientY:h.chart.top+20});
  h.chart.dispatch("click",event(first));
  const date=h.elements.get("hoverDate").textContent, values=h.elements.get("hoverValue").textContent;
  assert.match(date,/December 4, 2026/);
  assert.match(values,/7 a[.]m[.] 47°F · 8 a[.]m[.] 48°F/);
  assert.match(values,/Wind .*mph · Gust .*mph · Rain .* in/);
  assert.equal(tip.hidden,false);
  h.chart.dispatch("pointermove",event(next));
  assert.equal(h.elements.get("guide").style.left,next.x+"px");
  assert.equal(h.elements.get("hoverDate").textContent,date);
  assert.equal(h.elements.get("hoverValue").textContent,values);
  h.chart.dispatch("pointerleave");
  assert.equal(tip.hidden,false);
  assert.equal(h.elements.get("guide").style.left,first.x+"px");
  h.chart.dispatch("click",event(next));
  assert.notEqual(h.elements.get("hoverDate").textContent,date);
  h.chart.dispatch("keydown",{key:"Escape"});assert.equal(tip.hidden,true);
  h.chart.dispatch("keydown",{key:"Enter"});assert.equal(tip.hidden,false);
  h.window.dispatch("pointerdown",{target:h.elements.get("year")});assert.equal(tip.hidden,true);
  h.chart.dispatch("click",event(next));
  h.run("zoomBy(.02)");h.flush();assert.equal(tip.hidden,true);
});

test("whole-degree labels preserve distinct readings and record rankings",()=>{
  const h=harness();
  assert.equal(h.run('recordFor("cold").v[1]'),34.9);
  assert.equal(h.run('fmt(recordFor("cold").v[1],metrics.cold)'),"35°F");
  assert.equal(h.run('fmt(recordFor("heat").v[2],metrics.heat)'),"82°F");
  h.run('ui.metric.value="firstPull";ui.sort.value="high";filter()');
  const heights=h.run(`(()=>{
    const i=sorted.findIndex((row,i)=>i>0 && sorted[i-1].v[8]>row.v[8] &&
      Math.round(sorted[i-1].v[8])===Math.round(row.v[8]));
    return [pointForGame.get(sorted[i-1]).y,pointForGame.get(sorted[i]).y];
  })()`);
  assert(heights[0]<heights[1],"Distinct temperatures with matching labels still plot at different heights");
});

test("provisional weather stays visible but cannot set weather records until finalized",()=>{
  const h=harness(),keys=["cold","heat","wind","gust","rain","sun"];
  const before=keys.map(key=>h.run(`recordFor(${JSON.stringify(key)}).iso`));
  h.run(`games.push(readGame(["2026-12-07",-20,120,80,160,0,250,2000,-20,120,"07:30:00",1]));
    ui.metric.value="firstPull";ui.sort.value="recent";filter("2026-12-07")`);
  assert.equal(h.run("selected.iso"),"2026-12-07");
  assert(h.run('chron.some(row=>row.iso==="2026-12-07")'));
  assert.match(h.elements.get("pickedContext").textContent,/Provisional weather · ECMWF IFS/);
  assert.doesNotMatch(h.elements.get("pickedContext").textContent,/Extra game/);
  assert.deepEqual(keys.map(key=>h.run(`recordFor(${JSON.stringify(key)}).iso`)),before);
  assert.equal(h.run('recordFor("daylight").iso'),"2026-12-07");
  h.run("delete selected.v[11];paintDetail()");
  assert.doesNotMatch(h.elements.get("pickedContext").textContent,/Provisional weather/);
  assert.equal(h.run('recordFor("cold").iso'),"2026-12-07");
});

test("extra game labels preserve known evidence without inferring Thanksgiving or confirmed play",()=>{
  const h=harness();h.run('ui.metric.value="firstPull";ui.sort.value="recent"');
  h.run('filter("2022-11-24")');
  assert.match(h.elements.get("pickedContext").textContent,/Thanksgiving extra game · announced at 7 a\.m\./);
  assert.doesNotMatch(h.elements.get("pickedContext").textContent,/confirmed played/);
  for(const date of ["2023-11-23","2024-11-28","2026-11-26"]){
    h.run(`filter(${JSON.stringify(date)})`);
    assert.match(h.elements.get("pickedContext").textContent,/Thanksgiving extra game · confirmed played/);
  }
  for(const [date,day] of [["2026-12-08","Tuesday"],["2026-12-10","Thursday"],["2026-12-12","Saturday"],["2026-12-13","Sunday"]]){
    h.run(`games.push(readGame([${JSON.stringify(date)},45,48,1,3,40,0,20,45,48,"07:20:00"]));filter(${JSON.stringify(date)})`);
    const context=h.elements.get("pickedContext").textContent;
    assert.match(context,/Extra game · announced at 7 a\.m\./);
    assert.doesNotMatch(context,/Thanksgiving|confirmed played/);
    const buttons=h.elements.get("rows").children[0].children.map(row=>row.children[0].children[0]);
    assert(buttons.find(button=>button.dataset.date===date).textContent.startsWith(day+", "));
  }
});

test("game daylight clamps the game hour and keeps rounded parts totaling sixty",()=>{
  const h=harness();
  for(const [sunrise,after,before] of [["05:30:00",60,0],["07:00:00",60,0],["07:20:00",40,20],["08:00:00",0,60],["08:30:00",0,60]]){
    h.run(`globalThis.sample={v:Array(11).fill(null)};sample.v[10]=${JSON.stringify(sunrise)};`);
    assert.equal(h.run("gameLight(sample).after"),after);
    assert.equal(h.run("gameLight(sample).before"),before);
    assert.equal(h.run("lightSummary(sample)"),`${after} min after sunrise · ${before} min before sunrise`);
  }
  h.run('sample.v[10]="07:20:31"');
  assert.equal(h.run("lightSummary(sample)"),"39 min after sunrise · 21 min before sunrise");
  h.run('sample.v[10]=null');assert.equal(h.run("gameLight(sample)"),null);
});

test("daylight view preserves date, year, zoom and weather choice, with a game-time axis",()=>{
  const h=harness();
  h.run('ui.metric.value="firstPull";ui.year.value="2026";filter("2026-12-02");zoomBy(.5,1);');h.flush();
  const before=h.domain();
  h.run('ui.view.value="gameDaylight";filter(selected.iso);');
  assert.equal(h.run('selected.iso'),"2026-12-02");assert.deepEqual(h.domain(),before);
  assert.equal(h.run('ui.metric.disabled'),true);
  assert.equal(h.run('ui.layerKeys.hidden'),true);
  assert.equal(h.run('ui.daylightKeys.hidden'),false);
  assert.match(h.run('ui.pickedValue.textContent'),/min after sunrise · \d+ min before sunrise/);
  h.run('showGameTip(pointForGame.get(selected))');
  assert.match(h.run('ui.hoverValue.textContent'),/Sunrise/);
  assert.doesNotMatch(h.run('ui.hoverValue.textContent'),/°F/);
  assert(h.run('points.every(p=>p.y>=chartGeometry.y0&&p.y<=chartGeometry.y1)'));
  h.run('ui.view.value="weather";filter(selected.iso);');
  assert.equal(h.run('ui.metric.value'),"firstPull");assert.equal(h.run('ui.metric.disabled'),false);
  assert.deepEqual(h.domain(),before);assert.equal(h.run('selected.iso'),"2026-12-02");
});

test("daylight bands leave missing data and long archive gaps blank and step on the DST date",()=>{
  const h=harness();
  h.run(`globalThis.samples=[['2026-03-06','06:30:00'],['2026-03-09','07:25:00'],['2026-03-11',null],['2026-03-13','07:20:00'],['2026-04-01','06:55:00']].map(([date,sunrise])=>{const v=Array(11).fill(null);v[0]=date;v[10]=sunrise;return readGame(v)});
  globalThis.segments=daylightSegments(samples,Date.UTC(2026,2,1),Date.UTC(2026,4,1));`);
  assert.equal(h.run('segments.length'),3);
  assert.equal(h.run('segments[0][1].t'),Date.UTC(2026,2,8));
  assert.equal(h.run('segments[0][2].t'),Date.UTC(2026,2,8));
  assert.equal(h.run('segments[0][1].minutes'),390);
  assert.equal(h.run('segments[0][2].minutes'),445);
  assert.equal(h.run('clockChangeDate(Date.UTC(2026,9,30),Date.UTC(2026,10,2))'),Date.UTC(2026,10,1));
});

test("game daylight URL can be shared and sort ranks the daylight totals",()=>{
  const h=harness();
  h.run('history.replaceState=(_a,_b,url)=>globalThis.savedURL=String(url);ui.view.value="gameDaylight";ui.metric.value="firstPull";ui.year.value="2026";ui.sort.value="low";filter("2026-12-02");');
  const url=new URL(h.run('savedURL'));
  assert.equal(url.searchParams.get('view'),'gameDaylight');
  assert.equal(url.searchParams.get('date'),'2026-12-02');
  assert(h.run('sorted.every((g,i)=>!i||g.v[5]>=sorted[i-1].v[5])'));
  h.run('ui.day.value="4";ui.year.value="2000";filter();');
  assert.equal(h.run('chron.length'),0);assert.equal(h.run('ui.detail.hidden'),true);
});
