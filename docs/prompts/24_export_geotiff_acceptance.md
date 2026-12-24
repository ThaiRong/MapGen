# ПРОМТ: ИТЕРАЦИЯ 24 — ЭКСПОРТ GEOTIFF, ЛЕГЕНДА, СТАБИЛИЗАЦИЯ, ПРИЁМКА ПО ТЗ

========================
КОНТЕКСТ
========================

Проект C:\Users\WinBug\MapGen — локальный офлайн-генератор карт для
НРИ (Tauri 2 + React + TypeScript + Vite + Canvas 2D + Zustand).
Итерации 1–23 и фиксы F1–F7 выполнены. Перед работой прочитай
docs/PROJECT_BRIEF.md, PROJECT_STATE.md, docs/ТЗ_генератор_карт.md
(разделы 11 — артефакты и dem.tif, 17 — UX, 18 — нефункциональные,
20 — критерии приёмки MVP) и docs/prompts/22_cartographic_renderer.md,
23_ai_stylization.md.

Текущее состояние:
- Пайплайн полностью численный: terrain (20) → hydrology (21) →
  rendering (22) → ai_stylization (23) → compositing (23) → exporting.
- dem.f32 — base64 Float32Array как ЧЕСТНЫЙ промежуточный формат с
  note «GeoTIFF — итерация 24». rivers.geojson и contours.geojson уже
  есть. GeoTIFF-писателя нет.
- style.showLegend существует в спеке (default true), но растровая
  легенда НЕ реализована (откладывалась со времени итерации 22);
  ТЗ §20.7 требует читаемую легенду не от AI.
- Bitmap-шрифт 5×7 в renderer.ts: цифры, «-», N, k, m.
- UI версий (PregenPanel): превью + «Показать на карте»; скачивания
  артефактов нет (ТЗ §17.7 «Экспорт: список файлов и скачивание»).
- ArtifactMeta.kind: "json" | "png" | "placeholder".

Принципы, которые нельзя ломать:
- полный офлайн, никаких зависимостей и сети;
- детерминизм побайтово по seed (никаких Math.random/Date.now в ядре);
- ядро — чистые функции, тестируемые в Node;
- итерации 1–23 не ломать, смоук-тест остаётся зелёным;
- интерфейс на русском.

========================
ЗАДАЧА
========================

1. GeoTIFF-писатель (src/core/pregen/geotiff.ts) — чистые функции,
   никаких зависимостей:

- writeGeotiffFloat32(dem: Float32Array, width, height, cellSizeKm):
  Uint8Array — минимальный валидный baseline TIFF, little-endian,
  одна полоса float32 (SampleFormat=IEEEFP, BitsPerSample=32,
  Compression=1, один Strip), plus GeoTIFF-теги: ModelPixelScaleTag
  (33550: cellSizeKm*1000 м по обеим осям), ModelTiepointTag (33922:
  растр (0,0,0) → мир (0,0,0)). GTRasterTypeGeoKey (1025) = 2
  (PixelIsPoint НЕ используем — 1 RasterPixelIsArea). CRS: вымышленная
  локальная метрическая сетка — GeographicTypeGeoKey НЕ пишем
  (честно задокументируй: это не WGS84; реальный режим — после MVP).
  Числа с плавающей точкой — строго little-endian.
- readGeotiffFloat32(bytes): { width, height, scaleM, dem } —
  минимальный читатель ровно нашего формата (нужен для round-trip
  тестов; это не универсальный парсер TIFF — задокументируй).
- Pipeline (этап terrain): dem.f32 ЗАМЕНЯЕТСЯ на dem.tif
  (kind: добавь "binary" в ArtifactMeta.kind — обратно-совместимо,
  старые проекты открываются; base64 через существующий bytesToBase64).
  DEM экспортируется ПОСЛЕ гидрокоррекции (финальная DEM этапа
  hydrology, ТЗ §line 278 «dem.tif — финальная float32 DEM»):
  перенеси создание dem.tif в конец hydrology-этапа (или exporting),
  используя hydro.dem при наличии, иначе terrain.dem. Обнови тест
  ит.20 (dem.f32 → dem.tif).

2. Растровая легенда (renderer.ts):

