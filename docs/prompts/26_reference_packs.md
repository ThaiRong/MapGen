# ПРОМТ: ИТЕРАЦИЯ 26 — РЕФЕРЕНС-ПАКИ: РЕЕСТР, БИБЛИОТЕКА, СКАЧИВАНИЕ, STYLE-REFERENCE В AI

========================
КОНТЕКСТ
========================

Проект C:\Users\WinBug\MapGen — локальный офлайн-генератор карт для
НРИ (Tauri 2 + React + TypeScript + Vite + Canvas 2D + Zustand).
Итерации 1–25 и фиксы F1–F7 выполнены, MVP по ТЗ §20 принят
(docs/ACCEPTANCE_MVP.md). Перед работой прочитай
docs/PROJECT_BRIEF.md, PROJECT_STATE.md, docs/ACCEPTANCE_MVP.md,
docs/prompts/23_ai_stylization.md и 25_settlements.md.

Направление «источники/референсы» (ТЗ §12). Пользовательская идея:
пункт «Референсы» с выбором пакетов, скачиванием по явной команде
(не перегружая приложение) и добавлением своих паков папкой или
ссылкой. В итерации 26 делаем МЕНЕДЖЕР РЕФЕРЕНС-ПАКОВ и одного
потребителя — style-reference для AI-стилизации. Structure-паки
(правдоподобие рельефа по Natural Earth) и реальный гео-режим —
следующие итерации, здесь только регистрация.

Уже есть и переиспользуется:
- библиотека профилей ~/.mapgen/profiles с index.json, пересборкой
  индекса и атомарной записью (src-tauri/src/commands.rs) — прямой
  архитектурный шаблон для ~/.mapgen/references;
- PipelineHooks с инъекцией платформенных операций (encodePng,
  aiProvider) — ядро остаётся чистым и офлайн;
- AI-слой: ProviderCapabilities.styleReference, AIRequest с
  изображениями, MockProvider (styleReference: true),
  LocalHTTPProvider (styleReference: false — честное предупреждение);
- provenance.json по белому списку (ит.18) — сюда пишем использованные
  паки с лицензией/attribution (ТЗ §12, §18);
- tauri-plugin-dialog — диалог выбора папки уже доступен.

Принципы, которые нельзя ломать:
- runtime-генерация полностью офлайн; сеть — ТОЛЬКО явное действие
  «скачать пак» по кнопке пользователя, через Rust-команду с
  allowlist хостов (ТЗ §12, §18: SSRF-защита); из вебвью не качать
  (CORS);
- детерминизм по seed: референсы влияют только на AI-стилизацию
  (её воспроизводимость и так зависит от провайдера); mock-провайдер
  обязан применять style-изображения детерминированно;
- ядро — чистые функции, тестируемые в Node; никаких fetch/fs в
  src/core — только инъекции;
- никаких произвольных URL: только allowlist хостов (расширяемая
  константа в ядре), произвольный URL пользователя отклоняется с
  понятной ошибкой (ТЗ §3.3, §12);
- лицензия пака — обязательное поле манифеста; пустая лицензия —
  видимое предупреждение «лицензия не указана» (ТЗ §18);
- итерации 1–25 не ломать, смоук-тест остаётся зелёным;
- интерфейс на русском.

========================
ЗАДАЧА
========================

1. Модуль src/core/pregen/sources.ts — чистые функции, без сети и fs.

- SOURCES_ALGO_VERSION = "26.1".
- ReferencePackKind = "style" | "structure".
- ReferencePackManifest: { id, name, version, kind, licenseNote,
  attribution, homepage, files: string[], source: { type: "builtin"
  | "folder" | "download", url?: string, downloadedAt?: string },
  sizeHintBytes?: number | null }.
- validatePackManifest(raw): строгая валидация (id — [a-z0-9-],
  version обязательна, kind из перечисления, files непустой для
  style-паков), ошибки человекочитаемые.
