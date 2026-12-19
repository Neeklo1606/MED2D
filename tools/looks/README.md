# Фото образов для примерочной

1. Положить исходники в `assets/looks/raw/`, имя файла = ключ кадра:
   `{f|m}_{front|back}_{navy|blue|emerald|white|lightblue|pink}_{coat|nocoat}.jpg`
   Формат 3:4, белый фон, модель во весь рост, от 1600x2133.
2. `pnpm looks:build` (= `node tools/looks/build.mjs`): WebP 1600x2133 и 800x1067 (q 82), LQIP 24 px,
   `public/looks/manifest.json`. Файлы с неверным именем пропускаются с предупреждением, устаревшие webp удаляются.
3. `pnpm test` проверяет схему манифеста. Закоммитить `assets/looks/raw` и `public/looks`.

Полный набор: 2 пола x 2 вида x 6 цветов x 2 (халат) = 48 кадров. Чего нет, примерочная заменяет ближайшим кадром
(тот же пол и вид, цвет важнее халата) и показывает плашку «Это сочетание скоро будет в примерочной».

Временные исходники до съёмки: `pnpm looks:demo-raw` (12 кадров Ж без халата из фото-модели `public/photo-model/f`,
перекраска верха и брюк по маскам). Настоящие файлы с теми же именами просто заменяют их (`--force` перезапишет обратно).

## Слои и обзор 360 (19.12.2026)

- **Без обуви.** База снята в белых сабо. Если обувь не выбрана, поверх кадра кладётся слой `barefoot`
  (`public/looks/acc/*_barefoot_skin.webp`, собирает `node tools/looks/barefoot.mjs` из `assets/looks/barefoot`).
- **Футболка под халатом.** Правка базы лежит в `assets/looks/tshirt/edit_{f,m}_front_coat.png`.
  Точечная сборка без удаления чужих файлов: `node tools/looks/build.mjs --only=<часть ключа>`.
- **360 в любых цветах.** Порядок: видео в `assets/looks/spin/video/` → `node tools/looks/spin-all.mjs` (72 кадра) →
  `node tools/looks/spin-tint.mjs [ключ …]` (слои ткани в `public/looks/spin-tint/`, рамки в `spin-tint.json`).
  Цвет накладывает браузер (`src/configurator/renderers/spinPlayer.ts`), новые цвета съёмки не требуют.
- Новый ролик с убором снимать в 1080p с первым **и** последним кадром: без последнего вид сзади не совпадает с товаром.
- После любого скрипта проверить, что ничего не удалилось: `git status --short public/ | grep '^ D'`.
