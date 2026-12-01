/**
 * Токены и состояния (итерация 10).
 *
 * Токен — процедурный образ, собранный из слоёв (силуэт, расцветка,
 * снаряжение, предмет в руке, головной убор). Никаких внешних ассетов
 * и генеративных моделей: образ — список примитивных команд рисования,
 * детерминированно выводимых из спеки. Одна спека — один образ.
 * Состояния (стоит/лежит/мёртв + пользовательские) — детерминированные
 * трансформации базового образа: поворот, оттенок, обесцвечивание, бейдж.
 */

import { hashSeed } from "./generation/rng";
import type { EntityId } from "./types";

/* ---------- Спека токена (запись библиотеки) ---------- */

export interface TokenPalette {
  body: string;
  trim: string;
  accent: string;
}

export interface TokenSpec {
  id: string;
  name: string;
  seed: string;
  /** Вариант силуэта (0..3): пропорции и поза ног. */
  silhouette: number;
  palette: TokenPalette;
  /** Снаряжение (0..3): 0 — нет. */
  gear: number;
  /** Предмет в руке (0..4): 0 — нет. */
  weapon: number;
  /** Головной убор (0..3): 0 — нет. */
  headgear: number;
  /** Импортированный растровый образ (итерация 13): вместо процедурного образа. */
  image?: { dataUrl: string; width: number; height: number };
  /** Свободная категория пользователя (для фильтра базы). */
  category: string;
  /** Порядок вручную в базе. */
  order: number;
  createdAt: string;
  updatedAt: string;
}

export const SILHOUETTE_COUNT = 4;
export const GEAR_COUNT = 4;
export const WEAPON_COUNT = 5;
export const HEADGEAR_COUNT = 4;

export const SILHOUETTE_NAMES = ["прямая стойка", "широкая стойка", "шаг вперёд", "согнутая стойка"];
export const GEAR_NAMES = ["нет", "плащ", "заплечный объём", "пояс"];
export const WEAPON_NAMES = ["нет", "короткий предмет", "длинный предмет", "круглый предмет", "дуга"];
export const HEADGEAR_NAMES = ["нет", "капюшон", "купол", "гребень"];

const PALETTE_POOL = [
  ["#8a93a8", "#5c6474", "#c8cfdd"],
  ["#a8865c", "#6f5433", "#d9c39a"],
  ["#7ba05b", "#4f7038", "#b5d19a"],
  ["#5c8aa8", "#38607a", "#9ec4d9"],
  ["#a85c74", "#70384a", "#d99eb0"],
  ["#9a8fb8", "#655a85", "#cfc6e3"],
  ["#b8a05c", "#7a6a33", "#e3d19a"],
  ["#6b7f8f", "#42525e", "#a9bfcb"],
];

