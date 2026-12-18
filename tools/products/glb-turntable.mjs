// Круговой обзор вещи из GLB: рендер N кадров поворота в headless Chromium (three.js из node_modules).
// node tools/products/glb-turntable.mjs <file.glb> <outDir> [frames=36] [size=900] [elev=18]
// Кадры PNG с прозрачным фоном; цвет и сжатие делает tools/products/spin-build.mjs.
import { createServer } from "node:http";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pw = (() => { try { return require("playwright"); } catch { return require(process.env.PLAYWRIGHT_PATH || "/opt/node22/lib/node_modules/playwright"); } })();
const [glb, outDir, N = "36", SIZE = "900", ELEV = "18"] = process.argv.slice(2);
if (!glb || !outDir) { console.error("usage: glb-turntable.mjs <file.glb> <outDir> [frames] [size] [elev]"); process.exit(1); }
const root = path.resolve(new URL("../..", import.meta.url).pathname);
const page = `<!doctype html><html><body style="margin:0;background:transparent">
<script type="importmap">{"imports":{"three":"/nm/three/build/three.module.js","three/addons/":"/nm/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from "three"; import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"; import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
const S=${Number(SIZE)}; const r=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true}); r.setSize(S,S); r.setClearColor(0,0);
r.outputColorSpace=THREE.SRGBColorSpace; r.toneMapping=THREE.NeutralToneMapping; document.body.appendChild(r.domElement);
const sc=new THREE.Scene(); const pm=new THREE.PMREMGenerator(r); sc.environment=pm.fromScene(new RoomEnvironment(),0.04).texture;
sc.add(new THREE.HemisphereLight(0xffffff,0xdddddd,0.6)); const d=new THREE.DirectionalLight(0xffffff,0.8); d.position.set(2,4,3); sc.add(d);
const g=await new GLTFLoader().loadAsync("/model.glb"); const m=g.scene; const box=new THREE.Box3().setFromObject(m); const c=box.getCenter(new THREE.Vector3()); const sz=box.getSize(new THREE.Vector3());
m.position.sub(c);
// METAL=1: вещь из металлизированной ткани/стали (шопер, термокружка) — генератор отдаёт её матовой белой
if (${process.env.METAL ? 1 : 0}) m.traverse((o)=>{ if(o.isMesh){ const mt=o.material; mt.metalness=0.9; mt.roughness=0.32; mt.color?.setRGB(0.85,0.86,0.88); mt.needsUpdate=true; } }); const piv=new THREE.Group(); piv.add(m); sc.add(piv);
const rad=Math.max(sz.x,sz.y,sz.z)*0.5*Math.sqrt(3)*0.9; const cam=new THREE.PerspectiveCamera(30,1,0.01,100); const e=${Number(ELEV)}*Math.PI/180; const dist=rad/Math.sin(15*Math.PI/180);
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
  writeFileSync(path.join(outDir, String(i).padStart(2, "0") + ".png"), Buffer.from(url.split(",")[1], "base64"));
}
await b.close(); srv.close(); console.log("ok", outDir, N);
