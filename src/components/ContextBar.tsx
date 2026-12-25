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
    case "select":
      text = "Выбор: клик — выделить · рамка — мультивыделение · Shift+клик — добавить к выбору · Delete — удалить выбранное";
      break;
    case "point":
      text = "Точка: клик ставит точку (T)";
      break;
    case "line":
      text = "Линия: клики ставят точки · Enter или двойной клик — завершить · Esc — отменить";
      break;
    case "area":
      text = "Область: клики ставят вершины · Enter, двойной клик или клик по первой вершине — завершить · Esc — отменить";
      break;
    case "pen":
      text = "Перо: зажмите и ведите для свободной линии · Esc — отменить";
      break;
    case "label":
      text = "Подпись: клик по холсту открывает поле текста";
      break;
    case "add-location":
      text = "Локация: клик создаёт маркер и дочернюю карту (M)";
      break;
    case "fog":
      text = `Туман: ${fogReveal ? "раскрыть" : "скрыть"} (Alt — наоборот) · радиус ${fogRadius} · ${fogCategories.join(", ")}`;
      break;
    case "battle":
      text =
        battleMode === "copy"
          ? "Поле боя: копировать регион — выделите рамкой"
          : `Поле боя ${battleGen.size.width}×${battleGen.size.height} ед. (${toKm(battleGen.size.width)} × ${toKm(battleGen.size.height)}) — клик: центр, рамка: область`;
      break;
    case "ruler": {
      const total = pathLength(rulerPoints);
      text =
        rulerPoints.length > 0
          ? `Рулетка: Σ ${formatRulerLength(total, map.grid, displayScale(map))} · Esc — очистить`
          : "Рулетка: клики ставят точки измерения";
      break;
    }
    case "delete":
      text = "Удаление: клик — объект под курсором · рамка — всё внутри области";
      break;
    default:
      return null;
  }

  return <div className="context-bar">{text}</div>;
}
