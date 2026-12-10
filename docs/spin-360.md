# 360° образа из видео поворота

Примерочная показывает фото модели из слоёв. Для образа, у которого есть видео поворота, появляется кнопка «360°»:
модель крутится перетаскиванием (мышь, палец), стрелками и кнопкой. Без видео образ работает как раньше, на фото.

## Как это устроено

1. Фото образа из примерочной (база + вещи, 896x1200) дополняется фоном до 9:16.
2. Image-to-video: это фото и первый, и последний кадр. Генератор обязан сделать полный оборот и вернуться
   лицом в камеру, поэтому 360° замыкается без рывка.
3. `tools/spin/build.py` обрезает неподвижные секунды в начале и в конце, совмещает первый кадр видео с фото
   (масштаб и сдвиг подбираются по совпадению картинок, обычно 0.99–1.00), берёт 72 кадра через 5° и пишет
   `public/looks/spin/<ключ>/00..71.webp` (672x900, ~1 МБ на образ) и `index.json`. С `--reuse` готовые 36 кадров
   становятся чётными и досчитываются только промежуточные (вырезание фона ~20 с на кадр на CPU). Каждый кадр проходит
   `tools/looks/matte.py`: модель вырезается, фон прозрачный (за моделью на сайте фон страницы и фирменный знак).
4. На сайте кадры качаются после загрузки фото, в простое, от грубого к точному: каждый 8-й, 4-й, 2-й, все.
   Крутить можно сразу, пока точных кадров нет, смешиваются ближайшие загруженные.
5. Плеер (`src/configurator/renderers/spinPlayer.ts`) плавный: положение модели дробное, между соседними
   кадрами холст рисует точное смешивание с прозрачностью, поэтому поворот идёт на каждом кадре экрана (60 Гц),
   а не скачками по 5°. Палец задаёт цель, картинка догоняет её со сглаживанием; после броска модель
   докручивается по инерции и встаёт на целый кадр (в покое без смешивания). Ровно спереди показывается фото.

## Сгенерировать сам (Replicate, ключ в настройках окружения)

```bash
python tools/spin/generate.py --top anorak_navy --bottom joggers_pink            # один образ
python tools/spin/generate.py --top tshirt_white --bottom joggers_navy --coat    # с халатом
python tools/spin/generate.py --all                                              # все ходовые, готовые пропускаются
```

Модель по умолчанию Kling 2.5 Turbo Pro (~$0.70 за 10 с), `--model seedance` — Seedance 1 Pro (~$1.50).
В тесте Kling держит лицо, волосы и масштаб стабильнее. Видео сохраняются в `tools/spin/videos/` (не в git).

## Сгенерировать вручную (Magnific, Kling, Higgsfield)

Исходник: `python tools/spin/build.py --export anorak_navy.joggers_pink.png --top anorak_navy --bottom joggers_pink`.
Image-to-video, 10 с, 9:16, камера неподвижна; если есть поле «последний кадр» (end frame), туда то же фото.

Промпт (подставить вещи образа в конце):

> A fashion model standing in a photo studio slowly turns around in place a full 360 degrees, like on a turntable:
> she turns to her left side, then her back faces the camera, then her right side, and she ends facing the camera
> again exactly as at the start. Arms relaxed at her sides, feet stay on the same spot, neutral face. Static
> locked-off camera, plain light grey studio background, soft even light, full body from head to feet. The clothes
> stay exactly the same: navy scrub top and powder pink cargo scrub trousers, same pockets and seams.

Негативный промпт: camera movement, zoom, pan, cut, extra people, changing clothes, walking, text, logo, distorted body.

Назвать `<верх>.<брюки>[.halat].mp4` (id слоёв из `public/looks/f_front/manifest.json`), затем:

```bash
python tools/spin/build.py anorak_navy.joggers_pink.mp4 --top anorak_navy --bottom joggers_pink --full --trim
```

Без конечного кадра генератор может не довернуть: тогда без `--full`, скрипт сам ищет конец оборота.
`--reverse` — если модель крутится в другую сторону, `--dry` — только отчёт и превью.

Нужны: ffmpeg, Python с numpy, scipy, pillow; для фона — torch, torchvision, transformers, timm, kornia, einops
(модель BiRefNet качается с Hugging Face при первом запуске).