- Расширь FONT 5×7 заглавными латинскими буквами, необходимыми для
  слов WATER, FOREST, RIVERS, CONTOURS (W A T E R F O S I V C N U) —
  только их, не весь алфавит.
- drawLegend(rgba, w, h, style, contourIntervalM): полупрозрачная
  плашка в правом нижнем углу (не перекрывать линейку слева внизу):
  цветные квадраты + подписи WATER / FOREST / RIVERS /
  CONTOURS <interval> m. Детерминировано, уважает showLegend.
- Вызов — внутри drawDeterministicOverlays (опция showLegend), чтобы
  легенда повторно наносилась поверх AI-текстуры при композитинге
  (ТЗ §15). Поведение renderBaseMap: showLegend из spec.style.
  Идемпотентность drawDeterministicOverlays сохранить (тест 73.6).

3. UI-экспорт (PregenPanel.tsx, карточка версии):

- Секция «Экспорт» (сворачиваемая details/summary): список артефактов
  версии; каждый — ссылка-скачивание <a download> с человеческим именем
  (<имя версии>_<artifact>). href из содержимого: png — сам dataUrl;
  json/txt — data:application/octet-stream;charset=utf-8,...
  (encodeURIComponent); binary (dem.tif base64) — data:application/
  octet-stream;base64,<как есть>. Размеры рядом (КБ/МБ).
- Никаких ZIP — честно: файлы скачиваются по одному.

4. Приёмка по ТЗ (docs/ACCEPTANCE_MVP.md):

- Таблица всех 13 критериев ТЗ §20 со статусом: выполнен (со ссылкой
  на тест/модуль) / частично / осознанно не реализован (причина и
  итерация-продолжение). Ожидаемо «осознанно не реализовано»:
  поселения (settlements из спеки не влияют на карту — честно
  зафиксируй), реальный географический режим (источники, проекции).
- Краткий раздел: как воспроизвести приёмку (npm run test:core,
  npm run build, ручной сценарий «одна команда → карта без сети»).

5. Проверки (scripts/core-smoke.ts, блок ит.24):

- GeoTIFF: magic bytes (II 2A 00), round-trip write→read побайтово
  для Float32 (ширина/высота/scaleM/все значения), детерминизм
  (два вызова — идентичные байты), scaleM = cellSizeKm*1000.
- Легенда: drawLegend рисует пиксели (холст меняется); showLegend=
  false → drawDeterministicOverlays не меняет правый нижний угол
  (сравнить с showLegend=true); легенда идемпотентна.
- Pipeline: dem.tif существует, kind "binary", base64 декодируется,
  размер = w*h*4 + разумный заголовок; dem.tif отражает финальную DEM
  (значение у воды == seaLevelM); dem.f32 отсутствует.
- Артефакты ТЗ §11 присутствуют в полном прогоне (final_map, base_map,
  dem.tif, dem_preview, hillshade, contours.geojson, rivers.geojson,
  hypsometry, forest, water, request.json, stats.json,
  provenance.json; prompt.txt — при AI).
- Все старые тесты остаются зелёными (обнови упоминания dem.f32).

6. Обязательные проверки после реализации:
- npm run build; npm run test:core — зелёные;
- cargo check не запускать (src-tauri не трогаем);
- обнови PROJECT_STATE.md и docs/prompts/00_INDEX.md (статусы, дата);
- отдельные коммиты: промт (этот файл) — до реализации; реализация —
  после зелёных проверок.

========================
ЧТО НЕ ДЕЛАТЬ
========================

- ZIP-пакет, серверные endpoint'ы, QGIS/SVG/PDF-экспорт (ТЗ §2.2:
  расширения после MVP).
- Универсальный TIFF-парсер, GeoTIFF с реальными CRS/проекциями.
- Поселения, реальный географический режим, подключение
  hooks.aiProvider из UI.
- Полный латинский/кириллический шрифт — только буквы легенды.

========================
ФОРМАТ ОТВЕТА
========================

1. Что реализовано (ядро / pipeline / UI / документация).
2. Как устроен GeoTIFF и что честно задокументировано про CRS.
3. Как проверялось (числа тестов, build).
4. Таблица приёмки ТЗ §20: что выполнено, что осознанно нет.
5. Одно предложение следующего шага.
