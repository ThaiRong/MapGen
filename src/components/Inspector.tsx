import { useEffect, useRef, useState } from "react";
import { countChildren, fitUnderlayRect, legendTypeById, underlayWorldSize } from "../core/project";
import { contentBBox, underlayTargetRect } from "../core/exportArea";
import {
  fmtPhysical,
  mapUnitsPerCell,
  mapUnitLabel,
  physicalSizeConflictsScale,
  physicalUnitsPerWorld,
  scaleFromPhysicalSize,
} from "../core/physicalSize";
import { catalogIcons, GLYPH_NAMES, MOUNT_NAMES } from "../core/icons";
import type { GridSettings, LegendShape, MapScale, PhysicalMapSize } from "../core/types";
import { dataUrlByteLength } from "../core/tokens";
import {
  useAppStore,
  useSelectedMarker,
  useSelectedPrimitive,
  useSelectedPrimitives,
} from "../state/store";
import ConfirmDialog from "./ConfirmDialog";
import IconPreview from "./IconPreview";
import TokenPreview from "./TokenPreview";

const SHAPE_NAME: Record<LegendShape, string> = {
  point: "точка",
  line: "линия",
  area: "область",
  label: "подпись",
};

export default function Inspector() {
  const marker = useSelectedMarker();
  const primitives = useSelectedPrimitives();
  const token = useAppStore((s) => {
    const map = s.project.maps[s.activeMapId];
    return (map?.tokens ?? []).find((t) => t.id === s.selectedTokenId) ?? null;
  });
  if (token) {
    return (
      <div className="inspector">
        <TokenInspector key={token.id} tokenId={token.id} />
      </div>
    );
  }
  if (marker) {
    return (
      <div className="inspector">
        <MarkerInspector key={marker.id} />
      </div>
    );
  }
  if (primitives.length > 1) {
    return (
      <div className="inspector">
        <MultiPrimitiveInspector />
      </div>
    );
  }
  if (primitives.length === 1) {
    return (
      <div className="inspector">
        <PrimitiveInspector key={primitives[0].id} />
      </div>
    );
  }
  return (
    <div className="inspector">
      <MapInspector />
    </div>
  );
}

function MultiPrimitiveInspector() {
  const primitives = useSelectedPrimitives();
  const clearSelection = useAppStore((s) => s.clearSelection);
  const deleteSelectedPrimitives = useAppStore((s) => s.requestDeleteSelectedPrimitives);
  const moveSelectedPrimitives = useAppStore((s) => s.moveSelectedPrimitives);
  const lockedCount = primitives.filter((p) => p.locked).length;

  return (
    <>
      <h2>Выбрано примитивов: {primitives.length}</h2>
      <div className="field">
        <div className="value">
          {primitives.map((p) => (
            <div key={p.id}>
              {SHAPE_NAME[p.kind]} «{p.kind === "label" && p.text.trim() ? p.text.trim() : p.name}»
              {p.locked ? " (заблокирован)" : ""}
            </div>
          ))}
        </div>
      </div>
      <div className="buttons">
        <button
          onClick={() => moveSelectedPrimitives(10, 0)}
          title="Сдвинуть всю группу на 10 единиц вправо"
        >
          Сдвинуть группу →
        </button>
        <button onClick={deleteSelectedPrimitives}>
          Удалить выбранные{lockedCount > 0 ? ` (${lockedCount} заблокированы — будут пропущены)` : ""}
        </button>
        <button onClick={clearSelection}>Снять выделение</button>
      </div>
      <div className="hint">
        Группу можно перетаскивать на холсте за любой выбранный примитив. Добавление к
        выделению — Shift+клик или рамка.
      </div>
    </>
  );
}