- BUILTIN_REFERENCE_PACKS — ВШИТЫЙ базовый список (метаданные, без
  данных; скачиваются по кнопке):
  a. id "naturalearth-physical-10m", kind "structure": береговые
     линии/реки/озёра Natural Earth 1:10m, homepage
     https://www.naturalearthdata.com/downloads/10m-physical-vectors/,
     url https://naturalearth.s3.amazonaws.com/10m_physical/
     ne_10m_coastline.zip, лицензия public domain; пометка
     «применение — итерация 27»;
  b. id "naturalearth2-raster-10m", kind "style": растр Natural
     Earth II (шейдед-рельеф как образец фактуры), homepage
     https://www.naturalearthdata.com/downloads/10m-raster-data/
     10m-natural-earth-2/, url https://naturalearth.s3.amazonaws.com/
     10m_raster/NE2_LR_LC_SR_W.zip, лицензия public domain.
  (URL — официальные пакеты; доступность не гарантируется, ошибка
  скачивания честно показывается пользователю. Тесты сеть НЕ трогают.)
- ALLOWED_DOWNLOAD_HOSTS: ["www.naturalearthdata.com",
  "naturalearth.s3.amazonaws.com"] — константа, расширение только
  правкой кода с обоснованием; isDownloadUrlAllowed(url): парсинг
  URL, строго https, хост строго из списка (без поддоменных трюков
  вида evil-naturalearth.s3.amazonaws.com.evil.com).
- buildCacheKey(manifest): источник + id + version + версия адаптера
  (ТЗ §12: ключ кэша включает источник, параметры, версию адаптера
  и версию данных).
- mergePackRegistry(installed: ReferencePackManifest[]):
  объединение встроенного списка и установленных; статус пака:
  "builtin-not-downloaded" | "installed" | "installed-builtin".
- referencesToProvenance(packs, usedFiles): блок для provenance.json —
  [{ id, name, version, kind, licenseNote, attribution, filesUsed }]
  БЕЗ путей и без секретов.
- Стиль-изображения пака: files с расширениями .png/.jpg/.jpeg —
  styleImageFiles(manifest); structure-файлы (.zip/.shp/.geojson) в
  итерации 26 НЕ применяются (честная пометка).

2. Спека (types.ts + validate.ts):

- ReferencesSettings { stylePackIds: string[] } (максимум 8 паков,
  id по формату манифеста); MapSpec.references, дефолт
  { stylePackIds: [] } — старые проекты без блока валидны.
- Неизвестные id паков — НЕ ошибка валидации спеки (реестр живёт на
  машине пользователя): предупреждение на этапе AI «пак не найден,
  пропущен».

3. AI (ai.ts):

- AIRequest.styleReferenceImages?: (AiImage & { name: string;
  packId: string })[] — передаётся ТОЛЬКО если
  capabilities.styleReference; иначе честное предупреждение
  «провайдер не поддерживает стилевой референс, изображения не
  переданы» (у LocalHTTPProvider styleReference: false — поведение
  зафиксируй тестом).
- MockProvider: детерминированное применение — средний цвет каждого
  style-изображения (выборка с шагом, без полного прохода ради
  скорости) влияет на тональную модуляцию текстуры; одинаковые
  изображения + seed → побайтово тот же результат; разные — другой.
  metadata статьи: appliedStyleRefs: [{ packId, name }].

4. Pipeline (pipeline.ts + artifacts.ts):

- PipelineHooks.loadStyleReference?: (packIds: string[]) =>
  Promise<{ images: (AiImage & { name: string; packId: string })[];
  warnings: string[] }> — инъекция из UI; отсутствие хука при
  непустом stylePackIds → предупреждение «загрузчик референсов не
  подключён, style-референсы пропущены», генерация продолжается.
- Этап ai_stylization: при spec.references.stylePackIds непустом —
  загрузить, предупреждения в версию, передать в AIRequest.
- provenance.json: блок references (через referencesToProvenance) —
  только фактически использованные паки; ai_result.json:
  appliedStyleRefs из metadata провайдера.

5. Tauri (src-tauri/src/commands.rs + main.rs, Cargo.toml):

