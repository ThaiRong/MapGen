# ПРОМТ: ИТЕРАЦИЯ 23 — AI: PROMPTBUILDER, ПРОВАЙДЕРЫ, КОМПОЗИТИНГ

========================
КОНТЕКСТ
========================

Проект C:\Users\WinBug\MapGen — локальный офлайн-генератор карт для
НРИ (Tauri 2 + React + TypeScript + Vite + Canvas 2D + Zustand).
Итерации 1–22 и фиксы F1–F7 выполнены. Перед работой прочитай
docs/PROJECT_BRIEF.md, PROJECT_STATE.md, docs/ТЗ_генератор_карт.md
(разделы 13 — генератор промптов, 14 — AI-провайдеры, 15 —
композитинг, 16), docs/LOCAL_IMAGE_MODEL.md и
docs/prompts/21_hydrology.md, 22_cartographic_renderer.md.

Текущее состояние пайплайна (src/core/pregen/):
- terrain (ит.20) → DEM; hydrology (ит.21) → реки, carve;
  rendering (ит.22) → base_map.png + слои (hillshade/hypsometry/
  forest/water.png, contours.geojson, render_stats.json);
- ai_stylization и compositing — ЧЕСТНЫЕ заглушки (STUB_WARNING);
  final_map.png — копия base с note «AI не применялся (итерация 23)».
- MapSpec.ai: { enabled: boolean, provider: "mock"|"local"|"external",
  strength: 0..1, useControlImages: boolean }.
- Существует src/core/imagemodel/sdwebui.ts — адаптер локального
  сервера A1111 (txt2img) для подложек итераций 11/17: HTTP строго
  127.0.0.1/localhost, fetch инъецируем, таймауты. Это образец
  дисциплины для LocalHTTPProvider (НЕ переиспользуй его напрямую —
  там другая задача и другой эндпоинт).

Принципы, которые нельзя ломать:
- полный офлайн; сеть — только 127.0.0.1/localhost и только при
  явном enabled=true; ядро НЕ делает fetch само — вызов провайдера
  инъецируется через hooks (тесты подставляют mock/fake);
- детерминизм: одинаковый seed/параметры/входные RGBA = тот же
  результат побайтово (MockProvider детерминирован);
- геометрия остаётся детерминированной: AI — только текстура/
  стилизация (ТЗ §1). AI не имеет права изменять воду, береговую
  линию, реки, горизонтали, подписи, рамку (ТЗ §15);
- итерации 1–22 не ломать, смоук-тест остаётся зелёным;
- интерфейс на русском.

========================
ЗАДАЧА
========================

Заменить заглушки ai_stylization и compositing на настоящую
управляемую стилизацию с безопасной деградацией (ТЗ §13–15).

1. Модуль src/core/pregen/ai.ts — чистые функции и типы.

Константа AI_ALGO_VERSION = "23.1".

Типы (ТЗ §14):
- ProviderCapabilities: { imageToImage, controlImages, styleReference,
  seedSupport, negativePrompt, minSize, maxSize } (boolean/number).
- AIRequest: { prompt, negativePrompt?, seed, width, height,
  strength, controlImages?: { name, rgba, width, height }[] }.
- AIResult: { rgba, width, height, metadata: Record<string,unknown>,
  warnings: string[] }.
- Интерфейс AIProvider: capabilities(), validate(request),
  generate(request). Ошибки — AiError с понятным русским текстом.

PromptBuilder (ТЗ §13): buildPrompt(spec, terrainStats, hydroStats?)
— детерминированный английский текст из валидированного MapSpec:
современная топографическая стилистика; тип рельефа и расчленённость
(из relief/stats); доли гор/равнин/леса/воды ПО МАСКАМ (округлённые
проценты, без ложной точности); палитра; требование сохранить
управляющую геометрию (береговая линия, водные маски, сток, хребты);
«только текстура»: no text, no labels, no numbers, no legend,
no scale bar, no logos, no fantasy ornaments, no frame; назначение —
подложка для композитинга. Промпт НЕ содержит: ключи, пути, URL,
stack traces, просьбы рисовать подписи/числа, противоречий
(«сохрани геометрию» vs «измени композицию»), неподтверждённых
характеристик. buildNegativePrompt() — отдельно, формируется ТОЛЬКО
если capabilities.negativePrompt (иначе — предупреждение, промпт без
него; ТЗ §13). max_elevation_m в промпт как число-надпись не
передавать (можно «mountainous relief up to high alpine elevations» —
без цифр).

