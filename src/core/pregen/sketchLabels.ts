/**
 * Прегенерация (итерация 30): текстовые метки на схеме-наброске.
 *
 * Две роли меток (ТЗ-дополнение владельца):
 * 1. Названия — «пришпиливают» поселение к точке с заданным именем.
 * 2. Ориентиры генерации — ключевые слова («Болото», «Джунгли»,
 *    «Пустыня», «Степь», «Тайга», «Горы»), локально влияющие на
 *    рельеф (amplitudeScale), воду (waterBias) и покров области.
 *
 * Роль определяется словарём HINT_EFFECTS (auto) и может быть
 * переопределена пользователем (реальные деревни «Болото»
 * существуют). Область ориентира: связная область одного класса под
 * точкой, усечённая кругом радиуса R; на сушей/uncertain — круг R.
 * R = LABEL_RADIUS_SHARE × большая сторона сетки (фикс MVP).
 *
 * Приоритет (задокументирован): принудительные классы растра >
 * ориентиры > ползунки. Неподписанные области генерируются по
 * правилам итераций 19–29 — без меток поведение побайтово прежнее.
 *
 * СОЗНАТЕЛЬНОЕ УПРОЩЕНИЕ: словарь ориентиров — единственный
 * встроенный (как морфемы названий итерации 28); настройка словаря
 * пользователем НЕ реализована. Чистые функции, детерминизм,
 * никаких Math.random/Date.now.
 */

import { SKETCH_CLASS } from "./sketch";
import type { SketchLabel } from "./types";

export const SKETCH_LABELS_ALGO_VERSION = "30.1";

/** Радиус области ориентира: доля большей стороны сетки (фикс MVP). */
export const LABEL_RADIUS_SHARE = 0.15;

/** Клэмп суммарного сдвига воды при пересечении ориентиров. */
export const WATER_BIAS_CLAMP = 0.5;

/** Эффект ориентира (значения — задокументированная эвристика MVP). */
export interface HintEffect {
  /** Множитель амплитуды рельефа в области (1 — без изменений). */
  amplitudeScale: number;
  /**
   * Сдвиг сырой высоты к воде, доля диапазона высот:
   * > 0 — сырее (ближе к воде), < 0 — суше.
   */
  waterBias: number;
  /** Форсируемый покров в области (null — не трогать). */
  cover: "forest" | "dry" | null;
  /** Подавление леса в области (пустыня). */
  suppressForest: boolean;
}

/**
 * Словарь ориентиров (данные, не код). Ключи — нормализованные
 * (lowercase, ё→е). Расширение словаря не меняет алгоритм.
 */
export const HINT_EFFECTS: Record<string, HintEffect> = {
  болото: { amplitudeScale: 0.3, waterBias: 0.18, cover: "forest", suppressForest: false },
  джунгли: { amplitudeScale: 1.1, waterBias: 0.05, cover: "forest", suppressForest: false },
  пустыня: { amplitudeScale: 0.7, waterBias: -0.25, cover: "dry", suppressForest: true },
  степь: { amplitudeScale: 0.5, waterBias: -0.1, cover: "dry", suppressForest: false },
  тайга: { amplitudeScale: 0.9, waterBias: 0, cover: "forest", suppressForest: false },
  горы: { amplitudeScale: 1.5, waterBias: -0.05, cover: null, suppressForest: false },
};

/** Нормализация текста метки: тримминг, регистр, ё→е, схлопывание пробелов. */
export function normalizeHintText(text: string): string {
  return text.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
}

/** Разрешённая роль метки. */
export interface ResolvedLabel {
  label: SketchLabel;
  kind: "name" | "hint";
  /** Ключ словаря для hint (null для name). */
  hintKey: string | null;
  /**
   * Явная роль «hint» со словом вне словаря: обрабатывается как
   * название (безопасный фолбэк), UI/пайплайн честно предупреждают.
   */
  unknownHint: boolean;
}

/** Определяет роль метки (auto — по словарю). Детерминировано. */
export function resolveLabel(label: SketchLabel): ResolvedLabel {
  const key = normalizeHintText(label.text);
  const inDict = key.length > 0 && HINT_EFFECTS[key] !== undefined;
  if (label.kind === "name") return { label, kind: "name", hintKey: null, unknownHint: false };
  if (label.kind === "hint") {
    return inDict
      ? { label, kind: "hint", hintKey: key, unknownHint: false }
      : { label, kind: "name", hintKey: null, unknownHint: true };
  }
  // auto
  return inDict
    ? { label, kind: "hint", hintKey: key, unknownHint: false }
    : { label, kind: "name", hintKey: null, unknownHint: false };
}

/** Метка, привязанная к сетке. */
export interface LabelAssignment extends ResolvedLabel {
  /** Точка метки на сетке (округлённая, в пределах сетки). */
  px: number;
  py: number;
  /**
   * Ячейки области действия (индексы width*height) — только для
   * hint; для name пусто.
   */
  cells: number[];
}

/**
 * Привязка меток к классифицированной сетке (уже приведённой к
 * сетке DEM). Координаты меток нормированные (0..1). Детерминизм:
 * порядок меток = порядок ввода, обход области — фиксированный.
 */
