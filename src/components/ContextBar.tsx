import { formatRulerLength, pathLength } from "../core/grid";
import { displayScale, formatPhysicalLength, mapUnitsPerWorld, mapUnitLabel } from "../core/physicalSize";
import { useAppStore } from "../state/store";

/**
 * Полоса контекста над холстом (итерация 15.4): активный инструмент и
 * его ключевые параметры — у тумана режим/радиус/категории, у баттла
 * размер рамки в единицах масштаба, у рулетки текущая сумма.
 */
export default function ContextBar() {
  const tool = useAppStore((s) => s.tool);
  const fogReveal = useAppStore((s) => s.fogReveal);
  const fogRadius = useAppStore((s) => s.fogRadius);
  const fogCategories = useAppStore((s) => s.fogCategories);
  const battleMode = useAppStore((s) => s.battleMode);
  const battleGen = useAppStore((s) => s.battleGen);
  const rulerPoints = useAppStore((s) => s.rulerPoints);
  const map = useAppStore((s) => s.project.maps[s.activeMapId]);

  if (!map) return null;
  const upw = mapUnitsPerWorld(map);
  const toKm = (worldUnits: number) =>
    upw && upw > 0 ? formatPhysicalLength(worldUnits, upw, mapUnitLabel(map)) : `${worldUnits} ед`;

  let text: string;
  switch (tool) {
    case "fog":
      text = `Туман: ${fogReveal ? "раскрыть" : "скрыть"} (Alt — наоборот) · радиус ${fogRadius} · ${fogCategories.join(", ")}`;
      break;
    case "battle":
      text =
        battleMode === "copy"
          ? "Баттл: копировать регион — выделите рамкой"
          : `Баттл: поле боя ${battleGen.size.width}×${battleGen.size.height} ед. (${toKm(battleGen.size.width)} × ${toKm(battleGen.size.height)}) — клик: центр, рамка: область`;
      break;
    case "ruler": {
      const total = pathLength(rulerPoints);
      text =
        rulerPoints.length > 0
          ? `Рулетка: Σ ${formatRulerLength(total, map.grid, displayScale(map))} · Esc — очистить`
          : "Рулетка: клики ставят точки измерения";
      break;
    }
    default:
      return null;
  }

  return <div className="context-bar">{text}</div>;
}