- Папка данных: ~/.mapgen/references/<packId>/ (manifest.json +
  файлы), атомарная запись как у профилей; команды:
  - reference_list() -> установленные паки (скан папки, битый
    manifest.json помечается, не роняет список);
  - reference_import_folder(path) -> копирование папки (рекурсивно,
    без следования по симлинкам за пределы), id из manifest.json
    папки или генерация из имени папки (тогда лицензия пустая —
    предупреждение в ответе); отказ при конфликте id без флага
    overwrite;
  - reference_download(url, packId?) -> ТОЛЬКО https + хост из
    allowlist (проверка на Rust-стороне тоже, не доверяем JS);
    таймаут 60 с, лимит 500 МБ (ТЗ §12 max_download_mb), запись во
    временный файл → переименование; .zip распаковывается в папку
    пакта (crate zip); manifest.json создаётся из встроенного
    описания, если packId — встроенный, иначе черновой с пустой
    лицензией;
  - reference_delete(id), reference_read_image(packId, fileName) ->
    base64 (только .png/.jpg/.jpeg, защита от path traversal —
    fileName без слешей/..).
- Cargo.toml: ureq (rustls, без native-tls) и zip — зафиксируй
  версии в коммите. Сеть нужна только на машине разработки при
  сборке и у пользователя только по кнопке «Скачать».
- storage/tauri.ts: обёртки invoke; UI-хук loadStyleReference:
  читает включённые style-паки → reference_read_image → decodePng
  (существующий canvas-декодер) → AiImage.

6. UI (новый src/components/ReferencesPanel.tsx + PregenPanel):

- Сворачиваемая секция «Референсы» в панели прегенерации:
  список паков из mergePackRegistry (встроенные помечены
  «встроенный», статусы «не скачан»/«установлен»), чекбокс
  «стилевой референс» (только kind=style → spec.references.
  stylePackIds), лицензия/attribution, кнопки «Скачать» (только
  с url; перед первым скачиванием — confirm «данные будут
  скачаны из сети»), «Добавить папку…», «Добавить по ссылке…»
  (поле URL + ошибка allowlist), «Удалить» (только установленные),
  предупреждение «лицензия не указана» при пустой licenseNote.
- Паки kind=structure: чекбокс недоступен, подпись «применение —
  следующая итерация».

7. Тесты (scripts/core-smoke.ts, блок 76.x):

- validatePackManifest: валидный/битые манифесты; формат id.
- isDownloadUrlAllowed: разрешённые хосты, http→отказ, подмена
  хоста → отказ, URL с credentials → отказ.
- buildCacheKey стабилен и зависит от version/SOURCES_ALGO_VERSION.
- mergePackRegistry: встроенный не скачан / установленный
  встроенный / пользовательский.
- MockProvider + styleReferenceImages: детерминизм (те же
  изображения+seed → тот же rgba), влияние (другие изображения →
  другой результат), metadata.appliedStyleRefs.
- LocalHTTPProvider + styleReferenceImages → ошибка валидации или
  предупреждение согласно выбранному поведению (зафиксируй).
- Полный прогон runMock с фейковым hooks.loadStyleReference:
  изображения дошли до провайдера; provenance.references содержит
  packId/version/licenseNote; предупреждение при непустом
  stylePackIds без хука; пустой stylePackIds → блок references
  отсутствует/null и поведение итераций 23–25 побайтово сохранено.
- Старые тесты не трогать, кроме осознанных обновлений дефолтов.

========================
ПРОВЕРКИ И ОГРАНИЧЕНИЯ
========================

1. npm run build (tsc + vite) — чисто.
2. npm run test:core — все проверки зелёные, итоговое число зафиксируй.
3. cargo check с CARGO_TARGET_DIR=%LOCALAPPDATA%\Temp\mapgen-target
   (src-tauri меняется; при os error 32 см. 00_INDEX.md).
4. Обнови PROJECT_STATE.md (итог, файлы, упрощения, проверки) и
   docs/prompts/00_INDEX.md (строка 26, статусный блок).
5. Сознательно НЕ реализуется: structure-паки как данные для
   генерации (ит.27), распаковка не-zip, стриминг без скачивания,
   редактирование манифеста в UI, ExternalHTTPProvider, реальный
   гео-режим.
6. Реальную сеть в тестах не использовать — только фикстуры/фейки
   (ТЗ §19).
