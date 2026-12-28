// Контур модели для подложки под фото (src/configurator/renderers/silhouette.ts). Запускать после замены кадров public/looks:
//   node tools/looks/silhouette.cjs
const sharp=require('sharp');const fs=require('fs');
const path=require('path');const root=path.resolve(__dirname,'../..');const D=path.join(root,'public/looks');
(async()=>{const g={};for(const f of fs.readdirSync(D).filter(f=>/^[fm]_(front|back).*\.webp$/.test(f))){
 const k=f[0]+'_'+f.split('_')[1]+(/nocoat/.test(f)?'':'_coat')+(/_tee-/.test(f)?'_tee':'');
 const {data}=await sharp(D+'/'+f).flatten({background:'#fff'}).resize(300,400,{fit:'fill'}).greyscale().raw().toBuffer({resolveWithObject:true});
 const L=[],R=[];for(let p=0;p<50;p++){let l=0,r=0;for(let y=p*8;y<p*8+8;y++){for(let x=30;x<150;x++)if(data[y*300+x]<236){l=Math.max(l,(150-x)/3);break}for(let x=269;x>=150;x--)if(data[y*300+x]<236){r=Math.max(r,(x+1-150)/3);break}}L.push(l);R.push(r)}
 (g[k]??=[]).push([L,R])}
 const q=(a,p)=>a.sort((x,y)=>x-y)[Math.floor((a.length-1)*p)];
 const out={};for(const [k,v] of Object.entries(g)){const side=s=>Array.from({length:50},(_,i)=>q(v.map(e=>e[s][i]),0.75));out[k]=[side(0),side(1)].map(a=>a.map(x=>Math.round(x*2)/2));
  let spread=0;for(let i=10;i<48;i++){const a=v.map(e=>e[0][i]);spread=Math.max(spread,q([...a],0.95)-q([...a],0.25))}console.error(k,v.length,'spread',spread.toFixed(1))}
 fs.writeFileSync(path.join(root,'src/configurator/renderers/silhouette.ts'),'/**\n * Контур модели на кадрах public/looks спереди и сзади: для каждой группы [слева, справа] — расстояние от середины кадра\n * в % его ширины через каждые 2% высоты (75-й перцентиль по всем цветам группы).\n */\nexport const SILHOUETTE: Record<string, number[][]> = {\n'+Object.entries(out).map(([k,v])=>`  ${k}: ${JSON.stringify(v)},`).join('\n')+'\n};\n')})();
