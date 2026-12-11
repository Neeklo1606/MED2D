#!/usr/bin/env bash
# Фото товаров: база (assets/products/base/<slug>_<view>.jpg, розовая или в своём цвете)
# -> public/products/<slug>/<view>-<color>.webp (+ -sm) во всех цветах -> public/products/manifest.json
set -euo pipefail
cd "$(dirname "$0")/../.."
SCRUB=navy,blue,emerald,lightblue,pink,white
R=tools/products/recolor.mjs
O=public/products
node $R assets/products/base/anorak_front.jpg  $O/anorak  front $SCRUB
node $R assets/products/base/anorak_back.jpg   $O/anorak  back  $SCRUB
node $R assets/products/base/joggers_front.jpg $O/joggers front $SCRUB
node $R assets/products/base/joggers_back.jpg  $O/joggers back  $SCRUB
node $R assets/products/base/cap_main.jpg      $O/cap     main  $SCRUB
node $R assets/products/base/dokerka_main.jpg  $O/dokerka main  $SCRUB
node $R assets/products/base/sabo_main.jpg     $O/sabo    main  white,grey,black,navy,pink
node $R assets/products/base/tshirt_front.jpg  $O/tshirt  front white,grey,blue,black
node $R assets/products/base/lanyard_main.jpg  $O/lanyard main  black,grey,blue
node $R assets/products/base/halat_front.jpg   $O/halat   front white --keep
node $R assets/products/base/halat_back.jpg    $O/halat   back  white --keep
node $R assets/products/base/shopper_main.jpg  $O/shopper main  silver --keep
node $R assets/products/base/mug_main.jpg      $O/mug     main  silver --keep
node -e '
const fs=require("fs"),p="public/products",m={};
for (const slug of fs.readdirSync(p)) {
  const d=p+"/"+slug; if(!fs.statSync(d).isDirectory()) continue;
  const views={};
  for (const f of fs.readdirSync(d)) { const r=/^(\w+)-(\w+)\.webp$/.exec(f); if(!r) continue; (views[r[1]] ??= []).push(r[2]); }
  m[slug]=Object.fromEntries(Object.entries(views).map(([v,c])=>[v,c.sort()]));
}
fs.writeFileSync(p+"/manifest.json", JSON.stringify(m,null,1)+"\n"); console.log(Object.keys(m).length,"товаров -> public/products/manifest.json");'
