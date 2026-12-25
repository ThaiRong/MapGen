# ПРОМТ: ИТЕРАЦИЯ 27 — STRUCTURE-ПАКИ: SHAPEFILE, ПРОФИЛЬ БЕРЕГОВОЙ ЛИНИИ, КАЛИБРОВКА ДЕТАЛИЗАЦИИ

========================
КОНТЕКСТ
========================

Проект C:\Users\WinBug\MapGen — локальный офлайн-генератор карт для
НРИ (Tauri 2 + React + TypeScript + Vite + Canvas 2D + Zustand).
Итерации 1–26 и фиксы F1–F7 выполнены (см. git log). Перед работой
прочитай docs/PROJECT_BRIEF.md, PROJECT_STATE.md и промты
25_settlements.md, 26_reference_packs.md.

Итерация 26 поставила менеджер референс-паков: библиотека
~/.mapgen/references, встроенный список BUILTIN_REFERENCE_PACKS
(naturalearth-physical-10m — kind "structure", пока только
регистрируется), скачивание по allowlist, style-reference в AI,
provenance. Structure-паки помечены «применение — итерация 27».

Задача итерации 27 — ПЕРВЫЙ потребитель structure-паков:
береговые линии Natural Earth как ОБРАЗЦЫ ПРАВДОПОДОБНЫХ СТРУКТУР
(не копия географии!): из реальных полилиний извлекается статистика
изрезанности, которой калибруется детализация процедурной береговой
линии в генераторе DEM. Состав суши/воды по-прежнему определяет
спека (landWaterRatio) и маски схемы; реальные данные влияют только
на ХАРАКТЕР линии берега и мелкую фактуру поля.

Текущая механика воды (terrain.ts): raw = fBm/ridged поле, порог =
квантиль по landWaterRatio, вода = raw ≤ threshold, принудительные
маски схемы имеют приоритет. Берег получается гладким, как поле fBm.

Принципы, которые нельзя ломать:
- полный офлайн; structure-файлы читаются ТОЛЬКО из локальной
  библиотеки ~/.mapgen/references (скачивание — ит.26);
- детерминизм по seed: одинаковые паки + seed → побайтово та же
  карта; без паков — поведение итераций 20–26 побайтово сохраняется;
- ядро — чистые функции, тестируемые в Node; чтение файлов — через
  инъекцию (как loadStyleReference);
- итерации 1–26 не ломать, смоук-тест остаётся зелёным;
- интерфейс на русском.

========================
ЗАДАЧА
========================

1. Модуль src/core/pregen/structure.ts — чистые функции.

- STRUCTURE_ALGO_VERSION = "27.1".
- parseShpPolylines(bytes: Uint8Array): Polyline[] (Polyline =
  { points: { x: number; y: number }[] }). Минимальный читатель
  shapefile БЕЗ зависимостей: главный заголовок 100 байт (file code
  9994 BE, version 1000 LE, shape type LE: 3 = PolyLine, 5 = Polygon
  — кольца трактуем как полилинии; прочие типы пропускаются с
  предупреждением в возвращаемом списке warnings), записи: заголовок
  8 байт (BE) + content (LE): shape type, box (4 double), numParts,
  numPoints (int32 LE), parts (int32[]), points (double x,y LE).
  Все чтения с проверкой границ; повреждённый/усечённый файл —
  SourcesError «Повреждённый shapefile». Система координат НЕ
  интерпретируется (география нас не интересует — только форма).
- coastProfileFromPolylines(polylines, stepKm = 1): CoastlineProfile
  { referenceLengthKm, detailAmplitudeKm, dominantScaleKm,
  jaggedness, polylinesUsed, warnings }.
  a. Перевод градусов в километры приближённо (формула в коде,
     задокументируй; геодезия не нужна — только форма кривых).
  b. Ресэмплинг каждой полилинии (≥ 3 точек) с шагом stepKm
     линейной интерполяцией по длине дуги.
  c. Детренд скользящим средним (окно — константа модуля,
     задокументируй, например 20 км): deviation_i = расстояние от
     точки до тренда; detailAmplitudeKm = RMS(deviation).
  d. dominantScaleKm: первый лаг автокорреляции ряда deviation,
     где она опускается ниже 0 (× stepKm), в пределах разумных
     границ; вырожденные случаи — честный fallback с warning.
  e. jaggedness = clamp01(detailAmplitudeKm / dominantScaleKm ×
     JAGGEDNESS_NORM) — константа задокументирована как эвристика.
