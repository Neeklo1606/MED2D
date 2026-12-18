# Референсы для MEDFORM: что делает «вау» и как это устроено

Дата: 18.12.2026. Метка у каждого сайта: **[HTML]** — проверено по исходнику страницы 18.12.2026 (скачан HTML, искали
canvas/three/GSAP/кадры/видео); **[разбор]** — по открытому разбору авторов; **[смотреть]** — проверить глазами в DevTools
→ Network перед тем, как копировать приём.

## 1. Сайты

| # | Сайт | Что «вау» | Как сделано | Что взять в MEDFORM |
|---|---|---|---|---|
| 1 | [Apple AirPods Pro](https://www.apple.com/airpods-pro/) **[HTML]** | Вещь вращается и раскрывается по прокрутке, текст главами | Своя система анимаций: секции `data-anim-scroll-group`, ключевые кадры `data-anim-keyframe`, видео по брейкпоинтам (`data-video-breakpoint-substitution-map`, отдельные ролики large/medium/small), ленивые медиа `data-inline-media-load-keyframe`. Картинки — 3 размера × 2x | Главы по прогрессу, **отдельные медиа под телефон**, грузить медиа по ключевому кадру, а не сразу |
| 2 | [Apple iPhone 17 Pro](https://www.apple.com/iphone-17-pro/) **[HTML]** | То же + «окно» раскрывается | Та же система | Чистый светлый фон, огромная типографика, один объект в кадре |
| 3 | OPTIKKA (Zajno), [разбор на Codrops](https://tympanus.net/codrops/2025/10/16/creating-smooth-scroll-synchronized-animation-for-optikka-from-html5-video-to-frame-sequences/) **[разбор]** | Длинная непрерывная 3D-сцена по прокрутке, награды Awwwards | Видео → ffmpeg → WebP-кадры → canvas; 3 набора кадров (компьютер/планшет/телефон); петля в покое; догрузка по направлению | Ровно наш пайплайн героя (см. `hero-scroll-sequence.md`) |
| 4 | [Rivian — конфигуратор](https://www.rivian.com/configurator) **[HTML]** | Машина в студийном свете меняет цвет, колёса, ракурс мгновенно | **Не реалтайм-3D**: заранее отрендеренные в Unreal WebP-картинки, все опции зашиты в имя файла (`…_angle-0_bg-studio_…_whl-2ar.webp`), раздаёт CDN | **Главный приём для каталога**: каждое сочетание «модель × цвет × вещь × ракурс» — готовый кадр с ключом в имени. У нас так уже устроены `public/looks` — довести до всех позиций |
| 5 | [FIGS](https://www.wearfigs.com/) **[HTML]** | Лидер медодежды США: не «вау», а эталон удобства | На карточке десятки образцов цвета (`swatch`), фото 360 и увеличение, короткие видео на модели | Свотчи с названием цвета, фото того же цвета на модели при наведении, размерная сетка рядом с выбором размера |
| 6 | [Jaanuu](https://www.jaanuu.com/) **[HTML]** | Премиальная медодежда, фэшн-подача | Видео на первом экране (MP4), WebP-фото | Тон: медформа как мода, а не как спецодежда; живые модели в движении |
| 7 | [On](https://www.on.com/en-us/) **[HTML]** | Чистые светлые экраны, плавное появление заголовков | GSAP (`data-gsap-headline-block`) | Сдержанные анимации заголовков; много воздуха |
| 8 | [Allbirds](https://www.allbirds.com/) **[HTML]** | Простой магазин, мягкие появления блоков при прокрутке | GSAP ScrollTrigger, WebP | Мера: анимации не мешают покупке |
| 9 | [Lusion](https://lusion.co/) **[HTML]** | Интерактивная WebGL-сцена реагирует на курсор (студия, много наград) | Canvas/WebGL, сборка Astro | Только как ориентир «вау»; реалтайм-WebGL на главной магазина — риск для телефонов |
| 10 | [Gentle Monster](https://www.gentlemonster.com/) **[смотреть]** | Арт-дирекция: витрина как инсталляция, крупное видео | Видео и большие фото | Смелые постановочные кадры для раздела «Коллекция» |
| 11 | [Bellroy](https://www.bellroy.com/) **[смотреть]** | Выбор цвета мгновенно меняет все фото товара, «что помещается внутрь» | Готовые фото каждого цвета | Мгновенная смена фото по цвету без перезагрузки; «как сидит» — фото на разных фигурах |
| 12 | Nike By You **[смотреть]** (адрес конфигуратора меняется, искать «Nike By You») | Собираешь кроссовок по деталям | Пререндеренные ракурсы + слои | Пошаговая сборка комплекта: верх → низ → халат → шапочка → обувь |

Итог для MEDFORM:
- «Вау» на главной — **кадры по прокрутке** (как Apple/OPTIKKA): модель в медформе, камера облетает её, ткань и
  детали крупно, финал — весь комплект.
- «Вау» в каталоге — **мгновенное переключение готовых кадров** (как Rivian/Bellroy), а не тяжёлый реалтайм-3D:
  ключ кадра = `пол_ракурс_цвет_вещи`, 360 — последовательность кадров с перетаскиванием (уже есть `Spin360`).
  Реалтайм three.js оставить только там, где он уже работает и проходит проверку на iPhone.
- Удобство — как FIGS: свотчи, сетка размеров, фото выбранного цвета.

## 2. Направления для героя (Pinterest / Dribbble / Behance)

Светлый, чистый, премиальный. Медицина без «больничности». Готовые запросы (открывать и собирать доску):

| Направление | Описание | Запросы |
|---|---|---|
| A. Студийная скульптура | Модель на светло-сером/молочном фоне, мягкий свет сверху, камера медленно облетает, фокус на крое | [Pinterest: scrubs editorial studio](https://www.pinterest.com/search/pins/?q=scrubs%20editorial%20studio%20photography), [Pinterest: minimal fashion campaign light grey](https://www.pinterest.com/search/pins/?q=minimal%20fashion%20campaign%20light%20grey%20studio) |
| B. Ткань крупно | Макро ткани (стрейч, плетение, капля воды скатывается), переход в общий план | [Pinterest: fabric macro tech textile](https://www.pinterest.com/search/pins/?q=technical%20fabric%20macro%20photography), [Dribbble: product scroll animation](https://dribbble.com/search/product%20scroll%20animation) |
| C. Архитектура клиники | Светлый современный коридор/холл, бетон + дерево + стекло, врач идёт к камере | [Pinterest: modern clinic architecture light](https://www.pinterest.com/search/pins/?q=modern%20clinic%20interior%20minimal%20light), [Pinterest: medical scrubs campaign](https://www.pinterest.com/search/pins/?q=medical%20scrubs%20campaign) |
| D. Конструктор | Вещи «собираются» на модели по одной (как взрыв-схема) | [Dribbble: fashion configurator](https://dribbble.com/search/fashion%20configurator), [Behance: apparel 3D configurator](https://www.behance.net/search/projects?search=apparel%203d%20configurator) |
| E. Награды | Свежие работы для «премии» | [Awwwards: e-commerce](https://www.awwwards.com/websites/e-commerce/), [Awwwards: fashion](https://www.awwwards.com/websites/fashion/), [CSS Design Awards](https://www.cssdesignawards.com/), [FWA](https://thefwa.com/) |

Рекомендация: **A + B** для героя (одна модель MEDFORM, камера по кругу → ткань крупно → весь комплект), **D** для
перехода в каталог. Палитра — фирменные цвета MEDFORM из `docs/design-tokens.md`, акцент — один (цвет изумруда/синий
формы на модели), фон светлый, без синего «медицинского» градиента.

## 3. Как проверять чужой сайт самому (5 минут)
1. DevTools → Network → фильтр `Img`/`Media`, прокрутить: сотни одинаковых `0001.webp…` — кадры; один `.mp4` с
   запросами по кускам (Range) — видео-скраб; `.glb/.gltf/.splinecode` — 3D.
2. Elements: ищем `<canvas>` в первом экране и `position: sticky`.
3. Sources/Network → JS: `gsap`, `ScrollTrigger`, `lenis`, `three`, `@splinetool`.
4. Performance → запись прокрутки на «4× slowdown»: длинные кадры = так делать нельзя.
