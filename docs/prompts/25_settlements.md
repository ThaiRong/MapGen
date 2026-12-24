# ПРОМТ: ИТЕРАЦИЯ 25 — ПОСЕЛЕНИЯ: ДЕТЕРМИНИРОВАННОЕ РАЗМЕЩЕНИЕ, ГРАДАЦИЯ РАЗМЕРОВ

========================
КОНТЕКСТ
========================

Проект C:\Users\WinBug\MapGen — локальный офлайн-генератор карт для
НРИ (Tauri 2 + React + TypeScript + Vite + Canvas 2D + Zustand).
Итерации 1–24 и фиксы F1–F7 выполнены, MVP по ТЗ §20 принят
(docs/ACCEPTANCE_MVP.md). Перед работой прочитай
docs/PROJECT_BRIEF.md, PROJECT_STATE.md, docs/ACCEPTANCE_MVP.md и
docs/prompts/23_ai_stylization.md, 24_export_geotiff_acceptance.md.

Единственный осознанно нереализованный пункт направления MapForge —
ПОСЕЛЕНИЯ. Спека уже есть и валидируется (MapSpec.settlements,
src/core/pregen/types.ts):
- count (0..PREGEN_LIMITS.maxSettlements);
- minSize/maxSize 1..10 (1 — деревня ~10 домов, 10 — мегаполис);
- placement: { nearWater, nearRivers, minDistanceKm };
- namesEnabled — генерация названий ПОЗЖЕ, по умолчанию выключена
  (нейтральные имена не нужны: подписи не рисуются).

Есть всё необходимое для размещения: terrain (DEM, waterMask,
cellSizeKm, stats), hydrology (riverMask), renderer с композицией
слоёв и drawDeterministicOverlays для повторного нанесения после AI.

Принципы, которые нельзя ломать:
- полный офлайн, никаких сети и зависимостей;
- детерминизм побайтово по seed (никаких Math.random/Date.now в ядре);
- ядро — чистые функции, тестируемые в Node;
- сеттинг-агностичность: поселение — нейтральный символ + размер,
  никаких слов «город», «деревня» в ядре (это градация size 1..10;
  слова допустимы только в UI-подписях спеки, уже существующих);
- итерации 1–24 не ломать, смоук-тест остаётся зелёным;
- интерфейс на русском.

========================
ЗАДАЧА
========================

1. Модуль src/core/pregen/settlements.ts — чистые функции.

- SETTLEMENTS_ALGO_VERSION = "25.1".
- placeSettlements(spec: MapSpec, terrain: DemResult,
  hydrology: HydrologyResult | null, seed: string):
  { points: SettlementPoint[]; stats: SettlementStats }.
- SettlementPoint: { x, y (ячейки), size (1..10), distToWaterKm,
  distToRiverKm }.
- Алгоритм (детерминированный, seed версии через hashSeed):
  a. Кандидаты — ячейки СУШИ с допустимым уклоном: уклон по
     центральным разностям DEM (физический cellM), отсев круче
     порога из стиля/константы модуля (задокументируй число,
     например 0.35); вода исключена всегда.
  b. Очередность кандидатов — детерминированное перемешивание
     (mulberry32 от hashSeed(seed + ":settlements")).
  c. Скоринг кандидата: базовый балл + бонусы за близость к воде
     (если placement.nearWater) и к реке (если placement.nearRivers)
     в радиусе нескольких ячеек (радиус — константа модуля, в км);
     без флагов бонусы нулевые. distToWaterKm/distToRiverKm считай
     приближённо (поиск в квадратном окне, задокументируй).
  d. Жадный отбор по убыванию скоринга с соблюдением
     placement.minDistanceKm (физическое расстояние через cellSizeKm);
     набрать до count или сколько получилось (честное предупреждение
     в stats, если меньше count).
  e. size: детерминированная градация minSize..maxSize, крупные
     размеры реже (примитивное распределение от хэша точки,
     задокументируй формулу).
