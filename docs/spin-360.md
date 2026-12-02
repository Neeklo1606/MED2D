# 360° образа из видео поворота

Примерочная показывает фото модели из слоёв. Для образа, у которого есть видео поворота, появляется кнопка «360°»:
модель крутится перетаскиванием (мышь, палец) и кнопкой. Без видео образ работает как раньше, на фото.

## 1. Сгенерировать видео (Kling, Magnific Video, Higgsfield, Runway, Veo)

Исходный кадр: фото образа из примерочной, 896x1200:
`python tools/spin/build.py --export anorak_navy.joggers_pink.png --top anorak_navy --bottom joggers_pink`.

Настройки:
- image-to-video, исходник — фото образа (896x1200, вертикальное 3:4 или 9:16);
- длительность 8–10 с (медленный оборот даёт меньше «плывущих» деталей);
- камера неподвижна (static camera / no camera movement).

Промпт (английский работает стабильнее):

> The woman slowly turns around in place a full 360 degrees, a complete turntable rotation, arms relaxed at her sides,
> neutral face. Static locked-off camera, same light grey studio background and soft lighting, full body in frame
> from head to feet. Clothing stays exactly the same: same colors, same pockets and seams. No zoom, no camera movement.

Негативный промпт (если есть): camera movement, zoom, cut, extra people, changing clothes, text, logo.

Проверить глазами перед отправкой:
- модель сделала полный оборот и снова смотрит в камеру;
- стопы на месте, модель не «едет» по кадру;
- вещи сзади правдоподобны (карманы, швы); лицо не меняется.

Если оборот не полный за одно видео — можно сгенерировать два по 180° (вторым кадром дать последний кадр первого) и
склеить: `ffmpeg -i a.mp4 -i b.mp4 -filter_complex concat=n=2:v=1 out.mp4`.

## 2. Назвать файл по образу

`<верх>.<брюки>[.halat].mp4`, id слоёв из `public/looks/f_front/manifest.json`, «none» если вещи нет:

- `anorak_navy.joggers_pink.mp4` — верх тёмно-синий, брюки пудровые;
- `tshirt_white.joggers_navy.halat.mp4` — футболка, брюки тёмно-синие, халат;
- `anorak_green.joggers_green.mp4` — тёмно-зелёный комплект (в каталоге «darkgreen», слой «green»).

Для старта хватит 10–15 ходовых образов: монохромные комплекты и комплекты с халатом.

## 3. Собрать кадры

```bash
python tools/spin/build.py video.mp4 --top anorak_navy --bottom joggers_pink --dry   # превью и отчёт
python tools/spin/build.py video.mp4 --top anorak_navy --bottom joggers_pink          # в public/looks/spin
```

Скрипт сам находит конец оборота, берёт 36 кадров (каждые 10°), выравнивает масштаб и положение по силуэту
фото примерочной, подгоняет цвет и фон. Отчёт предупреждает, если оборот неполный или первый кадр сильно
отличается от фото. `--reverse` — если модель крутится в другую сторону, `--full` — если видео ровно один оборот.

Нужны: ffmpeg, Python с numpy, scipy, pillow, torch, transformers (как для `tools/relief`).
Результат: ~200–350 КБ на образ, кадры 672x900 WebP, запись в `public/looks/spin/index.json`.