MockProvider (ТЗ §14, обязателен для offline MVP): НЕ «вернуть
пустую картинку», а детерминированная стилизация базовой карты без
модели: seeded низкочастотная модуляция яркости/тонального сдвига
(fBm из noise.ts, hashSeed от seed версии), имитация «текстуры».
Capabilities: всё поддерживает (это эталон тестов). Metadata:
{ provider: "mock", model: null }.

LocalHTTPProvider: img2img-совместимый эндпоинт (/sdapi/v1/img2img)
по образцу sdwebui.ts: адрес строго 127.0.0.1/localhost (иначе
AiError), fetch инъецируется, таймаут (10 мин на CPU), seed,
strength → denoising_strength; controlImages передаются ТОЛЬКО если
capabilities.controlImages (иначе предупреждение «управляющие
изображения не переданы» — честно, ТЗ §14). Размер результата не
совпал → AiError ИЛИ явный ресемпл с предупреждением (выбери ошибку
— честнее). Тело ответа без секретов в metadata.

ExternalHTTPProvider — НЕ реализовывать (ТЗ §14: только под выбранный
сервис, без выдумывания универсального API). При provider="external"
— понятная ошибка валидации «внешний провайдер не выбран», задание
не падает: предупреждение версии, final = base.

2. Композитинг (ТЗ §15) — функция в ai.ts:

compositeAiTexture(baseRgba, aiRgba, waterMask, w, h, strength,
 overlays) → { rgba, stats }.
- проверка размеров и длины буфера (несовпадение → AiError);
- смешивание ТОЛЬКО в разрешённых масках: пиксели воды и береговой
  линии (вода + соседство с водой, как waterRgba ит.22) — побайтово
  из base; сила ограничена strength (0..1), по суше;
- после смешивания ПОВТОРНО детерминированные слои: горизонтали,
  подписи, реки, рамка/линейка/стрелка. Для этого в renderer.ts
  выдели шаги «горизонтали + подписи + реки + оформление» в
  экспортируемую функцию drawDeterministicOverlays(...) и переиспользуй
  её в renderBaseMap — поведение renderBaseMap побайтово НЕ меняется
  (тесты ит.22 зелёные);
- НЕ применять OCR и не просить AI рисовать подписи (ТЗ §15);
- возвращаемый stats: { applied: boolean, strength, maskedPixels,
  blendedPixels, provider, warnings }.

3. Pipeline (pipeline.ts):

- runAiStage(): если !spec.ai.enabled — этап пропускается (как сейчас).
  Иначе: prompt = buildPrompt(...) → артефакт prompt.txt; провайдер:
  "mock" → MockProvider (ядро), "local"/"external" → hooks.aiProvider
  (инъекция из UI-слоя; отсутствует → предупреждение «провайдер
  недоступен», AI пропущен, final = base). Вызов generate; ошибка/
  таймаут/отказ → предупреждение версии «AI не применён: <причина>»,
  базовая карта НЕ уничтожается (ТЗ §14). Успех → локальная переменная
  aiResult + артефакты ai_texture.png (через encodePng) и ai_result.json
  (metadata без секретов, без base64-картинки).
- runCompositingStage(): aiResult есть → compositeAiTexture →
  final_map.png из результата + артефакт composite_stats.json;
  aiResult нет → final_map.png = копия base (note честный: «AI не
  применялся»), composite_stats.json { applied:false }.
