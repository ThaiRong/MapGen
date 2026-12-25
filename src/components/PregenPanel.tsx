/**
 * Панель прегенерации (итерации 18–20, направление MapForge): форма
 * MapSpec по группам, запуск/отмена задания, прогресс, версии
 * генераций. Итерация 20: предпросмотр DEM в завершённой версии и
 * установка его подложкой активной карты («Показать на карте»).
 * Редактор схемы — итерация 19. AI выключен по умолчанию.
 * Интерфейс на русском.
 */

import { useState } from "react";
import { aspectMismatch, defaultMapSpec } from "../core/pregen/validate";
import { createCustomBiome, defaultBiomes } from "../core/pregen/biomesData";
import { isTerminalStatus } from "../core/pregen/persist";
import type { ArtifactMeta, GenerationVersion, MapSpec } from "../core/pregen/types";
import type { DemStats } from "../core/pregen/terrain";
import type { HydrologyStats } from "../core/pregen/hydrology";
import type { RenderResult } from "../core/pregen/renderer";
import { useAppStore } from "../state/store";
import SketchEditor from "./SketchEditor";
import ReferencesPanel from "./ReferencesPanel";

/** Подпись размера поселения (градация 1..10). */
function settlementSizeLabel(size: number): string {
  const labels: Record<number, string> = {
    1: "1 — деревня (~10 домов)",
    2: "2 — село",
    3: "3 — посёлок",
    4: "4 — маленький город",
    5: "5 — город",
    6: "6 — крупный город",
    7: "7 — очень крупный город",
    8: "8 — столица региона",
    9: "9 — метрополис",
    10: "10 — мегаполис",
  };
  return labels[size] ?? String(size);
}

export default function PregenPanel() {
  const spec = useAppStore((s) => s.project.pregen?.spec) ?? defaultMapSpec();
  const setSpec = useAppStore((s) => s.setPregenSpec);
  const versions = useAppStore((s) => s.project.pregen?.versions) ?? [];
  const activeJobId = useAppStore((s) => s.pregenActiveJobId);
  const error = useAppStore((s) => s.pregenError);
  const start = useAppStore((s) => s.startPregenGeneration);
  const cancel = useAppStore((s) => s.cancelPregenGeneration);
  const repeat = useAppStore((s) => s.repeatPregenVersion);
  const contents = useAppStore((s) => s.project.pregen?.contents) ?? {};

  /** Итерация 20: предпросмотр DEM подложкой активной карты. */
  const showOnMap = (v: GenerationVersion): void => {
    const s = useAppStore.getState();
    const mapId = s.activeMapId;
    const map = s.project.maps[mapId];
    if (!map) return;
    const art = v.artifacts.find((a) => a.name === "dem_preview.png");
    const dataUrl = art ? s.project.pregen?.contents?.[art.id] : undefined;
    if (!art || !dataUrl || !dataUrl.startsWith("data:image")) return;
    const stats = readTerrainStats(v, s.project.pregen?.contents ?? {});
    const naturalWidth = stats?.width ?? 1024;
    const naturalHeight = stats?.height ?? 1024;
    // Геометрия: сохраняем положение прежней подложки, иначе — по центру вида.
    const worldWidth = map.underlay?.worldWidth ?? 1600;
    const worldHeight = worldWidth * (naturalHeight / Math.max(1, naturalWidth));
    const ts = new Date().toISOString();
    s.setUnderlay(mapId, {
      dataUrl,
      name: `Предпросмотр высот «${v.spec.name}» (${v.seed})`,
      naturalWidth,
      naturalHeight,
      opacity: map.underlay?.opacity ?? 0.7,
      visible: true,
      playerVisible: false,
      x: map.underlay?.x ?? -worldWidth / 2,
      y: map.underlay?.y ?? -worldHeight / 2,
      worldWidth,
      worldHeight,
      createdAt: map.underlay?.createdAt ?? ts,
      updatedAt: ts,
    });
  };

  const patch = (p: Partial<MapSpec>) => setSpec({ ...spec, ...p });
  const activeJob = versions.find((v) => v.id === activeJobId) ?? null;
  const busy = activeJob !== null;

  return (
    <div className="gen-panel">
      <div className="field">
        <label>Название карты</label>
        <input type="text" value={spec.name} onChange={(e) => patch({ name: e.target.value })} />
      </div>
      <div className="field">
        <label>Зерно (пусто — случайное)</label>
        <div style={{ display: "flex", gap: 6 }}>
          <input type="text" value={spec.seed} onChange={(e) => patch({ seed: e.target.value })} />
          <button
            className="mini"
            title="Случайное зерно"
            onClick={() => patch({ seed: `зерно-${Math.floor(Math.random() * 1e9).toString(36)}` })}
          >
            🎲
          </button>
        </div>
      </div>

      <TerritorySection spec={spec} patch={patch} />
      <ElevationSection spec={spec} patch={patch} />
      <ReliefSection spec={spec} patch={patch} />
      <WaterSection spec={spec} patch={patch} />
      <CoverSection spec={spec} patch={patch} />
      <BiomesSection spec={spec} patch={patch} />
      <SettlementsSection spec={spec} patch={patch} />
      <SketchSection spec={spec} patch={patch} />
      <StyleSection spec={spec} patch={patch} />
      <AiSection spec={spec} patch={patch} />
      <Section title="Референсы (ТЗ §12)">
        <ReferencesPanel spec={spec} patch={patch} />
      </Section>

      {error && <div className="hint" style={{ color: "var(--danger, #e06c75)" }}>{error}</div>}
      {spec.output.aspectMode === "error" && aspectMismatch(spec) && (
        <div className="hint">
          Соотношение сторон территории и изображения различается — согласуйте размеры или выберите «вписать».
        </div>
      )}

      <button className="primary" disabled={busy} onClick={() => void start()}>
        {busy ? "Генерация…" : "Создать карту"}
      </button>
      {busy && activeJob && (
        <button onClick={cancel}>Отменить</button>
      )}

      {activeJob && <JobStatusBlock job={activeJob} />}
      <VersionsBlock versions={versions} activeJobId={activeJobId} onRepeat={repeat} contents={contents} onShowOnMap={showOnMap} />
    </div>
  );
}

