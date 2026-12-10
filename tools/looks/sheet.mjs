import sharp from "sharp";
const [g, coat, out] = process.argv.slice(2);
const cols=["navy","blue","emerald","green","lightblue","pink"], views=["front","back"];
const W=240,H=320,c=[];
for (let r=0;r<2;r++) for (let i=0;i<6;i++) c.push({input:await sharp(`assets/looks/raw/${g}_${views[r]}_${cols[i]}_${coat}.jpg`).resize(W,H).toBuffer(),left:i*W,top:r*H});
await sharp({create:{width:6*W,height:2*H,channels:3,background:"#fff"}}).composite(c).jpeg({quality:85}).toFile(out);