- Пустой/нечитаемый ввод → CoastlineProfile | null + warning
  (необязательный источник не роняет генерацию, ТЗ §12).

2. Спека (types.ts + validate.ts):

- ReferencesSettings += structurePackIds: string[] (≤ 4, тот же
  формат id; дефолт [] — миграция). Старые проекты валидны.

3. Генератор DEM (terrain.ts):

- generateDem(spec, seed, sketch?, structure?: CoastlineProfile |
  null): при structure != null добавляется ДЕТАЛЬНОЕ поле к raw
  ДО порога: detail = (fbm2(x × f, y × f, s + 707, 3) − 0.5) × 2 ×
  ampM, где f = 1 / max(2, structure.dominantScaleKm / cellSizeKm)
  ячеек, ampM = STRUCTURE_MAX_DISPLACEMENT_SHARE × landRange ×
  structure.jaggedness (константа ~0.02, задокументируй как
  эвристику: реальные данные калибруют амплитуду и масштаб, не
  географию). Принудительные маски схемы сохраняют приоритет
  (forcedWater/forcedLand не зависят от порога).
- structure = null → побайтово поведение итераций 20–26.
- Детерминизм: только fbm2 от hashSeed(seed); никаких
  Math.random/Date.now.

4. Pipeline (pipeline.ts):

- PipelineHooks.loadStructureReference?: (packIds) => Promise<{
  files: { packId: string; name: string; bytes: Uint8Array }[];
  packs: ReferencePackManifest[]; warnings: string[] }>.
- Этап terrain: при spec.references.structurePackIds непустом —
  загрузить; из .shp-файлов собрать полилинии parseShpPolylines
  (прочие расширения — warning «не читается»), профиль
  coastProfileFromPolylines, передать в generateDem;
  предупреждения в версию; без хука — «загрузчик не подключён».
- Артефакт structure_stats.json (когда применено): профиль +
  packIds + algoVersion. Фактически использованные паки и файлы —
  в provenance references (объедини механизм usedStyleRefs/
  usedStructureRefs: style и structure в одном блоке).

5. Tauri (commands.rs + main.rs, обёртка в storage/references.ts):

- reference_read_file(packId, fileName) -> { base64 } — плоские
  имена (без слешей/..), расширения: shp, shx, dbf, prj, json,
  geojson, txt, csv; лимит 50 МБ на файл.

6. UI (ReferencesPanel.tsx):

- Чекбокс для kind=structure → spec.references.structurePackIds
  (снять заглушку «применение — следующая итерация»); подписи
  различать: «стилевой референс» / «структура (береговые линии)».
- store.ts: loadStructureReference — читает structure-паки,
  собирает .shp (base64 → Uint8Array), warnings как у style.

7. Тесты (scripts/core-smoke.ts, блок 77.x):

- parseShpPolylines на синтетическом fixture (собери bytes в
  тесте: заголовок + PolyLine с 2 part'ами): парсинг точек;
  усечённый файл → SourcesError; неподдерживаемый тип (Point=1) —
  пропуск с warning.
- coastProfileFromPolylines: детерминизм; амплитуда > 0;
  зигзаг-полилиния даёт jaggedness выше, чем прямая линия
  (почти 0); вырожденный ввод → null + warning.
- generateDem + profile: детерминизм (профиль+seed → побайтово тот
  же DEM); профиль меняет карту (DEM ≠ DEM без профиля); доля воды
  в допуске (|waterShare − target| ≤ 0.05); максимум суши по-
  прежнему нормируется; NaN нет; без профиля — побайтово как раньше
  (уже покрыто старыми тестами).
- Полный прогон runPipeline с фейковым loadStructureReference:
  structure_stats.json, provenance references содержит structure-пак
  и .shp файл; без хука — предупреждение, генерация завершается.

========================
ПРОВЕРКИ И ОГРАНИЧЕНИЯ
========================

1. npm run build (tsc + vite) — чисто.
2. npm run test:core — все проверки зелёные, итоговое число зафиксируй.
3. cargo check с CARGO_TARGET_DIR (src-tauri меняется минимально).
4. Обнови PROJECT_STATE.md и docs/prompts/00_INDEX.md (строка 27,
   статусный блок, дорожная карта).
5. Сознательно НЕ реализуется: чтение .geojson/.tif structure-паков,
   проекции/CRS, реальный гео-режим, точная геодезия расстояний,
   влияние на гидрографию сверх стандартного стока по новой DEM.
6. Реальную сеть в тестах не использовать — только фикстуры.