/** Читает terrain_stats.json версии из содержимого проекта (мягко). */
function readTerrainStats(v: GenerationVersion, contents: Record<string, string>): DemStats | null {
  const art = v.artifacts.find((a) => a.name === "terrain_stats.json");
  const raw = art ? contents[art.id] : undefined;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as DemStats;
    return typeof parsed === "object" && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

/** Читает hydrology_stats.json версии (мягко, итерация 21). */
function readHydrologyStats(v: GenerationVersion, contents: Record<string, string>): HydrologyStats | null {
  const art = v.artifacts.find((a) => a.name === "hydrology_stats.json");
  const raw = art ? contents[art.id] : undefined;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as HydrologyStats;
    return typeof parsed === "object" && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

/** Читает render_stats.json версии (мягко, итерация 22). */
function readRenderStats(v: GenerationVersion, contents: Record<string, string>): RenderResult["stats"] | null {
  const art = v.artifacts.find((a) => a.name === "render_stats.json");
  const raw = art ? contents[art.id] : undefined;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RenderResult["stats"];
    return typeof parsed === "object" && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

/** Читает ai_result.json версии (мягко, итерация 23). */
function readAiResult(
  v: GenerationVersion,
  contents: Record<string, string>,
): { provider: string; metadata: Record<string, unknown>; warnings: string[] } | null {
  const art = v.artifacts.find((a) => a.name === "ai_result.json");
  const raw = art ? contents[art.id] : undefined;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { provider?: unknown; metadata?: unknown; warnings?: unknown };
    return typeof parsed === "object" && parsed !== null
      ? {
          provider: typeof parsed.provider === "string" ? parsed.provider : "unknown",
          metadata: typeof parsed.metadata === "object" && parsed.metadata !== null ? (parsed.metadata as Record<string, unknown>) : {},
          warnings: Array.isArray(parsed.warnings) ? (parsed.warnings as string[]) : [],
        }
      : null;
  } catch {
    return null;
  }
}

/** Читает settlements_stats.json версии (мягко, итерация 25). */
function readSettlementsStats(
  v: GenerationVersion,
  contents: Record<string, string>,
): { requested: number; placed: number } | null {
  const art = v.artifacts.find((a) => a.name === "settlements_stats.json");
  const raw = art ? contents[art.id] : undefined;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { requested?: unknown; placed?: unknown };
    return typeof parsed === "object" && parsed !== null && typeof parsed.requested === "number" && typeof parsed.placed === "number"
      ? { requested: parsed.requested, placed: parsed.placed }
      : null;
  } catch {
    return null;
  }
}

/** Итерация 24: href скачивания артефакта по его содержимому. */
function artifactDownloadHref(a: ArtifactMeta, body: string): string {
  if (body.startsWith("data:")) return body;
  if (a.kind === "binary") return `data:application/octet-stream;base64,${body}`;
  return `data:application/octet-stream;charset=utf-8,${encodeURIComponent(body)}`;
}

/** Итерация 24: человеческий размер файла. */
function formatSize(size: number): string {
  if (size < 1024) return `${size} Б`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} КБ`;
  return `${(size / (1024 * 1024)).toFixed(2)} МБ`;
}

/* ================= Секции формы ================= */

function Slider({
  label,
  value,
  onChange,
  min = 0,
  max = 1,
  step = 0.05,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <div className="field">
      <label>
        {label}: {value}
      </label>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}) {
  return (
    <div className="field">
      <label>
        {label}
        {unit ? `, ${unit}` : ""}
      </label>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details open>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>{title}</summary>
      <div style={{ paddingLeft: 8 }}>{children}</div>
    </details>
  );
}

function TerritorySection({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  const syncOutput = () => {
    // Согласование: подогнать высоту изображения под соотношение территории.
    const ratio = spec.territory.widthKm / spec.territory.heightKm;
    patch({ output: { ...spec.output, heightPx: Math.max(16, Math.round(spec.output.widthPx / ratio)) } });
  };
  return (
    <Section title="Территория и изображение">
      <NumberField label="Ширина территории" unit="км" value={spec.territory.widthKm} min={0.1} onChange={(v) => patch({ territory: { ...spec.territory, widthKm: v } })} />
      <NumberField label="Высота территории" unit="км" value={spec.territory.heightKm} min={0.1} onChange={(v) => patch({ territory: { ...spec.territory, heightKm: v } })} />
      <NumberField label="Ширина изображения" unit="px" value={spec.output.widthPx} min={16} max={8192} onChange={(v) => patch({ output: { ...spec.output, widthPx: v } })} />
      <NumberField label="Высота изображения" unit="px" value={spec.output.heightPx} min={16} max={8192} onChange={(v) => patch({ output: { ...spec.output, heightPx: v } })} />
      <NumberField label="Внутренняя сетка" unit="ячеек макс." value={spec.output.internalGridMax} min={16} max={4096} onChange={(v) => patch({ output: { ...spec.output, internalGridMax: v } })} />
      <div className="field">
        <label>Соотношение сторон</label>
        <select
          className="select"
          value={spec.output.aspectMode}
          onChange={(e) => patch({ output: { ...spec.output, aspectMode: e.target.value === "fit" ? "fit" : "error" } })}
        >
          <option value="error">Ошибка при расхождении</option>
          <option value="fit">Вписать (предупреждение)</option>
        </select>
      </div>
      <button className="mini" onClick={syncOutput}>Согласовать изображение с территорией</button>
    </Section>
  );
}

function ElevationSection({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  return (
    <Section title="Высоты">
      <NumberField label="Максимальная высота" unit="м" value={spec.elevation.maxElevationM} min={1} onChange={(v) => patch({ elevation: { ...spec.elevation, maxElevationM: v } })} />
      <NumberField label="Уровень моря" unit="м" value={spec.elevation.seaLevelM} onChange={(v) => patch({ elevation: { ...spec.elevation, seaLevelM: v } })} />
    </Section>
  );
}

function ReliefSection({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  return (
    <Section title="Рельеф">
      <Slider label="Сила рельефа" value={spec.relief.strength} onChange={(v) => patch({ relief: { ...spec.relief, strength: v } })} />
      <Slider label="Шероховатость" value={spec.relief.roughness} onChange={(v) => patch({ relief: { ...spec.relief, roughness: v } })} />
      <Slider label="Горы ↔ холмы" value={spec.relief.mountainsHillsRatio} onChange={(v) => patch({ relief: { ...spec.relief, mountainsHillsRatio: v } })} />
      <NumberField label="Масштаб гор" unit="км" value={spec.relief.mountainScaleKm} min={0.1} onChange={(v) => patch({ relief: { ...spec.relief, mountainScaleKm: v } })} />
      <NumberField label="Амплитуда равнин" unit="м" value={spec.relief.plainAmplitudeM} min={0} onChange={(v) => patch({ relief: { ...spec.relief, plainAmplitudeM: v } })} />
    </Section>
  );
}

function WaterSection({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  return (
    <Section title="Вода">
      <Slider label="Доля воды" value={spec.water.landWaterRatio} onChange={(v) => patch({ water: { ...spec.water, landWaterRatio: v } })} />
      <Slider label="Доля озёр среди воды" value={spec.water.lakeShare} onChange={(v) => patch({ water: { ...spec.water, lakeShare: v } })} />
      <Slider label="Плотность рек" value={spec.water.riverDensity} onChange={(v) => patch({ water: { ...spec.water, riverDensity: v } })} />
      <label className="field" style={{ display: "flex", gap: 6 }}>
        <input type="checkbox" checked={spec.water.carveChannels} onChange={(e) => patch({ water: { ...spec.water, carveChannels: e.target.checked } })} />
        Прорезать русла
      </label>
      <label className="field" style={{ display: "flex", gap: 6 }}>
        <input type="checkbox" checked={spec.water.allowAllWater} onChange={(e) => patch({ water: { ...spec.water, allowAllWater: e.target.checked } })} />
        Разрешить полностью водную карту
      </label>
    </Section>
  );
}

function CoverSection({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  return (
    <Section title="Покров (вне биомов)">
      <Slider label="Доля леса" value={spec.cover.forestShare} onChange={(v) => patch({ cover: { ...spec.cover, forestShare: v } })} />
      <Slider label="Доля сухих территорий" value={spec.cover.dryShare} onChange={(v) => patch({ cover: { ...spec.cover, dryShare: v } })} />
    </Section>
  );
}

function BiomesSection({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  const [newName, setNewName] = useState("");
  const presets = defaultBiomes();
  const available = [...presets.filter((b) => !spec.biomes.some((s) => s.id === b.id))];
  const toggle = (id: string, on: boolean) => {
    if (on) {
      const preset = presets.find((b) => b.id === id);
      if (preset) patch({ biomes: [...spec.biomes, { ...preset, params: { ...preset.params } }] });
    } else {
      patch({ biomes: spec.biomes.filter((b) => b.id !== id) });
    }
  };
  const setWeight = (id: string, weight: number) => {
    patch({ biomes: spec.biomes.map((b) => (b.id === id ? { ...b, weight } : b)) });
  };
  const addCustom = () => {
    const name = newName.trim();
    if (!name) return;
    patch({ biomes: [...spec.biomes, createCustomBiome(`custom-${spec.biomes.length + 1}-${name}`, name)] });
    setNewName("");
  };
  return (
    <Section title="Биомы (пусто — нейтральный режим)">
      {available.length > 0 && (
        <div className="hint">Доступные предустановленные:</div>
      )}
      {available.map((b) => (
        <label key={b.id} className="field" style={{ display: "flex", gap: 6 }}>
          <input type="checkbox" checked={false} onChange={() => toggle(b.id, true)} />
          {b.name}
        </label>
      ))}
      {spec.biomes.map((b) => (
        <div key={b.id} className="field">
          <label style={{ display: "flex", gap: 6 }}>
            <input type="checkbox" checked onChange={() => toggle(b.id, false)} />
            {b.name} — вес: {b.weight.toFixed(2)}
          </label>
          <input type="range" min={0} max={1} step={0.05} value={b.weight} onChange={(e) => setWeight(b.id, Number(e.target.value))} />
        </div>
      ))}
      <div style={{ display: "flex", gap: 6 }}>
        <input type="text" placeholder="Название кастомного биома" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button className="mini" onClick={addCustom}>Добавить</button>
      </div>
    </Section>
  );
}

function SettlementsSection({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  const s = spec.settlements;
  return (
    <Section title="Населённые пункты">
      <NumberField label="Количество" value={s.count} min={0} max={10000} onChange={(v) => patch({ settlements: { ...s, count: v } })} />
      <div className="field">
        <label>Минимальный размер: {settlementSizeLabel(s.minSize)}</label>
        <input type="range" min={1} max={10} step={1} value={s.minSize} onChange={(e) => patch({ settlements: { ...s, minSize: Number(e.target.value) } })} />
      </div>
      <div className="field">
        <label>Максимальный размер: {settlementSizeLabel(s.maxSize)}</label>
        <input type="range" min={1} max={10} step={1} value={s.maxSize} onChange={(e) => patch({ settlements: { ...s, maxSize: Number(e.target.value) } })} />
      </div>
      <label className="field" style={{ display: "flex", gap: 6 }}>
        <input type="checkbox" checked={s.placement.nearWater} onChange={(e) => patch({ settlements: { ...s, placement: { ...s.placement, nearWater: e.target.checked } } })} />
        У воды
      </label>
      <label className="field" style={{ display: "flex", gap: 6 }}>
        <input type="checkbox" checked={s.placement.nearRivers} onChange={(e) => patch({ settlements: { ...s, placement: { ...s.placement, nearRivers: e.target.checked } } })} />
        У рек
      </label>
      <NumberField label="Минимальное расстояние" unit="км" value={s.placement.minDistanceKm} min={0} onChange={(v) => patch({ settlements: { ...s, placement: { ...s.placement, minDistanceKm: v } } })} />
      <label className="field" style={{ display: "flex", gap: 6 }}>
        <input type="checkbox" checked={s.namesEnabled} onChange={(e) => patch({ settlements: { ...s, namesEnabled: e.target.checked } })} />
        Генерировать названия (позже)
      </label>
    </Section>
  );
}

function SketchSection({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  return (
    <Section title="Схема-набросок">
      <label className="field" style={{ display: "flex", gap: 6 }}>
        <input type="checkbox" checked={spec.sketch.enabled} onChange={(e) => patch({ sketch: { ...spec.sketch, enabled: e.target.checked, source: e.target.checked ? "drawn" : null } })} />
        Использовать грубую схему
      </label>
      {spec.sketch.enabled && <SketchEditor spec={spec} patch={patch} />}
    </Section>
  );
}

function StyleSection({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  const st = spec.style;
  const flag = (key: "showHillshade" | "showHypsometry" | "showForest" | "showLegend" | "showScaleBar" | "showNorthArrow", label: string) => (
    <label key={key} className="field" style={{ display: "flex", gap: 6 }}>
      <input type="checkbox" checked={st[key]} onChange={(e) => patch({ style: { ...st, [key]: e.target.checked } })} />
      {label}
    </label>
  );
  return (
    <Section title="Оформление">
      <div className="field">
        <label>Интервал горизонталей</label>
        <select
          className="select"
          value={st.contourIntervalM === "auto" ? "auto" : String(st.contourIntervalM)}
          onChange={(e) => patch({ style: { ...st, contourIntervalM: e.target.value === "auto" ? "auto" : Number(e.target.value) } })}
        >
          <option value="auto">авто</option>
          {[20, 50, 100, 200, 500].map((v) => (
            <option key={v} value={v}>{v} м</option>
          ))}
        </select>
      </div>
      {flag("showHillshade", "Отмывка рельефа")}
      {flag("showHypsometry", "Гипсометрия")}
      {flag("showForest", "Лес")}
      {flag("showLegend", "Легенда")}
      {flag("showScaleBar", "Масштабная линейка")}
      {flag("showNorthArrow", "Северная стрелка")}
    </Section>
  );
}

function AiSection({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  const ai = spec.ai;
  return (
    <Section title="AI-стилизация (по умолчанию выключена)">
      <label className="field" style={{ display: "flex", gap: 6 }}>
        <input type="checkbox" checked={ai.enabled} onChange={(e) => patch({ ai: { ...ai, enabled: e.target.checked } })} />
        Включить AI
      </label>
      {ai.enabled && (
        <>
          <div className="field">
            <label>Провайдер</label>
            <select className="select" value={ai.provider} onChange={(e) => patch({ ai: { ...ai, provider: e.target.value === "local" ? "local" : e.target.value === "external" ? "external" : "mock" } })}>
              <option value="mock">mock (тест)</option>
              <option value="local">локальный HTTP-сервис</option>
              <option value="external">внешний сервис</option>
            </select>
          </div>
          {ai.provider === "external" && (
            <div className="hint">Внимание: данные покидают локальную машину (подключение — в следующих итерациях).</div>
          )}
          <Slider label="Сила стилизации" value={ai.strength} onChange={(v) => patch({ ai: { ...ai, strength: v } })} />
          <label className="field" style={{ display: "flex", gap: 6 }}>
            <input type="checkbox" checked={ai.useControlImages} onChange={(e) => patch({ ai: { ...ai, useControlImages: e.target.checked } })} />
            Управляющие изображения
          </label>
        </>
      )}
    </Section>
  );
}

/* ================= Статус и версии ================= */

const STAGE_LABELS: Record<string, string> = {
  queued: "В очереди",
  validating: "Проверка параметров",
  terrain: "Рельеф",
  hydrology: "Гидрография",
  rendering: "Рендер",
  ai_stylization: "AI-стилизация",
  compositing: "Компоновка",
  exporting: "Экспорт",
  succeeded: "Готово",
  succeeded_with_warnings: "Готово с предупреждениями",
  failed: "Ошибка",
  cancelled: "Отменено",
};

function JobStatusBlock({ job }: { job: GenerationVersion }) {
  const percent = job.progress.percent;
  return (
    <div className="field">
      <div>
        {STAGE_LABELS[job.progress.status] ?? job.progress.status}
        {percent !== null ? ` — ${percent}%` : ""}
      </div>
      <div style={{ height: 6, background: "var(--border, #444)", borderRadius: 3, overflow: "hidden" }}>
        <div style={{ width: `${percent ?? 0}%`, height: "100%", background: "var(--accent, #61afef)", transition: "width 0.2s" }} />
      </div>
      {job.warnings.length > 0 && (
        <div className="hint">
          {job.warnings.map((w, i) => (
            <div key={i}>⚠ {w}</div>
          ))}
        </div>
      )}
    </div>
  );
}

function VersionsBlock({
  versions,
  activeJobId,
  onRepeat,
  contents,
  onShowOnMap,
}: {
  versions: GenerationVersion[];
  activeJobId: string | null;
  onRepeat: (id: string) => void;
  contents: Record<string, string>;
  onShowOnMap: (v: GenerationVersion) => void;
}) {
  if (versions.length === 0) return null;
  const ordered = [...versions].reverse();
  return (
    <Section title={`Версии генераций (${versions.length})`}>
      {ordered.map((v) => {
        const previewArt = v.artifacts.find((a) => a.name === "dem_preview.png");
        const previewUrl = previewArt ? contents[previewArt.id] : undefined;
        const isRealPreview = typeof previewUrl === "string" && previewUrl.startsWith("data:image");
        const stats = readTerrainStats(v, contents);
        const riversArt = v.artifacts.find((a) => a.name === "rivers_preview.png");
        const riversUrl = riversArt ? contents[riversArt.id] : undefined;
        const isRealRivers = typeof riversUrl === "string" && riversUrl.startsWith("data:image");
        const hydro = readHydrologyStats(v, contents);
        const finalArt = v.artifacts.find((a) => a.name === "final_map.png");
        const finalUrl = finalArt ? contents[finalArt.id] : undefined;
        const isRealFinal = typeof finalUrl === "string" && finalUrl.startsWith("data:image");
        const render = readRenderStats(v, contents);
        const aiResult = readAiResult(v, contents);
        const settlements = readSettlementsStats(v, contents);
        return (
          <div key={v.id} className="field" style={{ borderTop: "1px solid var(--border, #444)", paddingTop: 4 }}>
            <div>
              <strong>{v.spec.name}</strong> · зерно: {v.seed}
            </div>
            <div className="hint">
              {STAGE_LABELS[v.progress.status] ?? v.progress.status}
              {v.interrupted ? " (прервано перезапуском)" : ""} · артефактов: {v.artifacts.length}
              {v.warnings.length > 0 ? ` · предупреждений: ${v.warnings.length}` : ""}
            </div>
            {v.error && <div className="hint" style={{ color: "var(--danger, #e06c75)" }}>{v.error}</div>}
            {isRealFinal && (
              <div style={{ marginTop: 4 }}>
                <img
                  src={finalUrl}
                  alt={`Итоговая карта «${v.spec.name}»`}
                  style={{ maxWidth: "100%", border: "1px solid var(--border, #444)", borderRadius: 3, display: "block" }}
                />
                <div className="hint">
                  Итоговая карта
                  {render && (
                    <>
                      {" · "}горизонтали: {render.contourIntervalM} м
                      {render.autoInterval ? " (авто)" : ""}
                      {" · "}уровней: {render.levelsTotal}
                      {" · "}подписей: {render.labelsTotal}
                      {" · "}линейка: {render.scaleBarKm} км
                    </>
                  )}
                  {aiResult && (
                    <>
                      {" · "}AI-стилизация: применена ({aiResult.provider}
                      {typeof aiResult.metadata.model === "string" ? `, ${aiResult.metadata.model}` : ""})
                    </>
                  )}
                  {settlements && settlements.requested > 0 && (
                    <>
                      {" · "}поселений: {settlements.placed}
                      {settlements.placed < settlements.requested ? ` (из ${settlements.requested})` : ""}
                    </>
                  )}
                </div>
              </div>
            )}
            {isRealPreview && (
              <div style={{ marginTop: 4 }}>
                <img
                  src={previewUrl}
                  alt={`Предпросмотр высот «${v.spec.name}»`}
                  style={{ maxWidth: "100%", border: "1px solid var(--border, #444)", borderRadius: 3, display: "block" }}
                />
                <div className="hint">
                  Предпросмотр высот (технический)
                  {stats && (
                    <>
                      {" · "}макс. высота: {stats.landMax !== null ? `${Math.round(stats.landMax)} м` : "—"}
                      {" · "}доля воды: {(stats.waterShare * 100).toFixed(1)}%
                    </>
                  )}
                </div>
              </div>
            )}
            {isRealRivers && (
              <div style={{ marginTop: 4 }}>
                <img
                  src={riversUrl}
                  alt={`Реки «${v.spec.name}»`}
                  style={{ maxWidth: "100%", border: "1px solid var(--border, #444)", borderRadius: 3, display: "block" }}
                />
                <div className="hint">
                  Реки (технический предпросмотр)
                  {hydro && (
                    <>
                      {" · "}рек: {hydro.riversTotal}
                      {" · "}длина: {hydro.totalLengthKm.toFixed(1)} км
                      {" · "}порог стока: {hydro.thresholdKm2.toFixed(2)} км²
                      {hydro.carved && <> · русла прорезаны</>}
                    </>
                  )}
                </div>
              </div>
            )}
            <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
              {isTerminalStatus(v.progress.status) && v.id !== activeJobId && (
                <button className="mini" onClick={() => onRepeat(v.id)}>Повторить параметры</button>
              )}
              {isRealPreview && (
                <button className="mini" onClick={() => onShowOnMap(v)}>Показать на карте</button>
              )}
            </div>
            {isTerminalStatus(v.progress.status) && v.artifacts.length > 0 && (
              <details style={{ marginTop: 4 }}>
                <summary className="hint" style={{ cursor: "pointer" }}>Экспорт ({v.artifacts.length} файлов)</summary>
                <div style={{ marginTop: 2 }}>
                  {v.artifacts.map((a) => {
                    const body = contents[a.id];
                    if (typeof body !== "string") return null;
                    const safeVersion = v.spec.name.replace(/[\\/:*?"<>|]/g, "_");
                    return (
                      <div key={a.id} className="hint" style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
                        <a href={artifactDownloadHref(a, body)} download={`${safeVersion}_${a.name}`} style={{ color: "inherit" }}>
                          {a.name}
                        </a>
                        <span>{formatSize(a.size)}</span>
                        {a.note ? <span title={a.note}>· ⓘ</span> : null}
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        );
      })}
    </Section>
  );
}
