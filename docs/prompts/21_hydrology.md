# ПРОМТ: ИТЕРАЦИЯ 21 — ГИДРОГРАФИЯ: PRIORITY-FLOOD, D8, FLOW ACCUMULATION, РЕКИ

========================
КОНТЕКСТ
========================

Проект C:\Users\WinBug\MapGen — локальный офлайн-генератор карт для
НРИ (Tauri 2 + React + TypeScript + Vite + Canvas 2D + Zustand).
Итерации 1–20 и фиксы F1–F7 выполнены. Перед работой прочитай
docs/PROJECT_BRIEF.md, PROJECT_STATE.md, docs/ТЗ_генератор_карт.md
(разделы 9 — гидрография, 18 — воспроизводимость, 19 — тесты),
docs/prompts/20_dem_terrain.md и docs/prompts/19_semantic_sketch.md.

Итерация 20 дала генератор DEM (src/core/pregen/terrain.ts →
DemResult: dem, waterMask, width/height, cellSizeKm, stats).
Итерация 19 — маски схемы. Этап «hydrology» в pipeline.ts пока
ЧЕСТНАЯ заглушка. MapSpec.water содержит riverDensity (0..1) и
carveChannels (bool).

Принципы, которые нельзя ломать:
- полный офлайн, никаких сетевых зависимостей;
- детерминизм: тот же DEM + те же параметры = та же речная сеть
  (никаких Math.random/Date.now в ядре);
- ядро — чистые функции, тестируемые в Node (без DOM/canvas);
- итерации 1–20 не ломать, смоук-тест остаётся зелёным;
- интерфейс на русском.

========================
ЗАДАЧА
========================

Заменить hydrology-заглушку на настоящий гидрографический движок
(ТЗ §9): реки строятся ИЗ СТОКА, а не рисуются как декоративные
линии.

1. Модуль src/core/pregen/hydrology.ts — чистые функции.

Вход: DemResult итерации 20 (dem, waterMask, width, height,
cellSizeKm) + MapSpec.water. Выход HydrologyResult:
- filledDem: Float32Array — DEM после priority-flood;
- riverMask: Uint8Array (1 = ячейка реки);
- polylines: упрощённые линии рек в координатах сетки;
- stats: HydrologyStats.

Обязательные шаги (ТЗ §9):
a) priorityFillDepressions(dem, waterMask, w, h): заполнение
   численных депрессий priority-flood (бинарная куча, seeds — ячейки
   воды и границы области; filled[n] = max(dem[n], filled[parent])).
   Считай число заполненных ячеек (диагностика).
b) flowDirectionsD8(filled, w, h): направление стока к самому
   низкому из 8 соседей; диагональ учитывай с весом √2 при сравнении
   уклона. Плато (все соседи ≥ ячейки): УПРОЩЕНИЕ итерации 21 —
   сток на плато отсутствует (ячейка — sink), это гарантирует
   отсутствие циклов по построению; число sink-ячеек — в диагностику,
   без маскировки. Задокументируй упрощение.
c) flowAccumulation(dirs, w, h, cellSizeKm): накопление площади
   стока в км², обход ячеек в порядке убывания высоты filled
   (детерминированный tie-break по индексу). Циклы невозможны по
   построению (сток только на строго более низкую ячейку), но
   диагностическую проверку всё равно выполни и честно отчитайся.
d) extractRivers(accum, dirs, dem, waterMask, w, h, thresholdKm2):
   река = связная цепь ячеек с accum ≥ threshold от истока до воды/
   края/sink; raster riverMask + polylines (упрощение: точки на
   изломах направления, допуск документируй). Внутренние бессточные
   окончания допускаются только как явные окончания стока — считай
   их отдельно (диагностика).
e) Порог площади стока — детерминированная функция riverDensity и
   площади территории: thresholdKm2 = areaKm2 × 0.02 × (1 − density)²
   + cellAreaKm2; density=1 → минимальный порог (плотная сеть),
   density=0 → рек почти нет. Формулу зафиксируй константой и
   задокументируй; riverDensity=0 допустимо = «без рек» честно.
f) carveChannels: при spec.water.carveChannels=true —
   dem[river] -= carveDepth, carveDepth = 0.02 × (maxElev − sea),
   но не глубже, чем до (sea + 1 м); вода не трогается. Если
   коррекция изменила максимум суши — контролируемая финальная
   нормализация к maxElevationM (ТЗ §8: без нарушения воды и стока);
   задокументируй и покрой тестом.
g) Диагностика: filledCells, sinksTotal, riverCells, riversTotal,
   totalLengthKm, thresholdKm2, cyclesDetected (ожидается 0),
   uphillFlowDetected (ожидается 0), carved. Нефизичные ситуации не
   скрывать — предупреждения в stats и warnings версии.

2. Интеграция в pipeline.ts.

- runPipeline сохраняет DemResult этапа terrain в локальной
  переменной; этап hydrology перестаёт быть заглушкой, вызывает
  движок. Предупреждение-заглушку hydrology убрать.
- Артефакты: rivers_preview.png (RGBA: demToRgba + оверлей рек
  ярко-синим — чистая функция в hydrology.ts или demPreview.ts,
  кодирование через encodePng), hydrology_stats.json,
  rivers.geojson (LineString/MultiLineString в километрах от края
  территории; kind "json" — это текст).
- stats.json: блок hydrology (riversTotal, totalLengthKm,
  thresholdKm2, sinksTotal, cyclesDetected, carved).
- Версия алгоритма: HYDROLOGY_ALGO_VERSION = "21.1"; подними
  PREGEN_VERSION.pregenPipeline до "21.1".

3. UI (PregenPanel).

- В завершённой версии под dem_preview показать rivers_preview.png
  с подписью «Реки (технический предпросмотр)» и ключевыми числами
  из hydrology_stats.json (число рек, суммарная длина, порог стока).

========================
КРИТЕРИИ ГОТОВНОСТИ
========================

1. Реки строятся из стока: на V-образной долине река идёт по дну,
   на склоне — строго вниз по высоте (uphillFlowDetected = 0).
2. Циклы отсутствуют по построению, диагностика это подтверждает.
3. Детерминизм: тот же seed — та же речная сеть (побайтово по
   riverMask и polylines).
4. riverDensity=0 — рек нет (честно); рост density густит сеть.
5. Реки связны с водой/краем/sink; бессточные окончания посчитаны.
6. carveChannels не ломает воду и максимум суши (тест).
7. Итерации 1–20 зелёные, .mapkg не сломан.

========================
ПРОВЕРКИ
========================

1. npm run build (tsc + vite build).
2. cargo check не нужен (Rust не трогаем).
3. npm run test:core — добавь тесты на hand-crafted DEM (ТЗ §19):
   один склон, V-долина, чаша (priority-flood заполняет), карта с
   морем; направление стока вниз, отсутствие циклов, воспроизводимость,
   порог от density, carve, полный прогон пайплайна (rivers_preview
   не placeholder, hydrology_stats численный, rivers.geojson валидный
   JSON с геометрией).
4. Не выдумывай результаты запуска.

========================
ПОСЛЕ ЗАВЕРШЕНИЯ
========================

Обнови PROJECT_STATE.md (итог, файлы, формулы, упрощения плато,
что сознательно не реализовано) и docs/prompts/00_INDEX.md. Выведи
краткий отчёт. ОСТАНОВИСЬ.
