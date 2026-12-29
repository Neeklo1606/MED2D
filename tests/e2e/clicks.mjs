#!/usr/bin/env node
// Нажатия по модели: сеткой по всей фигуре спереди, сзади и в 360. Каждая из семи вещей должна отвечать (открывать свою карточку).
//   node tests/e2e/clicks.mjs [baseUrl] [--browser=chromium]  (без флага: WebKit на 390 и 1440, Chromium на 768)
import { createRequire } from "node:module";
const pw = createRequire(import.meta.url)("playwright");
const only = process.argv.find((a) => a.startsWith("--browser="))?.split("=")[1];
const base = (process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "http://localhost:3400").replace(/\/$/, "");
const ALL = ["cap", "anorak", "lanyard", "joggers", "mug", "shopper", "sabo"];
let bad = 0;
(async()=>{for(const [eng,w,h] of [['webkit',390,844],['webkit',1440,900],['chromium',768,1024]]){const b=await pw[only??eng].launch();const c=await b.newContext({viewport:{width:w,height:h},hasTouch:w<1000});await c.addInitScript(()=>{localStorage.setItem("medform-consent",JSON.stringify({analytics:false,at:"2026-12-18T00:00:00Z"}));window.__f=[];const o=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(...a){if(this.dataset.card)window.__f.push(this.dataset.card);return o.apply(this,a)}});const pg=await c.newPage();
await pg.goto(base+'/catalog?g=f&top=anorak.navy&bottom=joggers.navy&head=cap.navy&feet=sabo.black&neck=lanyard.blue&hand=shopper.silver&cup=mug.silver',{waitUntil:'load'});await pg.waitForTimeout(3000);
for(const v of ['front','back','360']){await pg.locator(`button[data-view="${v}"]:visible`).first().click();await pg.waitForTimeout(v==='360'?5000:1500);
 // сетка нажатий по сцене: какие вещи отвечают
 const box=await pg.evaluate(()=>{const q=[...document.querySelectorAll('[data-look-photo]')].filter(e=>e.offsetParent)[0];let e=q;const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]});
 const hits={};const H=box[3],cx=box[0]+box[2]/2;for(let fy=0.04;fy<0.99;fy+=0.035)for(let fx=-0.19;fx<=0.2;fx+=0.02){await pg.evaluate(()=>{window.__f=[]});const x=cx+fx*H,y=box[1]+fy*H;if(y>h-2||y<70)continue;const top=await pg.evaluate(([x,y])=>{const e=document.elementFromPoint(x,y);return !!e&&!!e.closest('button,a')&&!e.closest('[data-sabo-pin]')},[x,y]);if(top)continue;const sy=await pg.evaluate(()=>scrollY);await pg.mouse.click(x,y);await pg.waitForTimeout(25);const f=await pg.evaluate(()=>window.__f[0]);if(f)hits[f]=(hits[f]||0)+1;await pg.evaluate(y=>scrollTo({top:y,behavior:'instant'}),sy)}
 const miss=ALL.filter((x)=>!hits[x]);bad+=miss.length;console.log(miss.length?'FAIL':'PASS',only??eng,w,v,JSON.stringify(hits),miss.join())}
await b.close()}process.exit(bad?1:0)})()