/** Детерминированная спека из зерна: одно зерно — один узнаваемый образ. */
export function specFromSeed(seed: string, id: string, name: string, nowIso: string): TokenSpec {
  const h = (n: number) => hashSeed(`${seed}#${n}`);
  const pick = (n: number, mod: number) => h(n) % mod;
  const palette = PALETTE_POOL[pick(1, PALETTE_POOL.length)];
  return {
    id,
    name,
    seed,
    silhouette: pick(2, SILHOUETTE_COUNT),
    palette: { body: palette[0], trim: palette[1], accent: palette[2] },
    gear: pick(3, GEAR_COUNT),
    weapon: pick(4, WEAPON_COUNT),
    headgear: pick(5, HEADGEAR_COUNT),
    category: "",
    order: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/* ---------- Состояния ---------- */

export interface TokenStateDef {
  id: string;
  name: string;
  /** Поворот образа в плоскости карты, градусы. */
  rotation: number;
  /** Оттенок поверх образа (полупрозрачная заливка) или undefined. */
  tint?: string;
  /** Обесцвечивание образа. */
  grayscale: boolean;
  /** Короткий текст-бейдж поверх образа. */
  badge?: string;
}

/** Базовые состояния, доступные в любом проекте. */
export function defaultTokenStates(): TokenStateDef[] {
  return [
    { id: "stand", name: "Стоит", rotation: 0, grayscale: false },
    { id: "lie", name: "Лежит", rotation: 90, grayscale: false },
    { id: "dead", name: "Мёртв", rotation: 90, grayscale: true, badge: "✕" },
  ];
}

export function normalizeTokenStates(raw: unknown): TokenStateDef[] {
  const base = defaultTokenStates();
  if (!Array.isArray(raw)) return base;
  const seen = new Set<string>();
  const parsed: TokenStateDef[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const s = item as Record<string, unknown>;
    if (typeof s.id !== "string" || !s.id || seen.has(s.id)) continue;
    if (typeof s.name !== "string" || !s.name) continue;
    const rotation = typeof s.rotation === "number" && Number.isFinite(s.rotation) ? s.rotation : 0;
    parsed.push({
      id: s.id,
      name: s.name,
      rotation,
      ...(typeof s.tint === "string" && s.tint ? { tint: s.tint } : null),
      grayscale: s.grayscale === true,
      ...(typeof s.badge === "string" && s.badge ? { badge: s.badge } : null),
    });
    seen.add(s.id);
  }
  // Базовые состояния гарантированно присутствуют (миграция старых проектов).
  for (const b of base) {
    if (!seen.has(b.id)) parsed.unshift(b);
  }
  return parsed;
}

/* ---------- Команды рисования (детерминированный образ) ---------- */

export type DrawCmd =
  | { op: "poly"; points: number[]; color: string }
  | { op: "strokePoly"; points: number[]; color: string; width: number }
  | { op: "circle"; x: number; y: number; r: number; color: string }
  | { op: "ring"; x: number; y: number; r: number; color: string; width: number }
  | { op: "line"; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { op: "overlay"; color: string; alpha: number }
  | { op: "badge"; text: string };

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function polyOf(coords: Array<[number, number]>): number[] {
  const out: number[] = [];
  for (const [x, y] of coords) out.push(r2(x), r2(y));
  return out;
}

/** Валидация спеки токена (толерантная, для миграций). */
export function tryValidateTokenSpec(raw: unknown): TokenSpec | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const s = raw as Record<string, unknown>;
  if (typeof s.id !== "string" || !s.id) return undefined;
  if (typeof s.name !== "string" || !s.name) return undefined;
  const p = (typeof s.palette === "object" && s.palette !== null ? s.palette : {}) as Record<string, unknown>;
  const color = (v: unknown, fb: string) => (typeof v === "string" && v ? v : fb);
  const num = (v: unknown, mod: number) => {
    const n = typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : 0;
    return Math.max(0, Math.min(mod - 1, n));
  };
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const out: TokenSpec = {
    id: s.id,
    name: s.name,
    seed: str(s.seed),
    silhouette: num(s.silhouette, SILHOUETTE_COUNT),
    palette: {
      body: color(p.body, "#8a93a8"),
      trim: color(p.trim, "#5c6474"),
      accent: color(p.accent, "#c8cfdd"),
    },
    gear: num(s.gear, GEAR_COUNT),
    weapon: num(s.weapon, WEAPON_COUNT),
    headgear: num(s.headgear, HEADGEAR_COUNT),
    category: str(s.category),
    order: typeof s.order === "number" && Number.isFinite(s.order) ? s.order : 0,
    createdAt: str(s.createdAt),
    updatedAt: str(s.updatedAt),
  };
  // Импортированный образ: только валидный data URL сохраняется.
  if (typeof s.image === "object" && s.image !== null) {
    const img = s.image as Record<string, unknown>;
    const iw = typeof img.width === "number" && img.width > 0 ? Math.round(img.width) : 0;
    const ih = typeof img.height === "number" && img.height > 0 ? Math.round(img.height) : 0;
    if (typeof img.dataUrl === "string" && img.dataUrl.startsWith("data:image/") && iw > 0 && ih > 0) {
      out.image = { dataUrl: img.dataUrl, width: iw, height: ih };
    }
  }
  return out;
}

/**
 * Образ токена как список команд. Локальные координаты: фигура в профиль,
 * лицом вправо, ноги на y=0, высота 1, ширина тела ~0.36, центр по x=0.
 * Одна и та же спека всегда даёт идентичный список команд.
 */
export function tokenCommands(spec: TokenSpec, state: TokenStateDef | undefined): DrawCmd[] {
  const cmds: DrawCmd[] = [];
  const { body, trim, accent } = spec.palette;
  const sil = spec.silhouette;

  // Плащ за фигурой.
  if (spec.gear === 1) {
    cmds.push({
      op: "poly",
      points: polyOf([
        [-0.02, 0.72], [-0.26, 0.05], [0.2, 0.05], [0.14, 0.72],
      ]),
      color: trim,
    });
  }
  // Заплечный объём.
  if (spec.gear === 2) {
    cmds.push({ op: "poly", points: polyOf([[-0.2, 0.68], [-0.34, 0.68], [-0.34, 0.42], [-0.2, 0.42]]), color: trim });
  }

  // Ноги: поза зависит от силуэта.
  const legW = sil === 1 ? 0.1 : 0.075;
  if (sil === 2) {
    // Шаг вперёд.
    cmds.push({ op: "poly", points: polyOf([[0.0, 0.46], [0.09, 0.46], [0.22, 0.0], [0.13, 0.0]]), color: trim });
    cmds.push({ op: "poly", points: polyOf([[-0.09, 0.46], [0.0, 0.46], [-0.12, 0.0], [-0.21, 0.0]]), color: trim });
  } else if (sil === 3) {
    // Согнутая стойка.
    cmds.push({ op: "poly", points: polyOf([[-0.12, 0.46], [0.12, 0.46], [0.16, 0.22], [0.05, 0.22], [0.05, 0.0], [-0.05, 0.0], [-0.05, 0.22], [-0.16, 0.22]]), color: trim });
  } else {
    const spread = sil === 1 ? 0.13 : 0.09;
    cmds.push({ op: "poly", points: polyOf([[-spread - legW, 0.46], [-spread, 0.46], [-spread + 0.02, 0.0], [-spread - legW + 0.02, 0.0]]), color: trim });
    cmds.push({ op: "poly", points: polyOf([[spread, 0.46], [spread + legW, 0.46], [spread + legW - 0.02, 0.0], [spread - 0.02, 0.0]]), color: trim });
  }

  // Торс.
  const torsoTop = 0.78;
  const torsoHalf = sil === 1 ? 0.2 : 0.16;
  cmds.push({
    op: "poly",
    points: polyOf([
      [-torsoHalf, 0.44], [torsoHalf, 0.44],
      [torsoHalf * 0.8, torsoTop], [-torsoHalf * 0.8, torsoTop],
    ]),
    color: body,
  });

  // Рука (в профиль — один видимый контур).
  cmds.push({ op: "poly", points: polyOf([[torsoHalf * 0.7, 0.74], [torsoHalf * 0.7 + 0.07, 0.74], [torsoHalf * 0.7 + 0.1, 0.45], [torsoHalf * 0.7 + 0.03, 0.45]]), color: body });

  // Пояс.
  if (spec.gear === 3) {
    cmds.push({ op: "line", x1: r2(-torsoHalf), y1: 0.5, x2: r2(torsoHalf), y2: 0.5, color: accent, width: 0.045 });
  }

  // Голова.
  const headR = 0.095;
  const headX = 0.02;
  const headY = torsoTop + headR + 0.015;
  cmds.push({ op: "circle", x: r2(headX), y: r2(headY), r: r2(headR), color: body });

  // Головной убор.
  if (spec.headgear === 1) {
    cmds.push({
      op: "poly",
      points: polyOf([
        [headX - headR - 0.035, headY + 0.01],
        [headX, headY - headR - 0.075],
        [headX + headR + 0.035, headY + 0.01],
      ]),
      color: trim,
    });
  } else if (spec.headgear === 2) {
    cmds.push({ op: "poly", points: polyOf([
      [headX - headR - 0.02, headY - 0.01],
      [headX - headR * 0.4, headY - headR - 0.05],
      [headX + headR * 0.4, headY - headR - 0.05],
      [headX + headR + 0.02, headY - 0.01],
    ]), color: trim });
  } else if (spec.headgear === 3) {
    cmds.push({ op: "line", x1: r2(headX), y1: r2(headY - headR), x2: r2(headX), y2: r2(headY - headR - 0.1), color: accent, width: 0.035 });
    cmds.push({ op: "circle", x: r2(headX), y: r2(headY - headR - 0.11), r: 0.025, color: accent });
  }

  // Предмет в руке.
  const handX = torsoHalf * 0.7 + 0.065;
  const handY = 0.46;
  if (spec.weapon === 1) {
    cmds.push({ op: "line", x1: r2(handX), y1: r2(handY), x2: r2(handX + 0.05), y2: r2(handY - 0.26), color: accent, width: 0.045 });
  } else if (spec.weapon === 2) {
    cmds.push({ op: "line", x1: r2(handX - 0.03), y1: r2(handY + 0.06), x2: r2(handX + 0.06), y2: r2(handY - 0.4), color: accent, width: 0.035 });
  } else if (spec.weapon === 3) {
    cmds.push({ op: "ring", x: r2(handX + 0.02), y: r2(handY - 0.1), r: 0.11, color: accent, width: 0.04 });
  } else if (spec.weapon === 4) {
    cmds.push({
      op: "strokePoly",
      points: polyOf([
        [handX - 0.02, handY + 0.02],
        [handX + 0.06, handY - 0.16],
        [handX + 0.14, handY + 0.02],
      ]),
      color: accent,
      width: 0.035,
    });
  }

  // Состояние: оттенок поверх образа.
  if (state?.tint) {
    cmds.push({ op: "overlay", color: state.tint, alpha: 0.45 });
  }
  if (state?.badge) {
    cmds.push({ op: "badge", text: state.badge });
  }
  return cmds;
}

/** Суммарный поворот токена на карте: состояние + собственный, градусы. */
export function tokenRotationDeg(state: TokenStateDef | undefined, ownRotation: number): number {
  return (state?.rotation ?? 0) + ownRotation;
}

/**
 * Выполняет команды образа. sizePx — высота фигуры; точка (x, y) —
 * ЦЕНТР ОСНОВАНИЯ токена. grayscale применяется фильтром контекста.
 */
export function renderTokenCommands(
  ctx: CanvasRenderingContext2D,
  cmds: DrawCmd[],
  opts: { x: number; y: number; sizePx: number; rotationDeg: number; grayscale: boolean },
) {
  ctx.save();
  ctx.translate(opts.x, opts.y);
  ctx.rotate((opts.rotationDeg * Math.PI) / 180);
  const s = opts.sizePx;
  ctx.translate(0, -s * 0.52); // вертикальный центр фигуры
  ctx.scale(s, s);
  ctx.translate(0, 0.52);
  if (opts.grayscale) ctx.filter = "grayscale(1)";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const c of cmds) {
    if (c.op === "poly") {
      ctx.beginPath();
      ctx.moveTo(c.points[0], c.points[1]);
      for (let i = 2; i < c.points.length; i += 2) ctx.lineTo(c.points[i], c.points[i + 1]);
      ctx.closePath();
      ctx.fillStyle = c.color;
      ctx.fill();
    } else if (c.op === "strokePoly") {
      ctx.beginPath();
      ctx.moveTo(c.points[0], c.points[1]);
      for (let i = 2; i < c.points.length; i += 2) ctx.lineTo(c.points[i], c.points[i + 1]);
      ctx.closePath();
      ctx.strokeStyle = c.color;
      ctx.lineWidth = c.width;
      ctx.stroke();
    } else if (c.op === "circle") {
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fillStyle = c.color;
      ctx.fill();
    } else if (c.op === "ring") {
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.strokeStyle = c.color;
      ctx.lineWidth = c.width;
      ctx.stroke();
    } else if (c.op === "line") {
      ctx.beginPath();
      ctx.moveTo(c.x1, c.y1);
      ctx.lineTo(c.x2, c.y2);
      ctx.strokeStyle = c.color;
      ctx.lineWidth = c.width;
      ctx.stroke();
    } else if (c.op === "overlay") {
      ctx.save();
      ctx.globalAlpha = c.alpha;
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = c.color;
      ctx.fillRect(-0.5, -1.2, 1.2, 1.4);
      ctx.restore();
    } else if (c.op === "badge") {
      ctx.save();
      ctx.filter = "none";
      ctx.rotate(-(opts.rotationDeg * Math.PI) / 180);
      ctx.font = `700 ${0.42}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#e05c5c";
      ctx.fillText(c.text, 0, -0.52);
      ctx.restore();
    }
  }
  ctx.restore();
}

/* ---------- Сущность токена на карте ---------- */

export interface TokenEntity {
  id: EntityId;
  kind: "token";
  name: string;
  /** Снапшот спеки из библиотеки: удаление записи не ломает карту. */
  spec: TokenSpec;
  /** Состояние из project.tokenStates; неизвестное — как «стоит». */
  stateId: string;
  x: number;
  y: number;
  /** Собственный поворот поверх состояния, градусы. */
  rotation: number;
  /** Диаметр основания в клетках сетки (по умолчанию 1). */
  sizeCells: number;
  /** Количество в стеке (итерация 13): >1 — бейдж с числом. По умолчанию 1. */
  count?: number;
  /** Подпись на холсте (итерация 13): текст = name. */
  labelShow?: boolean;
  labelPos?: "above" | "below";
  labelSize?: number;
  /** Флаг «показывать игрокам»; по умолчанию true. */
  playerVisible?: boolean;
  locked: boolean;
  createdAt: string;
  updatedAt: string;
}

export function tryValidateTokenEntity(raw: unknown, index: number): TokenEntity | null {
  if (typeof raw !== "object" || raw === null) return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== "string" || !t.id) return null;
  const spec = tryValidateTokenSpec(t.spec);
  if (!spec) return null;
  const num = (v: unknown, fb: number, min: number, max: number) => {
    const n = typeof v === "number" && Number.isFinite(v) ? v : fb;
    return Math.max(min, Math.min(max, n));
  };
  return {
    id: t.id,
    kind: "token",
    name: typeof t.name === "string" && t.name ? t.name : `Токен ${index + 1}`,
    spec,
    stateId: typeof t.stateId === "string" ? t.stateId : "stand",
    x: num(t.x, 0, -1e9, 1e9),
    y: num(t.y, 0, -1e9, 1e9),
    rotation: num(t.rotation, 0, -3600, 3600),
    sizeCells: num(t.sizeCells, 1, 0.5, 20),
    ...(typeof t.count === "number" && Number.isFinite(t.count)
      ? { count: Math.max(1, Math.min(999, Math.round(t.count))) }
      : null),
    ...(t.labelShow === false ? { labelShow: false } : null),
    ...(t.labelPos === "below" ? { labelPos: "below" as const } : null),
    ...(typeof t.labelSize === "number" && Number.isFinite(t.labelSize)
      ? { labelSize: Math.max(8, Math.min(32, t.labelSize)) }
      : null),
    ...(t.playerVisible === false ? { playerVisible: false } : null),
    locked: t.locked === true,
    createdAt: typeof t.createdAt === "string" ? t.createdAt : "",
    updatedAt: typeof t.updatedAt === "string" ? t.updatedAt : "",
  };
}

/* ---------- Локальная база токенов (localStorage) ---------- */

const TOKEN_LIBRARY_KEY = "mapgen-token-library-v1";

export function loadTokenLibrary(storage: Pick<Storage, "getItem"> = localStorage): TokenSpec[] {
  try {
    const raw = storage.getItem(TOKEN_LIBRARY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: TokenSpec[] = [];
    for (const item of parsed) {
      const spec = tryValidateTokenSpec(item);
      if (spec) out.push(spec);
    }
    return out;
  } catch {
    return [];
  }
}

export function saveTokenLibrary(
  list: TokenSpec[],
  storage: Pick<Storage, "setItem"> = localStorage,
): void {
  try {
    storage.setItem(TOKEN_LIBRARY_KEY, JSON.stringify(list));
  } catch {
    // Переполнение хранилища не должно ронять приложение.
  }
}

/* ---------- Импорт растровых образов (итерация 13.3) ---------- */

export interface RasterLike {
  width: number;
  height: number;
  data: Uint8ClampedArray | number[];
}

/**
 * Bounding box содержимого: отсекает прозрачные (alpha < 255-порог) и
 * однородные поля — пиксели, совпадающие с угловым по цвету/альфе.
 * Чистая функция: тестируется на синтетических растрах вне браузера.
 */
export function trimImageData(img: RasterLike, threshold = 14): { x: number; y: number; width: number; height: number } | null {
  const { width, height, data } = img;
  if (width < 1 || height < 1 || data.length < width * height * 4) return null;
  const corner = [data[0], data[1], data[2], data[3]];
  const differs = (i: number): boolean => {
    const a = data[i + 3];
    const da = Math.abs(a - corner[3]);
    if (da > threshold) return true;
    if (corner[3] < 40 && a < 40) return false; // оба прозрачные — одинаковы
    const dr = Math.abs(data[i] - corner[0]);
    const dg = Math.abs(data[i + 1] - corner[1]);
    const db = Math.abs(data[i + 2] - corner[2]);
    return Math.max(dr, dg, db) > threshold;
  };
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (differs((y * width + x) * 4)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null; // полностью однородное изображение
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Спека токена из импортированного образа (вместо процедурного). */
export function specFromImage(
  id: string,
  name: string,
  dataUrl: string,
  width: number,
  height: number,
  nowIso: string,
): TokenSpec {
  return {
    id,
    name,
    seed: "",
    silhouette: 0,
    palette: { body: "#8a93a8", trim: "#5c6474", accent: "#c8cfdd" },
    gear: 0,
    weapon: 0,
    headgear: 0,
    image: { dataUrl, width, height },
    category: "",
    order: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/** Состояние по id (для рендера экспорта и холста). */
export function getStateById(
  states: TokenStateDef[] | undefined,
  id: string,
): TokenStateDef | undefined {
  return states?.find((s) => s.id === id);
}

/* ---------- Постобработка образов (итерация 16) ---------- */

/** Размер data URL в байтах (base64 ≈ 3/4 длины). */
export function dataUrlByteLength(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return Math.floor((base64.length * 3) / 4);
}

/** Нужно ли уменьшить изображение, чтобы уложиться в лимит байт. */
export function shouldDownscaleImage(dataUrl: string, maxBytes: number): boolean {
  return dataUrlByteLength(dataUrl) > maxBytes;
}

/** Линейный коэффициент уменьшения для квадратичного роста байт (PNG ≈). */
export function downscaleFactor(dataUrl: string, maxBytes: number): number {
  const bytes = dataUrlByteLength(dataUrl);
  if (bytes <= maxBytes) return 1;
  return Math.sqrt(maxBytes / bytes);
}
