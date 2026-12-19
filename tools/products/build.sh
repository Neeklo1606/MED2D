#!/usr/bin/env bash
# Фото товаров: база (assets/products/base/<slug>_<view>.jpg, розовая или в своём цвете)
# -> public/products/<slug>/<view>-<color>.webp (+ -sm) во всех цветах -> public/products/manifest.json
set -euo pipefail
cd "$(dirname "$0")/../.."
SCRUB=navy,blue,emerald,lightblue,pink,white
R=tools/products/recolor.mjs
O=public/products
# Ракурсы: основной (front/main), сзади, сбоку, сверху, подошва, в открытом виде, целиком, крышка, деталь крупно.
# Порядок показа в галерее задаёт VIEW_ORDER в src/shop/ProductImage.tsx. Новые ракурсы 18.12.2026 — Nano Banana 2
# (Magnific), промпты и выбор вариантов: prompts/magnific_2026-12-18.md.
# папки spin (обзоры 360, их пишет spin-recolor) не удаляются
find $O -mindepth 2 -maxdepth 2 -name '*.webp' -delete  # чистая пересборка: убирает ракурсы и цвета, которых больше нет в каталоге
node $R assets/products/base/anorak_front.jpg $O/anorak front $SCRUB
node $R assets/products/base/anorak_back.jpg $O/anorak back $SCRUB
node $R assets/products/base/anorak_side.jpg $O/anorak side $SCRUB
node $R assets/products/base/anorak_detail.jpg $O/anorak detail $SCRUB
node $R assets/products/base/joggers_front.jpg $O/joggers front $SCRUB
node $R assets/products/base/joggers_back.jpg $O/joggers back $SCRUB
node $R assets/products/base/joggers_side.jpg $O/joggers side $SCRUB
node $R assets/products/base/joggers_detail.jpg $O/joggers detail $SCRUB
node $R assets/products/base/cap_main.jpg $O/cap main $SCRUB
node $R assets/products/base/cap_back.jpg $O/cap back $SCRUB
node $R assets/products/base/cap_side.jpg $O/cap side $SCRUB
node $R assets/products/base/dokerka_main.jpg $O/dokerka main $SCRUB
node $R assets/products/base/dokerka_side.jpg $O/dokerka side $SCRUB
node $R assets/products/base/dokerka_back.jpg $O/dokerka back $SCRUB
node $R assets/products/base/sabo_main.jpg $O/sabo main white,grey,black,navy,pink
node $R assets/products/base/sabo_side.jpg $O/sabo side white,grey,black,navy,pink
node $R assets/products/base/sabo_top.jpg $O/sabo top white,grey,black,navy,pink
node $R assets/products/base/sabo_sole.jpg $O/sabo sole white,grey,black,navy,pink
node $R assets/products/base/tshirt_front.jpg $O/tshirt front white,grey,blue
node $R assets/products/base/tshirt_back.jpg $O/tshirt back white,grey,blue
node $R assets/products/base/tshirt_detail.jpg $O/tshirt detail white,grey,blue
node $R assets/products/base/lanyard_main.jpg $O/lanyard main black,grey,blue
node $R assets/products/base/lanyard_flat.jpg $O/lanyard flat black,grey,blue
node $R assets/products/base/lanyard_detail.jpg $O/lanyard detail black,grey,blue
node $R assets/products/base/halat_front.jpg $O/halat front white --keep --grey-bg
node $R assets/products/base/halat_back.jpg $O/halat back white --keep --grey-bg
node $R assets/products/base/halat_side.jpg $O/halat side white --keep --grey-bg
node $R assets/products/base/halat_detail.jpg $O/halat detail white --keep
node $R assets/products/base/shopper_main.jpg $O/shopper main silver --keep
node $R assets/products/base/shopper_open.jpg $O/shopper open silver --keep
node $R assets/products/base/shopper_side.jpg $O/shopper side silver --keep
node $R assets/products/base/mug_main.jpg $O/mug main silver --keep
node $R assets/products/base/mug_lid.jpg $O/mug lid silver --keep
node -e '
const fs=require("fs"),p="public/products",m={};
for (const slug of fs.readdirSync(p)) {
  const d=p+"/"+slug; if(!fs.statSync(d).isDirectory()) continue;
  const views={};
  for (const f of fs.readdirSync(d)) { const r=/^(\w+)-(\w+)\.webp$/.exec(f); if(!r) continue; (views[r[1]] ??= []).push(r[2]); }
  m[slug]=Object.fromEntries(Object.entries(views).map(([v,c])=>[v,c.sort()]));
}
fs.writeFileSync(p+"/manifest.json", JSON.stringify(m,null,1)+"\n"); console.log(Object.keys(m).length,"товаров -> public/products/manifest.json");'
