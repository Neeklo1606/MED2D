#!/usr/bin/env bash
# Генерация базовых кадров образов (Replicate, google/nano-banana-pro, 2K, 3:4). Около 0,15 $ за кадр.
# Кандидаты -> assets/looks/gen/<key>_v<N>.jpg; лучший копируется вручную в assets/looks/base/<key>.jpg,
# затем tools/looks/recolor-all.sh и pnpm looks:build.
#   tools/looks/gen-bases.sh m_front_nocoat 2     # шаг и число вариантов
# Шаги по порядку: m_front_nocoat, m_back_nocoat (нужна база m_front), *_coat (нужны базы *_nocoat).
set -euo pipefail
cd "$(dirname "$0")/../.."
export NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-/root/.ccr/ca-bundle.crt}" NODE_NO_WARNINGS=1
KEY=$1; N=${2:-2}
B=assets/looks/base; R=assets/looks/raw
SUIT='oversized short-sleeve scrub top with a V-neck, a small chest patch pocket with a pen, a kangaroo pocket at the front, dropped shoulders, cuffed short sleeves and an elastic gathered hem; wide straight cargo scrub trousers with an elastic waist and large flap side cargo pockets on both legs; white perforated clogs'
COLORS='COLORS: the scrub top is light pastel pink, the scrub trousers are light pastel sky blue (two clearly different colors, exactly as in the reference).'
STUDIO='Plain pure white seamless studio background, soft even studio lighting, no props, no text, no logo, sharp focus, photorealistic catalog photo, the whole figure centered from head to shoes with small margins above the head and below the shoes, same framing and scale as the reference.'
COAT='a classic white medical lab coat worn open over the scrubs: knee length, notched lapels, long sleeves, white buttons, two lower patch pockets and a chest pocket, matte cotton; the pink scrub top stays visible at the open front and V-neck, the light blue scrub trousers are visible below the coat'
case $KEY in
  m_front_nocoat) REFS="$B/f_front_nocoat.jpg $R/f_back_pink_nocoat.jpg public/products/anorak.webp public/products/joggers.webp"
    P="Professional e-commerce catalog photo of a medical scrubs uniform worn by a male model. Use the reference photos only for the exact garment design: $SUIT. The model: a man around 30 years old, slim athletic build, short neat dark hair, clean shaven, neutral calm expression, looking at the camera. Pose: standing straight and symmetric, arms relaxed hanging along the body slightly away from the torso, feet slightly apart, front view facing the camera. $COLORS $STUDIO";;
  m_back_nocoat) REFS="$B/m_front_nocoat.jpg $B/f_back_nocoat.jpg"
    P="The same man from the first reference photo in exactly the same scrubs, now photographed from directly behind (back view): we see the back of his head, his back and the back of the scrub top and trousers; same pose with arms relaxed along the body, same body size, same framing and scale. Garment back design like the second reference: plain back with a small yoke, elastic hem, back of the cargo trousers. $COLORS $STUDIO";;
  f_front_coat|f_back_coat|m_front_coat|m_back_coat) REFS="$B/${KEY%_coat}_nocoat.jpg"
    VIEW=$([[ $KEY == *front* ]] && echo "front view" || echo "back view from behind")
    P="Edit the reference photo: the same person in exactly the same pose, framing, scale and lighting, $VIEW, now also wearing $COAT. Keep the face, hair, body, scrubs colors, clogs and background unchanged. $STUDIO";;
  *) echo "неизвестный шаг: $KEY"; exit 1;;
esac
for i in $(seq 1 "$N"); do node tools/looks/gen.mjs "assets/looks/gen/${KEY}_v$i.jpg" "$P" $REFS & done
wait