function MapInspector() {
  const map = useAppStore((s) => s.project.maps[s.activeMapId]);
  const project = useAppStore((s) => s.project);
  const renameMapById = useAppStore((s) => s.renameMapById);
  const setScale = useAppStore((s) => s.setScale);
  const setPhysicalSize = useAppStore((s) => s.setPhysicalSize);

  const [scaleEnabled, setScaleEnabled] = useState(false);
  const [units, setUnits] = useState("");
  const [unitLabel, setUnitLabel] = useState("");
  const [unitsPerCell, setUnitsPerCell] = useState("");
  const [physEnabled, setPhysEnabled] = useState(false);
  const [physWidth, setPhysWidth] = useState("");
  const [physHeight, setPhysHeight] = useState("");
  const [physLabel, setPhysLabel] = useState("");

  useEffect(() => {
    setScaleEnabled(map?.scale?.enabled ?? false);
    setUnits(
      map?.scale?.unitsPerWorldUnit !== undefined ? String(map.scale.unitsPerWorldUnit) : "",
    );
    setUnitLabel(map?.scale?.unitLabel ?? "");
    setUnitsPerCell(map?.scale?.unitsPerCell !== undefined ? String(map.scale.unitsPerCell) : "");
    setPhysEnabled(map?.physicalSize !== undefined);
    setPhysWidth(map?.physicalSize !== undefined ? String(map.physicalSize.width) : "");
    setPhysHeight(map?.physicalSize !== undefined ? String(map.physicalSize.height) : "");
    setPhysLabel(map?.physicalSize?.unitLabel ?? "");
  }, [map?.id, map?.scale, map?.physicalSize]);

  if (!map) return null;

  const parent = map.parentId ? project.maps[map.parentId] : null;

  const commitScale = (enabled: boolean, unitsValue: string, labelValue: string, perCellValue: string) => {
    if (!enabled) {
      setScale(map.id, undefined);
      return;
    }
    const n = Number(unitsValue);
    const perCell = Number(perCellValue);
    const scale: MapScale = {
      enabled: true,
      unitsPerWorldUnit: Number.isFinite(n) && n > 0 ? n : undefined,
      unitLabel: labelValue.trim() || undefined,
      unitsPerCell: Number.isFinite(perCell) && perCell > 0 ? perCell : undefined,
    };
    setScale(map.id, scale);
  };

  // Фикс F6: физический размер карты. Мировой охват при первой установке —
  // по содержимому карты, иначе текущий вид, иначе дефолт; дальнейшие правки
  // охват не трогают (он уже привязан).
  const commitPhysicalSize = (enabled: boolean, w: string, h: string, label: string) => {
    if (!enabled) {
      setPhysicalSize(map.id, undefined);
      return;
    }
    const wn = Number(w);
    const hn = Number(h);
    if (!Number.isFinite(wn) || wn <= 0 || !Number.isFinite(hn) || hn <= 0) return;
    const existing = map.physicalSize;
    let world: { worldWidth: number; worldHeight: number };
    if (existing) {
      world = { worldWidth: existing.worldWidth, worldHeight: existing.worldHeight };
    } else {
      const bbox = contentBBox(map);
      const view = useAppStore.getState().generationViewport;
      world =
        bbox !== null
          ? { worldWidth: bbox.width, worldHeight: bbox.height }
          : view && view.zoom > 0
            ? { worldWidth: view.w / view.zoom, worldHeight: view.h / view.zoom }
            : { worldWidth: 1200, worldHeight: 900 };
    }
    const ps: PhysicalMapSize = {
      width: wn,
      height: hn,
      ...(label.trim() ? { unitLabel: label.trim() } : null),
      worldWidth: Math.max(1, Math.round(world.worldWidth)),
      worldHeight: Math.max(1, Math.round(world.worldHeight)),
    };
    setPhysicalSize(map.id, ps);
  };

  return (
    <>
      <h2>Карта</h2>
      <div className="field">
        <label>Название</label>
        <input
          key={`${map.id}:${map.name}`}
          type="text"
          defaultValue={map.name}
          onBlur={(e) => renameMapById(map.id, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
      </div>
      <div className="field">
        <label>ID</label>
        <div className="value">{map.id}</div>
      </div>
      <div className="field">
        <label>Родительская карта</label>
        <div className="value">{parent ? parent.name : "— (корневая)"}</div>
      </div>
      <div className="field">
        <label>Дочерние карты</label>
        <div className="value">{countChildren(project, map.id)}</div>
      </div>
      <div className="field">
        <label>Сущностей на карте</label>
        <div className="value">{map.entities.length}</div>
      </div>

      <h2>Размер и масштаб</h2>
      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={physEnabled}
            onChange={(e) => {
              setPhysEnabled(e.target.checked);
              commitPhysicalSize(e.target.checked, physWidth, physHeight, physLabel);
            }}
          />{" "}
          Задать размер карты
        </label>
      </div>
      {physEnabled && (
        <>
          <div className="field">
            <label>Размер карты (ширина × высота)</label>
            <div className="row">
              <input
                type="number"
                min={0}
                value={physWidth}
                placeholder="20"
                title="Ширина"
                onChange={(e) => setPhysWidth(e.target.value)}
                onBlur={() => commitPhysicalSize(true, physWidth, physHeight, physLabel)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
              />
              <input
                type="number"
                min={0}
                value={physHeight}
                placeholder="20"
                title="Высота"
                onChange={(e) => setPhysHeight(e.target.value)}
                onBlur={() => commitPhysicalSize(true, physWidth, physHeight, physLabel)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
              />
            </div>
          </div>
          <div className="field">
            <label>Единицы (км, м, мили, сектора…)</label>
            <input
              type="text"
              value={physLabel}
              placeholder="км"
              onChange={(e) => setPhysLabel(e.target.value)}
              onBlur={() => commitPhysicalSize(true, physWidth, physHeight, physLabel)}
            />
          </div>
          {map.physicalSize && (
            <>
              <div className="hint">
                Охват {fmtPhysical(map.physicalSize.worldWidth)}×
                {fmtPhysical(map.physicalSize.worldHeight)} усл. ед.; 1 усл. ед. ={" "}
                {fmtPhysical(physicalUnitsPerWorld(map.physicalSize))} {mapUnitLabel(map)}.
              </div>
              {map.grid?.enabled && (
                <div className="hint">
                  Клетка = {fmtPhysical(physicalUnitsPerWorld(map.physicalSize) * map.grid.size)}{" "}
                  {mapUnitLabel(map)}; всего{" "}
                  {fmtPhysical(map.physicalSize.worldWidth / map.grid.size)}×
                  {fmtPhysical(map.physicalSize.worldHeight / map.grid.size)} клеток при текущей
                  сетке.
                </div>
              )}
              {physicalSizeConflictsScale(map) && (
                <div className="hint">
                  Размер карты не совпадает с заданным ниже масштабом — пересчитайте масштаб из
                  размера или скорректируйте вручную.
                </div>
              )}
              <div className="buttons">
                <button
                  title="Масштаб (единицы на условную единицу и на клетку) будет вычислен из размера карты"
                  onClick={() => {
                    const ps = map.physicalSize;
                    if (ps) setScale(map.id, scaleFromPhysicalSize(ps, map.grid));
                  }}
                >
                  Пересчитать масштаб из размера
                </button>
              </div>
            </>
          )}
        </>
      )}
      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={scaleEnabled}
            onChange={(e) => {
              setScaleEnabled(e.target.checked);
              commitScale(e.target.checked, units, unitLabel, unitsPerCell);
            }}
          />{" "}
          Задать масштаб вручную
        </label>
      </div>
      {scaleEnabled && (
        <>
          <div className="field">
            <label>Единиц на условную единицу холста</label>
            <input
              type="number"
              min={0}
              value={units}
              onChange={(e) => setUnits(e.target.value)}
              onBlur={() => commitScale(true, units, unitLabel, unitsPerCell)}
            />
          </div>
          <div className="field">
            <label>Подпись единиц (км, м, мили, сектора…)</label>
            <input
              type="text"
              value={unitLabel}
              placeholder="км"
              onChange={(e) => setUnitLabel(e.target.value)}
              onBlur={() => commitScale(true, units, unitLabel, unitsPerCell)}
            />
          </div>
          <div className="field">
            <label>Единиц на клетку сетки (для рулетки)</label>
            <input
              type="number"
              min={0}
              value={unitsPerCell}
              placeholder="не задано"
              onChange={(e) => setUnitsPerCell(e.target.value)}
              onBlur={() => commitScale(true, units, unitLabel, unitsPerCell)}
            />
          </div>
        </>
      )}

      <GridSection mapId={map.id} grid={map.grid} />
      <UnderlaySection mapId={map.id} />
      <BattleSection mapId={map.id} />
      <div className="hint">
        Чтобы создать локацию, включите инструмент «Добавить локацию» и кликните по холсту.
      </div>
    </>
  );
}

function GridSection({ mapId, grid }: { mapId: string; grid: GridSettings | undefined }) {
  const setGrid = useAppStore((s) => s.setGrid);
  // Фикс F6: физический размер клетки из размера карты/масштаба.
  const cellPhysNote = useAppStore((s) => {
    const m = s.project.maps[mapId];
    if (!m) return null;
    const upc = mapUnitsPerCell(m);
    return upc !== undefined ? `1 клетка = ${fmtPhysical(upc)} ${mapUnitLabel(m)}` : null;
  });
  const [enabled, setEnabled] = useState(grid?.enabled ?? false);
  const [type, setType] = useState<GridSettings["type"]>(grid?.type ?? "square");
  const [size, setSize] = useState(grid?.size !== undefined ? String(grid.size) : "50");
  const [color, setColor] = useState(grid?.color ?? "#8a93a8");
  const [opacity, setOpacity] = useState(grid?.opacity ?? 0.35);
  const [showCoords, setShowCoords] = useState(grid?.showCoords ?? false);
  const [snap, setSnap] = useState(grid?.snap ?? false);

  useEffect(() => {
    setEnabled(grid?.enabled ?? false);
    setType(grid?.type ?? "square");
    setSize(grid?.size !== undefined ? String(grid.size) : "50");
    setColor(grid?.color ?? "#8a93a8");
    setOpacity(grid?.opacity ?? 0.35);
    setShowCoords(grid?.showCoords ?? false);
    setSnap(grid?.snap ?? false);
  }, [mapId, grid]);

  const commit = (patch: Partial<GridSettings>) => {
    const n = Number(size);
    const next: GridSettings = {
      enabled,
      type,
      size: Number.isFinite(n) && n >= 1 ? n : 50,
      color: color || "#8a93a8",
      opacity,
      showCoords,
      snap,
      ...patch,
    };
    setGrid(mapId, next);
  };

  return (
    <>
      <h2>Сетка</h2>
      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => {
              setEnabled(e.target.checked);
              commit({ enabled: e.target.checked });
            }}
          />{" "}
          Показывать сетку
        </label>
      </div>
      {enabled && (
        <>
          <div className="field">
            <label>Тип сетки</label>
            <select
              value={type}
              onChange={(e) => {
                const v = e.target.value === "hex" ? "hex" : "square";
                setType(v);
                commit({ type: v });
              }}
            >
              <option value="square">Квадратная</option>
              <option value="hex">Гексагональная</option>
            </select>
          </div>
          <div className="field">
            <label>Размер ячейки (усл. ед.)</label>
            <input
              type="number"
              min={1}
              value={size}
              onChange={(e) => setSize(e.target.value)}
              onBlur={() => commit({})}
            />
          </div>
          {cellPhysNote && <div className="hint">{cellPhysNote} (по масштабу карты)</div>}
          <div className="field">
            <label>Цвет линий</label>
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              onBlur={() => commit({})}
            />
          </div>
          <div className="field">
            <label>Прозрачность: {Math.round(opacity * 100)}%</label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={opacity}
              onChange={(e) => {
                const v = Number(e.target.value);
                setOpacity(v);
                commit({ opacity: v });
              }}
            />
          </div>
          <div className="field">
            <label>
              <input
                type="checkbox"
                checked={showCoords}
                onChange={(e) => {
                  setShowCoords(e.target.checked);
                  commit({ showCoords: e.target.checked });
                }}
              />{" "}
              Подписи координат
            </label>
          </div>
          <div className="field">
            <label>
              <input
                type="checkbox"
                checked={snap}
                onChange={(e) => {
                  setSnap(e.target.checked);
                  commit({ snap: e.target.checked });
                }}
              />{" "}
              Привязка объектов к сетке (снап)
            </label>
          </div>
        </>
      )}
    </>
  );
}

function MarkerInspector() {
  const marker = useSelectedMarker();
  const project = useAppStore((s) => s.project);
  const activeMapId = useAppStore((s) => s.activeMapId);
  const renameSelectedMarker = useAppStore((s) => s.renameSelectedMarker);
  const moveMarker = useAppStore((s) => s.moveMarker);
  const openMap = useAppStore((s) => s.openMap);
  const openLocationGeneration = useAppStore((s) => s.openLocationGeneration);
  const deleteSelectedMarker = useAppStore((s) => s.deleteSelectedMarker);
  const setMarkerKindById = useAppStore((s) => s.setMarkerKindById);
  const setMarkerIconById = useAppStore((s) => s.setMarkerIconById);
  const updateMarkerLabelById = useAppStore((s) => s.updateMarkerLabelById);
  const setMarkerPlayerVisibleById = useAppStore((s) => s.setMarkerPlayerVisibleById);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const labelRef = useRef<HTMLInputElement>(null);

  if (!marker) return null;
  const target = project.maps[marker.targetMapId];
  const profile = project.profileSnapshot;
  const profileKinds = profile?.locationKinds ?? [];
  const profileName = profile?.name ?? "";

  return (
    <>
      <h2>Маркер локации</h2>
      <div className="field">
        <label>Название</label>
        <input
          ref={labelRef}
          key={`${marker.id}:${marker.label}`}
          type="text"
          defaultValue={marker.label}
          onBlur={(e) => renameSelectedMarker(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
      </div>
      <div className="field">
        <label>Связанная карта</label>
        <div className="value">{target ? target.name : "— (карта не найдена)"}</div>
      </div>
      {profileKinds.length > 0 && (
        <div className="field">
          <label>Вид локации (из профиля «{profileName}»)</label>
          <select
            className="select"
            value={marker.kindId ?? ""}
            onChange={(e) => setMarkerKindById(activeMapId, marker.id, e.target.value || undefined)}
          >
            <option value="">— без вида —</option>
            {profileKinds.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>
          <div className="hint">
            «Сгенерировать локацию» использует архетип, параметры, типы и правила имён выбранного вида.
          </div>
        </div>
      )}
      <div className="field">
        <label>Иконка (библиотека иконок)</label>
        <div className="row">
          <IconPreview iconId={marker.iconId} size={26} />
          <select
            className="select"
            value={marker.iconId ?? ""}
            onChange={(e) => setMarkerIconById(activeMapId, marker.id, e.target.value || undefined)}
          >
            <option value="">— без иконки —</option>
            {catalogIcons().map((i) => (
              <option key={i.id} value={i.id}>
                {GLYPH_NAMES[i.glyph]} · {MOUNT_NAMES[i.mount]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={marker.labelShow !== false}
            onChange={(e) => updateMarkerLabelById(activeMapId, marker.id, { labelShow: e.target.checked })}
          />{" "}
          Подпись на холсте
        </label>
      </div>
      {marker.labelShow !== false && (
        <div className="field-row">
          <div className="field">
            <label>Положение</label>
            <select
              value={marker.labelPos === "below" ? "below" : "above"}
              onChange={(e) =>
                updateMarkerLabelById(activeMapId, marker.id, {
                  labelPos: e.target.value === "below" ? "below" : "above",
                })
              }
            >
              <option value="above">Над маркером</option>
              <option value="below">Под маркером</option>
            </select>
          </div>
          <div className="field">
            <label>Размер</label>
            <input
              key={`${marker.id}:ls:${marker.labelSize ?? 12}`}
              type="number"
              min={8}
              max={32}
              defaultValue={marker.labelSize ?? 12}
              onBlur={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 8) updateMarkerLabelById(activeMapId, marker.id, { labelSize: v });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </div>
        </div>
      )}
      <div className="field">
        <label>ID маркера</label>
        <div className="value">{marker.id}</div>
      </div>
      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={marker.playerVisible !== false}
            onChange={(e) => setMarkerPlayerVisibleById(activeMapId, marker.id, e.target.checked)}
          />{" "}
          Показывать игрокам
        </label>
        {marker.playerVisible === false && (
          <div className="hint">Скрыт от игроков: в окне игрока не передаётся вовсе.</div>
        )}
      </div>
      <div className="field">
        <label>Координаты на карте «{project.maps[activeMapId]?.name ?? ""}»</label><div className="row">
          <input
            key={`${marker.id}:x:${marker.x}`}
            type="number"
            defaultValue={Math.round(marker.x)}
            title="X"
            onBlur={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v !== marker.x) moveMarker(marker.id, v, marker.y);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
          />
          <input
            key={`${marker.id}:y:${marker.y}`}
            type="number"
            defaultValue={Math.round(marker.y)}
            title="Y"
            onBlur={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v !== marker.y) moveMarker(marker.id, marker.x, v);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
          />
        </div>
      </div>

      <div className="buttons">
        <button
          disabled={!target}
          onClick={() => {
            if (target) openMap(target.id);
          }}
        >
          Открыть локацию
        </button>
        <button
          disabled={!target}
          title="Открыть локацию и предзаполнить панель генерации (зерно выводится из родительской карты)"
          onClick={() => {
            if (target) openLocationGeneration(target.id, marker.id);
          }}
        >
          Сгенерировать локацию
        </button>
        <button onClick={() => labelRef.current?.focus()}>Переименовать</button>
        <button className="danger" onClick={() => setConfirmDelete(true)}>
          Удалить маркер
        </button>
      </div>
      <div className="hint">
        Удаление перенесёт маркер в архив: связанная карта останется в дереве, а маркер можно
        будет восстановить на прежнем месте через кнопку «Архив» в тулбаре.
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Удалить маркер?"
        message={`Маркер «${marker.label}» будет перенесён в архив. Связанная карта «${target?.name ?? ""}» останется в дереве проекта. Восстановить маркер можно через кнопку «Архив» или отменой Ctrl+Z.`}
        confirmLabel="Удалить маркер"
        danger
        onConfirm={() => {
          setConfirmDelete(false);
          deleteSelectedMarker();
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

function PrimitiveInspector() {
  const primitive = useSelectedPrimitive();
  const project = useAppStore((s) => s.project);
  const activeMapId = useAppStore((s) => s.activeMapId);
  const updatePrimitiveProps = useAppStore((s) => s.updatePrimitiveProps);
  const deletePrimitiveById = useAppStore((s) => s.deletePrimitiveById);
  const clearSelection = useAppStore((s) => s.clearSelection);
  const adjustLabelFontSize = useAppStore((s) => s.adjustLabelFontSize);
  const rotatePrimitiveBy = useAppStore((s) => s.rotatePrimitiveBy);
  const copySelectedPrimitive = useAppStore((s) => s.copySelectedPrimitive);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!primitive) return null;
  const suitableTypes = project.legend.filter((t) => t.shape === primitive.kind);
  const type = legendTypeById(project, primitive.typeId);
  const mapName = project.maps[activeMapId]?.name ?? "";
  const kindName = SHAPE_NAME[primitive.kind];

  const geometry =
    primitive.kind === "line"
      ? `Точек: ${primitive.points.length}`
      : primitive.kind === "area"
        ? `Вершин: ${primitive.points.length}`
        : `x: ${Math.round(primitive.x)}, y: ${Math.round(primitive.y)}`;

  return (
    <>
      <h2>Примитив ({kindName})</h2>
      <div className="field">
        <label>Название</label>
        <input
          key={`${primitive.id}:${primitive.name}`}
          type="text"
          defaultValue={primitive.name}
          onBlur={(e) => updatePrimitiveProps(activeMapId, primitive.id, { name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
      </div>

      <div className="field">
        <label>Тип легенды (форма «{kindName}»)</label>
        {suitableTypes.length === 0 ? (
          <div className="value">Нет типов формы «{kindName}» — создайте тип в панели легенды.</div>
        ) : (
          <select
            className="select"
            value={primitive.typeId}
            onChange={(e) => updatePrimitiveProps(activeMapId, primitive.id, { typeId: e.target.value })}
          >
            {suitableTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.visible ? "" : " (скрыт)"}
              </option>
            ))}
          </select>
        )}
        {type && (
          <div className="hint">
            Стиль: {type.color}, прозрачность {Math.round(type.opacity * 100)}%, толщина {type.strokeWidth}
            {type.strokeStyle === "dashed" ? ", пунктир" : ""}.
          </div>
        )}
      </div>

      {primitive.kind === "label" && (
        <>
          <div className="field">
            <label>Текст подписи</label>
            <input
              key={`${primitive.id}:text:${primitive.text}`}
              type="text"
              defaultValue={primitive.text}
              onBlur={(e) => updatePrimitiveProps(activeMapId, primitive.id, { text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </div>
          <div className="field">
            <label>Размер шрифта (8–72)</label>
            <div className="row">
              <button
                title="Уменьшить (−)"
                disabled={primitive.fontSize <= 8}
                onClick={() => adjustLabelFontSize(primitive.id, -2)}
              >
                −
              </button>
              <input
                key={`${primitive.id}:font:${primitive.fontSize}`}
                type="number"
                min={8}
                max={72}
                defaultValue={primitive.fontSize}
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) {
                    updatePrimitiveProps(activeMapId, primitive.id, { fontSize: v });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
              />
              <button
                title="Увеличить (+)"
                disabled={primitive.fontSize >= 72}
                onClick={() => adjustLabelFontSize(primitive.id, 2)}
              >
                +
              </button>
            </div>
            <div className="hint">Или выберите подпись и жмите + / −.</div>
          </div>
        </>
      )}

      <div className="field">
        <label>Геометрия на карте «{mapName}»</label>
        <div className="value">{geometry}</div>
      </div>

      {(primitive.kind === "line" || primitive.kind === "area") && (
        <div className="field">
          <label>Поворот вокруг центра (ручка над фигурой на холсте)</label>
          <div className="row">
            <button title="−45°" onClick={() => rotatePrimitiveBy(primitive.id, (-45 * Math.PI) / 180)}>
              −45°
            </button>
            <button title="−15°" onClick={() => rotatePrimitiveBy(primitive.id, (-15 * Math.PI) / 180)}>
              −15°
            </button>
            <button title="+15°" onClick={() => rotatePrimitiveBy(primitive.id, (15 * Math.PI) / 180)}>
              +15°
            </button>
            <button title="+45°" onClick={() => rotatePrimitiveBy(primitive.id, (45 * Math.PI) / 180)}>
              +45°
            </button>
          </div>
          <div className="hint">Вершины фигуры можно таскать; двойной клик по ребру добавляет вершину.</div>
        </div>
      )}

      <div className="field">
        <label>Заметка</label>
        <textarea
          key={`${primitive.id}:note:${primitive.note}`}
          className="textarea"
          rows={3}
          defaultValue={primitive.note}
          placeholder="Произвольная заметка мастера"
          onBlur={(e) => updatePrimitiveProps(activeMapId, primitive.id, { note: e.target.value })}
        />
      </div>

      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={primitive.visible}
            onChange={(e) => updatePrimitiveProps(activeMapId, primitive.id, { visible: e.target.checked })}
          />{" "}
          Видимый
        </label>
        <label>
          <input
            type="checkbox"
            checked={primitive.locked}
            onChange={(e) => updatePrimitiveProps(activeMapId, primitive.id, { locked: e.target.checked })}
          />{" "}
          Заблокирован (нельзя двигать и удалять)
        </label>
        <label>
          <input
            type="checkbox"
            checked={primitive.playerVisible !== false}
            onChange={(e) => updatePrimitiveProps(activeMapId, primitive.id, { playerVisible: e.target.checked })}
          />{" "}
          Показывать игрокам
        </label>
        {primitive.playerVisible === false && (
          <div className="hint">Скрыт от игроков: в окне игрока не передаётся вовсе.</div>
        )}
      </div>

      <div className="buttons">
        <button onClick={copySelectedPrimitive} title="Ctrl+C — копировать, Ctrl+V — вставить">
          Копировать
        </button>
        <button disabled={primitive.locked} onClick={() => setConfirmDelete(true)}>
          Удалить примитив
        </button>
        <button onClick={clearSelection}>Снять выделение</button>
      </div>
      <div className="hint">
        Удаление восстанавливается через журнал: Ctrl+Z или кнопка в панели «История».
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Удалить примитив?"
        message={`${kindName[0].toUpperCase() + kindName.slice(1)} «${primitive.name}» будет удалена с карты «${mapName}». Восстановить её можно через панель «История» или Ctrl+Z.`}
        confirmLabel="Удалить"
        danger
        onConfirm={() => {
          setConfirmDelete(false);
          deletePrimitiveById(activeMapId, primitive.id);
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

/* ---------- Токены (итерация 10.5) ---------- */

function TokenInspector({ tokenId }: { tokenId: string }) {
  const token = useAppStore((s) => {
    const map = s.project.maps[s.activeMapId];
    return (map?.tokens ?? []).find((t) => t.id === tokenId) ?? null;
  });
  const states = useAppStore((s) => s.project.tokenStates ?? []);
  const updateTokenProps = useAppStore((s) => s.updateTokenProps);
  const deleteTokenById = useAppStore((s) => s.deleteTokenById);
  const duplicateTokenById = useAppStore((s) => s.duplicateTokenById);
  const squadTokensById = useAppStore((s) => s.squadTokensById);
  const splitTokenStackById = useAppStore((s) => s.splitTokenStackById);
  const stackSameTokensById = useAppStore((s) => s.stackSameTokensById);
  const createTokenState = useAppStore((s) => s.createTokenState);
  const removeTokenState = useAppStore((s) => s.removeTokenState);
  const clearSelection = useAppStore((s) => s.clearSelection);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newStateName, setNewStateName] = useState("");

  if (!token) return null;
  const baseIds = new Set(["stand", "lie", "dead"]);

  const addState = () => {
    const name = newStateName.trim();
    if (!name) return;
    createTokenState({
      id: crypto.randomUUID(),
      name,
      rotation: 0,
      grayscale: false,
    });
    setNewStateName("");
  };

  return (
    <>
      <h2>Токен</h2>
      <div className="field">
        <TokenPreview spec={token.spec} size={64} />
      </div>
      <div className="field">
        <label>Название</label>
        <input
          key={`${token.id}:${token.name}`}
          type="text"
          defaultValue={token.name}
          onBlur={(e) => updateTokenProps(token.id, { name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
      </div>

      <div className="field">
        <label>Состояние (быстрая смена)</label>
        <div className="row wrap">
          {states.map((st) => (
            <button
              key={st.id}
              className={`mini${token.stateId === st.id ? " active" : ""}`}
              onClick={() => updateTokenProps(token.id, { stateId: st.id })}
            >
              {st.name}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label>Количество (стек)</label>
        <input
          key={`${token.id}:count:${token.count ?? 1}`}
          type="number"
          min={1}
          max={999}
          defaultValue={token.count ?? 1}
          onBlur={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v >= 1 && v !== (token.count ?? 1)) {
              updateTokenProps(token.id, { count: v });
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
      </div>

      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={token.labelShow !== false}
            onChange={(e) => updateTokenProps(token.id, { labelShow: e.target.checked })}
          />{" "}
          Подпись на холсте
        </label>
      </div>
      {token.labelShow !== false && (
        <div className="field-row">
          <div className="field">
            <label>Положение</label>
            <select
              value={token.labelPos === "below" ? "below" : "above"}
              onChange={(e) =>
                updateTokenProps(token.id, { labelPos: e.target.value === "below" ? "below" : "above" })
              }
            >
              <option value="above">Над токеном</option>
              <option value="below">Под токеном</option>
            </select>
          </div>
          <div className="field">
            <label>Размер</label>
            <input
              key={`${token.id}:ls:${token.labelSize ?? 11}`}
              type="number"
              min={8}
              max={32}
              defaultValue={token.labelSize ?? 11}
              onBlur={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 8) updateTokenProps(token.id, { labelSize: v });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </div>
        </div>
      )}

      <div className="field">
        <label>Поворот: {Math.round(token.rotation)}°</label>
        <div className="row">
          <input
            type="range"
            min={-180}
            max={180}
            step={5}
            value={token.rotation}
            onChange={(e) => updateTokenProps(token.id, { rotation: Number(e.target.value) })}
          />
          <button className="mini" title="Повернуть на 90°" onClick={() => updateTokenProps(token.id, { rotation: token.rotation + 90 })}>
            ⟳ 90°
          </button>
        </div>
      </div>

      <div className="field">
        <label>Размер в клетках</label>
        <input
          key={`${token.id}:size:${token.sizeCells}`}
          type="number"
          min={0.5}
          max={20}
          step={0.5}
          defaultValue={token.sizeCells}
          onBlur={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v > 0) updateTokenProps(token.id, { sizeCells: v });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
      </div>

      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={token.playerVisible !== false}
            onChange={(e) => updateTokenProps(token.id, { playerVisible: e.target.checked })}
          />{" "}
          Показывать игрокам
        </label>
        {token.playerVisible === false && (
          <div className="hint">Скрыт от игроков: в окно игрока не передаётся вовсе.</div>
        )}
      </div>

      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={token.locked}
            onChange={(e) => updateTokenProps(token.id, { locked: e.target.checked })}
          />{" "}
          Заблокировать (не перемещать и не удалять)
        </label>
      </div>

      <div className="buttons">
        <button onClick={() => duplicateTokenById(token.id)}>Дублировать</button>
        <button title="Оригинал + 3 копии квадратом" onClick={() => squadTokensById(token.id)}>
          Отряд ×4
        </button>
        <button
          disabled={(token.count ?? 1) <= 1}
          title="Развернуть стек в отдельные экземпляры по сетке"
          onClick={() => splitTokenStackById(token.id)}
        >
          Развернуть стек ({token.count ?? 1})
        </button>
        <button title="Собрать все однотипные токены карты в один стек" onClick={() => stackSameTokensById(token.id)}>
          Собрать однотипные в стек
        </button>
        <button className="danger" disabled={token.locked} onClick={() => setConfirmDelete(true)}>
          Удалить токен
        </button>
      </div>

      <h2>Свои состояния</h2>
      <div className="hint">
        Состояния — детерминированные трансформации базового образа (поворот, оттенок,
        обесцвечивание, бейдж), а не новые генерации.
      </div>
      <div className="row">
        <input
          type="text"
          placeholder="Новое состояние (например: оглушён)"
          value={newStateName}
          onChange={(e) => setNewStateName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") addState();
          }}
        />
        <button className="mini" onClick={addState} disabled={!newStateName.trim()}>
          Добавить
        </button>
      </div>
      {states
        .filter((st) => !baseIds.has(st.id))
        .map((st) => (
          <div className="row" key={st.id} style={{ marginTop: 4 }}>
            <span className="value" style={{ flex: 1 }}>
              {st.name}
            </span>
            <button className="mini" onClick={() => removeTokenState(st.id)}>
              Удалить
            </button>
          </div>
        ))}

      <div className="buttons" style={{ marginTop: 8 }}>
        <button onClick={clearSelection}>Снять выделение (Esc)</button>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Удалить токен с карты?"
        message={`Токен «${token.name}» будет удалён с карты. Отмена — Ctrl+Z, запись в журнале.`}
        confirmLabel="Удалить токен"
        danger
        onConfirm={() => {
          setConfirmDelete(false);
          deleteTokenById(token.id);
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

/* ---------- Подложка (итерация 11) ---------- */

/** Подложка: картинка под картой для обводки. Видна только мастеру. */
function UnderlaySection({ mapId }: { mapId: string }) {
  const underlay = useAppStore((s) => s.project.maps[mapId]?.underlay);
  const primitiveCount = useAppStore((s) => s.project.maps[mapId]?.primitives.length ?? 0);
  const setUnderlay = useAppStore((s) => s.setUnderlay);
  const updateUnderlayProps = useAppStore((s) => s.updateUnderlayProps);
  const setUnderlayPlayerVisibleById = useAppStore((s) => s.setUnderlayPlayerVisibleById);
  const vectorizeUnderlay = useAppStore((s) => s.vectorizeUnderlay);
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      useAppStore.setState({ status: "Файл больше 16 МБ — используйте изображение меньше" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onload = () => {
        // Фикс F14: новая подложка сразу занимает весь холст — тот же
        // целевой прямоугольник, что у кнопки «На всю карту» (фикс F5):
        // покрытие с сохранением пропорций и центрированием.
        const map = useAppStore.getState().project.maps[mapId];
        if (!map) return;
        const rect = underlayTargetRect(map, useAppStore.getState().generationViewport);
        const placement = fitUnderlayRect(
          { naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight },
          rect,
          true,
        );
        setUnderlay(mapId, {
          dataUrl,
          name: file.name,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          opacity: 0.5,
          visible: true,
          ...placement,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      };
      img.onerror = () => useAppStore.setState({ status: "Не удалось прочитать изображение" });
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  return (
    <>
      <h2>Подложка</h2>
      {!underlay ? (
        <>
          <div className="hint">
            Подложка — картинка под картой для обводки. Видна только вам: в окно игрока
            и в проекцию не передаётся.
          </div>
          <div className="buttons">
            <button onClick={() => fileRef.current?.click()}>Загрузить подложку…</button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            style={{ display: "none" }}
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </>
      ) : (
        <>
          <div className="field">
            <label>Файл</label>
            <div className="value">
              {underlay.name} ({underlay.naturalWidth}×{underlay.naturalHeight})
            </div>
          </div>
          <div className="field">
            <label>
              <input
                type="checkbox"
                checked={underlay.visible}
                onChange={(e) => updateUnderlayProps(mapId, { visible: e.target.checked })}
              />{" "}
              Показывать подложку (удобно отключать при обводке)
            </label>
          </div>
          <div className="field">
            <label>
              <input
                type="checkbox"
                checked={underlay.playerVisible === true}
                onChange={(e) => setUnderlayPlayerVisibleById(mapId, e.target.checked)}
              />{" "}
              Показывать игрокам — под туманом «ландшафт»
            </label>
            {underlay.playerVisible === true &&
              (() => {
                const mb = Math.round(dataUrlByteLength(underlay.dataUrl) / 1024 / 102.4) / 10;
                return (
                  <div className="hint">
                    В окно игрока передаётся копия растра с затемнёнными скрытыми туманом
                    областями (уменьшается автоматически при превышении лимита). Текущий
                    размер: {mb} МБ.
                  </div>
                );
              })()}
          </div>
          <div className="field">
            <label>Непрозрачность: {Math.round(underlay.opacity * 100)}%</label>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={underlay.opacity}
              onChange={(e) => updateUnderlayProps(mapId, { opacity: Number(e.target.value) })}
            />
          </div>
          <div className="field">
            <label>Ширина на карте (усл. ед.)</label>
            <input
              key={`${mapId}:uw:${underlay.worldWidth}`}
              type="number"
              min={10}
              defaultValue={underlay.worldWidth}
              onBlur={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) updateUnderlayProps(mapId, { worldWidth: v });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </div>
          <div className="field">
            <label>
              <input
                type="checkbox"
                checked={underlay.worldHeight === undefined}
                onChange={(e) => {
                  if (e.target.checked) {
                    // Вернуть высоту из пропорций картинки (ключ удаляется).
                    updateUnderlayProps(mapId, { worldHeight: undefined });
                  } else {
                    // Зафиксировать текущую высоту как явную — дальше она
                    // меняется независимо от ширины.
                    updateUnderlayProps(mapId, {
                      worldHeight: Math.max(10, Math.round(underlayWorldSize(underlay).height)),
                    });
                  }
                }}
              />{" "}
              Сохранять пропорции картинки
            </label>
          </div>
          <div className="field">
            <label>Высота на карте (усл. ед.)</label>
            <input
              key={`${mapId}:uh:${underlay.worldHeight ?? "auto"}`}
              type="number"
              min={10}
              disabled={underlay.worldHeight === undefined}
              defaultValue={Math.round(underlayWorldSize(underlay).height)}
              title={
                underlay.worldHeight === undefined
                  ? "Высота вычисляется из пропорций картинки — снимите галочку, чтобы задать вручную"
                  : undefined
              }
              onBlur={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) updateUnderlayProps(mapId, { worldHeight: v });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </div>
          <div className="field">
            <label>Координаты левого верхнего угла</label>
            <div className="row">
              <input
                key={`${mapId}:ux:${underlay.x}`}
                type="number"
                defaultValue={Math.round(underlay.x)}
                title="X"
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) updateUnderlayProps(mapId, { x: v });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
              />
              <input
                key={`${mapId}:uy:${underlay.y}`}
                type="number"
                defaultValue={Math.round(underlay.y)}
                title="Y"
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) updateUnderlayProps(mapId, { y: v });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
              />
            </div>
          </div>
          <div className="buttons">
            <button
              title="Растянуть подложку на всю карту: границы содержимого плюс 10% по краям; на пустой карте — текущий вид холста; при включённых пропорциях — покрытие с центрированием"
              onClick={() => {
                const map = useAppStore.getState().project.maps[mapId];
                if (!map) return;
                // Фикс F14: единая логика целевого прямоугольника (ядро).
                const rect = underlayTargetRect(map, useAppStore.getState().generationViewport);
                updateUnderlayProps(mapId, fitUnderlayRect(underlay, rect, underlay.worldHeight === undefined));
              }}
            >
              На всю карту
            </button>
            <button
              disabled={busy}
              title="Тёмные контуры подложки станут обычными редактируемыми линиями"
              onClick={() => {
                setBusy(true);
                void vectorizeUnderlay(mapId).finally(() => setBusy(false));
              }}
            >
              {busy ? "Векторизация…" : "Векторизовать контуры"}
            </button>
            <button className="danger" onClick={() => setConfirmDelete(true)}>
              Удалить подложку
            </button>
          </div>
          <ConfirmDialog
            open={confirmDelete}
            title="Удалить подложку?"
            message={`Картинка «${underlay.name}» будет удалена с карты. Примитивы на карте (${primitiveCount}, включая векторизованные контуры и ручную работу) сохранятся.`}
            confirmLabel="Удалить подложку"
            danger
            onConfirm={() => {
              setConfirmDelete(false);
              setUnderlay(mapId, undefined);
            }}
            onCancel={() => setConfirmDelete(false)}
          />
        </>
      )}
      <ImageModelBlock mapId={mapId} />
    </>
  );
}

/* ---------- Локальная нейросеть для подложек ---------- */

/**
 * Генерация подложки локальной моделью изображений (только 127.0.0.1,
 * opt-in). См. docs/LOCAL_IMAGE_MODEL.md. Ядро и генераторы от модели
 * не зависят: она рисует картинку, которую мастер обводит вручную.
 */

/* ---------- Генеративное поле боя (итерация 12) ---------- */

/** Поле боя на карте: параметры спеки и перегенерация. */
function BattleSection({ mapId }: { mapId: string }) {
  const battle = useAppStore((s) => s.project.maps[mapId]?.battle);
  const replaceable = useAppStore((s) => {
    const map = s.project.maps[mapId];
    if (!map?.battle) return 0;
    const gid = map.battle.generationId;
    return (
      map.primitives.filter((p) => p.origin === "generated" && p.generationId === gid && !p.locked).length +
      map.entities.filter((e) => e.origin === "generated" && e.generationId === gid).length
    );
  });
  const manualCount = useAppStore((s) => {
    const map = s.project.maps[mapId];
    if (!map) return 0;
    const gid = map.battle?.generationId;
    return (
      map.primitives.filter((p) => !(p.origin === "generated" && p.generationId === gid)).length +
      map.entities.filter((e) => !(e.origin === "generated" && e.generationId === gid)).length
    );
  });
  const regenerateBattleMap = useAppStore((s) => s.regenerateBattleMap);
  const [confirmRegen, setConfirmRegen] = useState(false);

  if (!battle) return null;
  const s = battle.spec;

  return (
    <>
      <h2>Поле боя</h2>
      <div className="field">
        <label>Участок родителя</label>
        <div className="value">
          центр ({Math.round(s.center.x)}, {Math.round(s.center.y)}), {Math.round(s.size.width)}×
          {Math.round(s.size.height)} ед.
        </div>
      </div>
      <div className="field">
        <label>Зерно</label>
        <div className="value">{s.seed}</div>
      </div>
      <div className="field">
        <label>Детализация</label>
        <div className="value">{Math.round(s.detail * 100)}%</div>
      </div>
      <div className="buttons">
        <button onClick={() => setConfirmRegen(true)}>Перегенерировать поле боя</button>
      </div>
      <ConfirmDialog
        open={confirmRegen}
        title="Перегенерировать поле боя?"
        message={`Будут заменены только сгенерированные примитивы и маркеры текущего поля боя: ${replaceable}. ` +
          `Ручная работа (примитивов и маркеров: ${manualCount}) и заблокированные объекты сохранятся. ` +
          `Тот же зерно — тот же результат.`}
        confirmLabel="Перегенерировать"
        onConfirm={() => {
          setConfirmRegen(false);
          regenerateBattleMap(mapId);
        }}
        onCancel={() => setConfirmRegen(false)}
      />
    </>
  );
}
function ImageModelBlock({ mapId }: { mapId: string }) {
  const settings = useAppStore((s) => s.imageModelSettings);
  const status = useAppStore((s) => s.imageModelStatus);
  const setImageModelSettings = useAppStore((s) => s.setImageModelSettings);
  const checkImageModelConnection = useAppStore((s) => s.checkImageModelConnection);
  const generateUnderlayFromModel = useAppStore((s) => s.generateUnderlayFromModel);
  const renderUnderlaySkeleton = useAppStore((s) => s.renderUnderlaySkeleton);
  const imageStyle = useAppStore((s) => s.imageStyle);
  const setImageStyle = useAppStore((s) => s.setImageStyle);
  const [prompt, setPrompt] = useState("");
  const [seedText, setSeedText] = useState("");
  const [busy, setBusy] = useState(false);
  const [useControlNet, setUseControlNet] = useState(false);
  const [cnMode, setCnMode] = useState<"lineart" | "scribble">("lineart");
  const [cnWeight, setCnWeight] = useState(1);
  const [cnIncludeGrid, setCnIncludeGrid] = useState(false);
  const [skeletonPreview, setSkeletonPreview] = useState<string | null>(null);

  const parsedSeed = seedText.trim() === "" ? undefined : Number(seedText);
  const seed = parsedSeed !== undefined && Number.isFinite(parsedSeed) && parsedSeed >= 0 ? Math.floor(parsedSeed) : undefined;

  const updateSkeletonPreview = async (includeGrid: boolean) => {
    const result = await renderUnderlaySkeleton(mapId, includeGrid);
    setSkeletonPreview(result?.dataUrl ?? null);
  };

  const generate = () => {
    setBusy(true);
    void generateUnderlayFromModel(mapId, prompt, {
      seed,
      style: imageStyle.trim() || undefined,
      controlNet: useControlNet ? { enabled: true, mode: cnMode, weight: cnWeight, includeGrid: cnIncludeGrid } : undefined,
    }).finally(() => setBusy(false));
  };

  return (
    <div className="image-model-block">
      <h2>Локальная нейросеть (картинки)</h2>
      <div className="hint">
        Генерация подложки локальной моделью изображений. Работает только с сервером на
        этом компьютере (127.0.0.1), полностью офлайн. Установка: docs/LOCAL_IMAGE_MODEL.md.
      </div>
      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => setImageModelSettings({ enabled: e.target.checked })}
          />{" "}
          Включить генерацию изображений
        </label>
      </div>
      {settings.enabled && (
        <>
          <div className="field">
            <label>Адрес локального сервера (только 127.0.0.1 / localhost)</label>
            <input
              type="text"
              key={settings.host}
              defaultValue={settings.host}
              onBlur={(e) => setImageModelSettings({ host: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </div>
          <div className="field">
            <label>Модель ControlNet (имя на сервере; пусто — режим каркаса недоступен)</label>
            <input
              type="text"
              key={settings.controlNetModel ?? ""}
              defaultValue={settings.controlNetModel ?? ""}
              placeholder="например: control_v11p_sd15_lineart"
              onBlur={(e) => setImageModelSettings({ controlNetModel: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </div>
          <div className="buttons">
            <button disabled={status === "checking"} onClick={() => void checkImageModelConnection()}>
              {status === "checking" ? "Проверка…" : "Проверить соединение"}
            </button>
          </div>
          <div className="field">
            <label>Стиль (свободный текст: LoRA, триггер-слово; без встроенных пресетов)</label>
            <input
              type="text"
              value={imageStyle}
              placeholder="например: <lora:my-style:0.7>"
              onChange={(e) => setImageStyle(e.target.value)}
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Зерно (пусто — случайное)</label>
              <input
                type="number"
                min={0}
                value={seedText}
                placeholder="случайно"
                onChange={(e) => setSeedText(e.target.value)}
              />
            </div>
            <div className="field">
              <label>&nbsp;</label>
              <button
                className="mini"
                title="Случайное зерно"
                onClick={() => setSeedText(String(Math.floor(Math.random() * 2 ** 31)))}
              >
                🎲 Случайное
              </button>
            </div>
          </div>
          <div className="field">
            <label>
              <input
                type="checkbox"
                checked={useControlNet}
                onChange={(e) => {
                  setUseControlNet(e.target.checked);
                  if (e.target.checked) void updateSkeletonPreview(cnIncludeGrid);
                  else setSkeletonPreview(null);
                }}
              />{" "}
              Из моих набросков (ControlNet)
            </label>
          </div>
          {useControlNet && (
            <>
              <div className="field-row">
                <div className="field">
                  <label>Режим</label>
                  <select value={cnMode} onChange={(e) => setCnMode(e.target.value === "scribble" ? "scribble" : "lineart")}>
                    <option value="lineart">lineart — контуры</option>
                    <option value="scribble">scribble — набросок</option>
                  </select>
                </div>
                <div className="field">
                  <label>Вес: {cnWeight.toFixed(1)}</label>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={cnWeight}
                    onChange={(e) => setCnWeight(Number(e.target.value))}
                  />
                </div>
              </div>
              <div className="field">
                <label>
                  <input
                    type="checkbox"
                    checked={cnIncludeGrid}
                    onChange={(e) => {
                      setCnIncludeGrid(e.target.checked);
                      void updateSkeletonPreview(e.target.checked);
                    }}
                  />{" "}
                  Включить сетку в каркас
                </label>
              </div>
              {skeletonPreview ? (
                <div className="field">
                  <label>Каркас из ваших примитивов</label>
                  <img className="skeleton-preview" src={skeletonPreview} alt="Каркас карты" />
                </div>
              ) : (
                <div className="hint">Каркас строится из примитивов текущей карты.</div>
              )}
            </>
          )}
          <div className="field">
            <label>Описание схемы для генерации</label>
            <textarea
              rows={3}
              placeholder="например: план здания с несколькими комнатами и коридорами, вид сверху"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </div>
          <div className="buttons">
            <button
              disabled={busy || !prompt.trim() || status !== "available" || (useControlNet && !(settings.controlNetModel ?? "").trim())}
              title={
                status !== "available"
                  ? "Сначала проверьте соединение — сервер должен отвечать"
                  : useControlNet && !(settings.controlNetModel ?? "").trim()
                    ? "Задайте имя модели ControlNet или отключите режим каркаса"
                    : "Сгенерировать картинку и подложить под карту"
              }
              onClick={generate}
            >
              {busy ? "Генерация…" : useControlNet ? "Сгенерировать из набросков" : "Сгенерировать подложку"}
            </button>
          </div>
          {status === "unavailable" && (
            <div className="hint">Сервер не отвечает. Запустите его локально — см. docs/LOCAL_IMAGE_MODEL.md.</div>
          )}
          <div className="hint">
            При недоступном ControlNet генерация автоматически повторится обычным способом
            (txt2img). Зерно результата показывается в статусе — вариант можно повторить.
          </div>
        </>
      )}
    </div>
  );
}