- SettlementStats: { algoVersion, requested, placed, rejectedBySlope,
  rejectedByDistance, avgDistToWaterKm, avgDistToRiverKm }.
- settlementsToGeoJson(points, cellSizeKm): FeatureCollection Point,
  properties { id, size } — координаты в км от края территории
  (как rivers/contours).

2. Отрисовка (renderer.ts):

- В MODERN_TOPOGRAPHIC_STYLE добавь settlementColor (нейтральный
  тёмный) и settlementMaxRadiusPx (например 8).
- drawSettlements(rgba, w, h, points): закрашенный квадрат с бордюром,
  полусторона ≈ 1 + size/10 × settlementMaxRadiusPx / 2 (1..10 →
  видимо различимые размеры; мелкие — точка 2–3 px). Детерминировано.
- Вызов в drawDeterministicOverlays (новая опция settlements:
  SettlementPoint[] | null) ПОСЛЕ рек и ПЕРЕД оформлением — тогда
  поселения наносятся повторно поверх AI-текстуры при композитинге
  (ТЗ §15). Строка в легенде НЕ нужна (нейтральный символ).
- renderBaseMap получает необязательный параметр settlements (по
  умолчанию null — поведение итераций 22–24 побайтово сохраняется
  при отсутствии поселений; count=0 → отсутствие).

3. Pipeline (pipeline.ts):

- В runRenderingStage: const settlements = placeSettlements(...);
  передать в renderBaseMap; локальная переменная для композитинга.
- Артефакты: settlements.geojson (всегда, даже при 0 точек —
  пустой FeatureCollection), settlements_stats.json.
- buildStatsJson: блок settlements (requested/placed/avgDist*)
  или null при count=0; stages.settlements = "25.1";
  PREGEN_VERSION = "25.1".
- Предупреждение версии, если placed < requested («размещено N из M:
  ограничения размещения»).

4. UI (PregenPanel.tsx, минимально):

- В подписи итоговой карты: «поселений: N (из M)» из
  settlements_stats.json (мягкий парсер по образцу readRenderStats).

5. ACCEPTANCE_MVP.md:

- Убери поселения из списка «осознанно не реализовано», отметь в
  критериях/примечании, что реализовано итерацией 25.

6. Проверки (scripts/core-smoke.ts, блок ит.25):

- Детерминизм: два вызова placeSettlements — идентичные points.
- Все точки на суше (waterMask == 0) и в пределах сетки.
- minDistanceKm соблюдается (попарные расстояния ≥ min − допуск
  округления ячейки).
- nearRivers: средняя distToRiverKm с флагом ≤ без флага (на
  фиксированном seed с реками).
- size в пределах [minSize, maxSize]; count=0 → пустой результат без
  ошибок; placed ≤ requested.
- drawSettlements: рисует пиксели; size=10 заметно крупнее size=1
  (число изменённых пикселей больше).
- Полный прогон runMock: settlements.geojson валидный
  FeatureCollection (длина features == placed), settlements_stats.json
  численный, блок settlements в итоговом stats.json; count=0 → блок
  null и пустой geojson.
- Идемпотентность drawDeterministicOverlays с поселениями сохранена.

7. Обязательные проверки после реализации:
- npm run build; npm run test:core — зелёные;
- cargo check не запускать;
- обнови PROJECT_STATE.md и docs/prompts/00_INDEX.md (статусы, дата);
- отдельные коммиты: промт (этот файл) — до реализации; реализация —
  после зелёных проверок; push в origin.

========================
ЧТО НЕ ДЕЛАТЬ
========================

- Генератор названий поселений (namesEnabled остаётся выключенным;
  подписи не рисуются).
- Дороги между поселениями, зоны влияния, атрибуты населения.
- Новый этап пайплайна (размещение — часть rendering).
- Строку поселений в растровой легенде.

========================
ФОРМАТ ОТВЕТА
========================

1. Что реализовано (ядро / pipeline / UI).
2. Алгоритм размещения и скоринг.
3. Как проверялось (числа тестов, build).
4. Что сознательно НЕ реализовано.
5. Одно предложение следующего шага.