export function assignLabels(
  classIndex: Uint8Array,
  width: number,
  height: number,
  labels: SketchLabel[],
): LabelAssignment[] {
  if (classIndex.length !== width * height) {
    throw new Error(`assignLabels: ожидается ${width * height} ячеек, получено ${classIndex.length}`);
  }
  const radius = Math.max(2, LABEL_RADIUS_SHARE * Math.max(width, height));
  const r2 = radius * radius;
  const clampIdx = (v: number, max: number): number => Math.min(max - 1, Math.max(0, Math.round(v)));

  const out: LabelAssignment[] = [];
  for (const label of labels) {
    const resolved = resolveLabel(label);
    const px = clampIdx(label.x * (width - 1), width);
    const py = clampIdx(label.y * (height - 1), height);
    const cells: number[] = [];
    if (resolved.kind === "hint") {
      const cls = classIndex[py * width + px];
      const colored =
        cls === SKETCH_CLASS.water ||
        cls === SKETCH_CLASS.mountain ||
        cls === SKETCH_CLASS.forest ||
        cls === SKETCH_CLASS.dry;
      if (colored) {
        // Связная область одного класса (4-связность), усечённая кругом.
        const visited = new Uint8Array(width * height);
        const stack = [py * width + px];
        visited[py * width + px] = 1;
        while (stack.length > 0) {
          const p = stack.pop()!;
          const x = p % width;
          const y = (p - x) / width;
          const dx = x - px;
          const dy = y - py;
          if (dx * dx + dy * dy > r2) continue;
          cells.push(p);
          const tryPush = (np: number): void => {
            if (visited[np] === 0 && classIndex[np] === cls) {
              visited[np] = 1;
              stack.push(np);
            }
          };
          if (x > 0) tryPush(p - 1);
          if (x + 1 < width) tryPush(p + 1);
          if (y > 0) tryPush(p - width);
          if (y + 1 < height) tryPush(p + width);
        }
      } else {
        // Суша/uncertain: круг радиуса R вокруг точки.
        const r = Math.ceil(radius);
        for (let dy = -r; dy <= r; dy += 1) {
          const y = py + dy;
          if (y < 0 || y >= height) continue;
          for (let dx = -r; dx <= r; dx += 1) {
            const x = px + dx;
            if (x < 0 || x >= width) continue;
            if (dx * dx + dy * dy > r2) continue;
            cells.push(y * width + x);
          }
        }
      }
    }
    out.push({ ...resolved, px, py, cells });
  }
  return out;
}

/** Маски ориентиров на сетке DEM (итерация 30). */
export interface HintGridMasks {
  width: number;
  height: number;
  /** Множитель амплитуды рельефа (дефолт 1; пересечения перемножаются). */
  amplitudeScale: Float32Array;
  /** Сдвиг сырой высоты к воде (дефолт 0; суммируется, клэмп ±WATER_BIAS_CLAMP). */
  waterBias: Float32Array;
  /** 1 = форсированный лес. */
  forestForce: Uint8Array;
  /** 1 = форсированная сухая местность. */
  dryForce: Uint8Array;
  /** 1 = лес подавлен (пустыня). */
  forestSuppress: Uint8Array;
  /** Диагностика применённых ориентиров (порядок меток). */
  appliedHints: { label: string; effect: string; cells: number }[];
}

const clampBias = (v: number): number => Math.min(WATER_BIAS_CLAMP, Math.max(-WATER_BIAS_CLAMP, v));

/**
 * Собирает маски ориентиров из привязанных меток. Пересечение:
 * множители перемножаются, сдвиги суммируются с клэмпом, покров —
 * последний по порядку меток побеждает. Нет hint-меток → null
 * (побайтово прежнее поведение генерации).
 */
export function buildHintMasks(
  assignments: LabelAssignment[],
  width: number,
  height: number,
): HintGridMasks | null {
  const hints = assignments.filter((a) => a.kind === "hint" && a.hintKey !== null);
  if (hints.length === 0) return null;
  const n = width * height;
  const amplitudeScale = new Float32Array(n).fill(1);
  const waterBias = new Float32Array(n);
  const forestForce = new Uint8Array(n);
  const dryForce = new Uint8Array(n);
  const forestSuppress = new Uint8Array(n);
  const appliedHints: HintGridMasks["appliedHints"] = [];
  for (const a of hints) {
    const effect = HINT_EFFECTS[a.hintKey!];
    for (const i of a.cells) {
      amplitudeScale[i] *= effect.amplitudeScale;
      waterBias[i] = clampBias(waterBias[i] + effect.waterBias);
      if (effect.cover === "forest") {
        forestForce[i] = 1;
        dryForce[i] = 0; // покров последней метки побеждает
      } else if (effect.cover === "dry") {
        dryForce[i] = 1;
        forestForce[i] = 0;
      }
      if (effect.suppressForest) forestSuppress[i] = 1;
    }
    appliedHints.push({ label: a.label.text, effect: a.hintKey!, cells: a.cells.length });
  }
  return { width, height, amplitudeScale, waterBias, forestForce, dryForce, forestSuppress, appliedHints };
}

/** Точка пришпиленного поселения (итерация 30). */
export interface PinnedSettlement {
  x: number;
  y: number;
  name: string;
}

/**
 * Метки-названия → точки поселений на сетке DEM (перенос с воды —
 * на стороне placeSettlements). Пустой текст пропускается.
 * Детерминизм: порядок = порядок меток.
 */
export function pinnedSettlementsFromLabels(assignments: LabelAssignment[]): PinnedSettlement[] {
  const out: PinnedSettlement[] = [];
  for (const a of assignments) {
    if (a.kind !== "name") continue;
    const name = a.label.text.trim();
    if (name === "") continue;
    out.push({ x: a.px, y: a.py, name });
  }
  return out;
}
