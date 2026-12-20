/**
 * Вещи в руках для обзора 360° на модели: 72 кадра поворота из GLB в прямой проекции (как камера роликов).
 *   node tools/looks/acc-render.mjs <вещь.glb> <папка> [кадров=72] [размер=900] [наклон=0]
 *   METAL=1 — металл (шопер, термокружка: генератор отдаёт их матовыми), SQZ=0.6 — сжать по толщине (шопер).
 * Так сняты assets/looks/acc360/{shopper,mug}; дальше node tools/looks/spin-acc.mjs.
 */
import { createServer } from "node:http";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import sharp from "sharp";

const require = createRequire(import.meta.url);
const pw = (() => { try { return require("playwright"); } catch { return require(process.env.PLAYWRIGHT_PATH || "/opt/node22/lib/node_modules/playwright"); } })();
const [glb, outDir, N = "72", SIZE = "900", ELEV = "0"] = process.argv.slice(2);
if (!glb || !outDir) { console.error("usage: acc-render.mjs <file.glb> <outDir> [frames] [size] [elev]"); process.exit(1); }
const root = path.resolve(".");
const page = `<!doctype html><html><body style="margin:0;background:transparent">
<script type="importmap">{"imports":{"three":"/nm/three/build/three.module.js","three/addons/":"/nm/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from "three"; import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"; import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
const S=${Number(SIZE)}; const r=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true}); r.setSize(S,S); r.setClearColor(0,0);
r.outputColorSpace=THREE.SRGBColorSpace; r.toneMapping=THREE.NeutralToneMapping; document.body.appendChild(r.domElement);
const sc=new THREE.Scene(); const pm=new THREE.PMREMGenerator(r); sc.environment=pm.fromScene(new RoomEnvironment(),0.04).texture;
sc.add(new THREE.HemisphereLight(0xffffff,0xdddddd,0.6)); const d=new THREE.DirectionalLight(0xffffff,0.8); d.position.set(2,4,3); sc.add(d);
const g=await new GLTFLoader().loadAsync("/model.glb"); const m=g.scene; const box=new THREE.Box3().setFromObject(m); const c=box.getCenter(new THREE.Vector3()); const sz=box.getSize(new THREE.Vector3());
m.scale.z*=${Number(process.env.SQZ||1)}; m.position.set(-c.x,-c.y,-c.z*${Number(process.env.SQZ||1)});
// METAL=1: вещь из металлизированной ткани/стали (шопер, термокружка) — генератор отдаёт её матовой белой
if (${process.env.METAL ? 1 : 0}) m.traverse((o)=>{ if(o.isMesh){ const mt=o.material; mt.metalness=0.9; mt.roughness=0.32; mt.color?.setRGB(0.85,0.86,0.88); mt.needsUpdate=true; } }); const piv=new THREE.Group(); piv.add(m); sc.add(piv);
const rad=Math.max(sz.x,sz.y,sz.z)*0.5*Math.sqrt(3)*0.9; const hh=Math.hypot(sz.x,sz.y,sz.z)*0.52; const cam=new THREE.OrthographicCamera(-hh,hh,hh,-hh,0.01,100); window.hh=hh; window.sz=[sz.x,sz.y,sz.z]; const e=${Number(ELEV)}*Math.PI/180; const dist=rad/Math.sin(15*Math.PI/180);
cam.position.set(0,Math.sin(e)*dist,Math.cos(e)*dist); cam.lookAt(0,0,0);
window.shot=(a)=>{piv.rotation.y=a; r.render(sc,cam); return r.domElement.toDataURL("image/png");}; window.ready=true;
</script></body></html>`;
const srv = createServer((q, s) => {
  try {
    if (q.url === "/") { s.setHeader("content-type", "text/html"); return s.end(page); }
    if (q.url === "/model.glb") { s.setHeader("content-type", "model/gltf-binary"); return s.end(readFileSync(glb)); }
    if (q.url.startsWith("/nm/")) { const f = path.join(root, "node_modules", q.url.slice(4)); if (existsSync(f)) { s.setHeader("content-type", "text/javascript"); return s.end(readFileSync(f)); } }
  } catch {}
  s.statusCode = 404; s.end();
}).listen(0);
const port = srv.address().port;
const b = await pw.chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: Number(SIZE), height: Number(SIZE) } });
p.on("pageerror", (e) => console.error(e.message));
await p.goto(`http://localhost:${port}/`); await p.waitForFunction("window.ready", null, { timeout: 120000 });
mkdirSync(outDir, { recursive: true });
for (let i = 0; i < Number(N); i++) {
  const url = await p.evaluate((a) => window.shot(a), (i / Number(N)) * Math.PI * 2);
  await sharp(Buffer.from(url.split(",")[1], "base64")).webp({ quality: 92, alphaQuality: 100, effort: 5 }).toFile(path.join(outDir, String(i).padStart(2, "0") + ".webp"));
}
console.log(JSON.stringify(await p.evaluate("({hh,sz})"))); await b.close(); srv.close(); console.log("ok", outDir, N);
