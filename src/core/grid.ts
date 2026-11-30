import type { GridSettings, MapScale, Vec2 } from "./types";

/** Нейтральные настройки сетки по умолчанию. */
export function defaultGridSettings(): GridSettings {
  return {
    enabled: true,
    type: "square",
    size: 50,
    color: "#8a93a8",
    opacity: 0.35,
    showCoords: false,
    snap: false,
  };
}

const MIN_GRID_SIZE = 1;
const MAX_GRID_SIZE = 100000;

/** Толерантная валидация: битые данные отбрасываются, проект не падает. */
export function tryValidateGrid(raw: unknown): GridSettings | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const g = raw as Record<string, unknown>;
  const size = typeof g.size === "number" && Number.isFinite(g.size)
    ? Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_SIZE, g.size))
    : 50;
  const opacity = typeof g.opacity === "number" && Number.isFinite(g.opacity)
    ? Math.min(1, Math.max(0, g.opacity))
    : 0.35;
  return {
    enabled: g.enabled === true,
    type: g.type === "hex" ? "hex" : "square",
    size,
    color: typeof g.color === "string" && g.color ? g.color : "#8a93a8",
    opacity,
    showCoords: g.showCoords === true,
    snap: g.snap === true,
  };
}

/** Округление точки к ближайшему узлу/центру ячейки сетки. */
export function snapPointToGrid(grid: GridSettings, p: Vec2): Vec2 {
  if (grid.type === "square") {
    const s = grid.size;
    return { x: Math.round(p.x / s) * s, y: Math.round(p.y / s) * s };
  }
  // hex (pointy-top): шаг между центрами по X = size, по Y = size * sqrt(3)/2,
  // нечётные колонки сдвинуты на половину шага по Y. На границе колонок
  // округление по X одно не даёт ближайший центр — проверяем обе колонки.
  const { colW, rowH } = hexMetrics(grid);
  const colA = Math.floor(p.x / colW);
  const candidate = (col: number): Vec2 => {
    const row = Math.round((p.y - (mod(col, 2) === 1 ? rowH / 2 : 0)) / rowH);
    return hexCenter(grid, col, row);
  };
  const a = candidate(colA);
  const b = candidate(colA + 1);
  const da = (a.x - p.x) ** 2 + (a.y - p.y) ** 2;
  const db = (b.x - p.x) ** 2 + (b.y - p.y) ** 2;
  return da <= db ? a : b;
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/**
 * Округление дельты перемещения к целому числу ячеек: группа сохраняет
 * внутреннюю геометрию, но «прилипает» к шагу сетки.
 */
export function snapDeltaToGrid(grid: GridSettings, dx: number, dy: number): Vec2 {
  const s = grid.size;
  return { x: Math.round(dx / s) * s, y: Math.round(dy / s) * s };
}

/* ---------- Геометрия гексагональной сетки (pointy-top) ---------- */

export interface HexMetrics {
  /** Шаг между центрами по горизонтали. */
  colW: number;
  /** Шаг между центрами по вертикали. */
  rowH: number;
  /** Радиус из центра в угол. */
  radius: number;
}

export function hexMetrics(grid: GridSettings): HexMetrics {
  const colW = grid.size;
  const radius = colW / Math.sqrt(3);
  return { colW, rowH: (radius * 3) / 2, radius };
}

/** Центр гекса по целочисленным координатам (col, row). */
export function hexCenter(grid: GridSettings, col: number, row: number): Vec2 {
  const { colW, rowH } = hexMetrics(grid);
  return { x: col * colW, y: row * rowH + (mod(col, 2) === 1 ? rowH / 2 : 0) };
}

/** 6 углов гекса по центру. */
export function hexCorners(center: Vec2, radius: number): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 180) * (30 + 60 * i);
    pts.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
  }
  return pts;
}

/* ---------- Форматирование измерений рулетки ---------- */

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Подпись длины отрезка для рулетки: условные единицы холста, далее —
 * единицы масштаба и/или клетки сетки, если они заданы. Части
 * разделяются « · », пустых подписей нет.
 */
export function formatRulerLength(worldLength: number, grid: GridSettings | undefined, scale: MapScale | undefined): string {
  const parts: string[] = [`${round1(worldLength)} ед`];
  if (scale?.enabled) {
    const label = scale.unitLabel?.trim() || "ед";
    if (typeof scale.unitsPerCell === "number" && scale.unitsPerCell > 0 && grid?.enabled) {
      const cells = worldLength / grid.size;
      parts.push(`${round1(cells)} кл = ${round1(cells * scale.unitsPerCell)} ${label}`);
    } else if (typeof scale.unitsPerWorldUnit === "number" && scale.unitsPerWorldUnit > 0) {
      parts.push(`${round1(worldLength * scale.unitsPerWorldUnit)} ${label}`);
    }
  } else if (grid?.enabled) {
    parts.push(`${round1(worldLength / grid.size)} кл`);
  }
  return parts.join(" · ");
}

/** Длина ломаной по точкам. */
export function pathLength(points: Vec2[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}