- STUB_WARNING: убрать ai_stylization и compositing — заглушек в
  пайплайне больше нет; старый тест ит.18 про «осталась только
  Компоновка» обнови честно.
- buildStatsJson (artifacts.ts): блок ai { enabled, provider,
  applied, strength, warnings } (null если AI выключен);
  stages.ai_stylization/compositing = "23.1"; PREGEN_VERSION = "23.1".
- hooks: PipelineHooks.aiProvider?: AIProvider — ядро не знает о fetch.

4. UI (PregenPanel.tsx, минимально):

- В карточке версии: если AI применён — под «Итоговой картой» строка
  «AI-стилизация: применена (провайдер, сила N.NN)»; если запрошена,
  но отказала — текст предупреждения (уже выводится в warnings);
  если выключена — ничего нового.
- Кнопка «Показать AI-текстуру» не нужна; ai_texture.png в списке
  артефактов достаточно (превью как у rivers — опционально).
- Провайдер "local" в UI: hooks.aiProvider пока НЕ подключай из
  store (это отдельная итерация по интеграции с сервером); при
  выбранном "local" без хука пайплайн честно предупреждает и отдаёт
  base. Настройки ai.* в панели уже есть — не расширяй.

5. Проверки (scripts/core-smoke.ts, блок ит.23):

- Промпт детерминирован (два вызова — тот же текст); содержит
  «no text», «preserve», «texture»; НЕ содержит "http", "C:\\",
  "api_key", цифр высоты (max_elevation_m как число отсутствует).
- negativePrompt: capabilities.negativePrompt=false → промпт без
  negative + предупреждение; true → negative есть.
- MockProvider: детерминизм побайтово; результат отличается от входа
  на суше и совпадает на воде (после композитинга).
- Валидация: size mismatch в compositeAiTexture → AiError; старая
  вода побайтово сохранена (включая береговую линию); strength=0 →
  final == base; strength>0 → final отличается только по суше.
- drawDeterministicOverlays: renderBaseMap после рефакторинга даёт
  тот же RGBA, что раньше (сравнить с сохранённым эталоном из
  фиксированного seed — вычислить один раз и зафиксировать сигнатуру
  в тесте; либо сравнить вызов «до рефакторинга»-логикой в тесте).
- Отказ провайдера (generate бросает) → версия завершается
  succeeded_with_warnings, final_map.png == base побайтово,
  предупреждение «AI не применён».
- Полный прогон runMock с ai.enabled=true (mock): артефакты
  prompt.txt, ai_texture.png (не placeholder), ai_result.json,
  composite_stats.json {applied:true}; итоговый stats.json содержит
  блок ai; предупреждений-заглушек в пайплайне больше нет.
- ai.enabled=false: final_map.png == base_map.png побайтово.

6. Обязательные проверки после реализации:
- npm run build (tsc + vite build) — чисто;
- npm run test:core — все тесты зелёные (ит.1–22 не сломаны);
- cargo check не запускать (src-tauri не трогаем);
- обнови PROJECT_STATE.md (итог, формулы, упрощения, что НЕ
  реализовано) и docs/prompts/00_INDEX.md (статусы, дата);
- отдельные коммиты: промт (этот файл) — до реализации; реализация —
  после зелёных проверок.

========================
ЧТО НЕ ДЕЛАТЬ
========================

- ExternalHTTPProvider, реальные вызовы внешних сервисов.
- Подключение hooks.aiProvider из UI-store (отдельная итерация).
- OCR, распознавание псевдотекста, подписи через AI.
- Изменение геометрии воды/рек/горизонталей после AI.
- Легенда карты (по-прежнему не реализована, итерация 24+).
- Экспорт GeoTIFF (итерация 24).
- Любые сетевые вызовы из ядра и из тестов.

========================
ФОРМАТ ОТВЕТА
========================

1. Что реализовано (ядро / pipeline / UI).
2. Как устроены PromptBuilder, провайдеры и композитинг.
3. Как проверялось (числа тестов, build).
4. Что сознательно НЕ реализовано.
5. Одно предложение следующего шага.
