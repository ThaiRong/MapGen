import { useAppStore } from "../state/store";
import { formatPhysicalLength, mapUnitsPerWorld, mapUnitLabel } from "../core/physicalSize";

/**
 * Параметры инструмента «Баттл» (итерация 12): два режима —
 * «Копировать регион» (итерация 9.4, без изменений) и
 * «Сгенерировать поле боя»: центр кликом или рамкой, размер числом
 * или рамкой, зерно, детализация, масштаб и типы деталей.
 */
export default function BattleControls() {
  const battleMode = useAppStore((s) => s.battleMode);
  const setBattleMode = useAppStore((s) => s.setBattleMode);
  const battleGen = useAppStore((s) => s.battleGen);
  const patchBattleGen = useAppStore((s) => s.patchBattleGen);
  const beginBattleRectPick = useAppStore((s) => s.beginBattleRectPick);
  const cancelBattleGenerate = useAppStore((s) => s.cancelBattleGenerate);
  const legend = useAppStore((s) => s.project.legend);
  const mapName = useAppStore((s) => s.project.maps[s.activeMapId]?.name ?? "");
  const upw = useAppStore((s) => {
    const m = s.project.maps[s.activeMapId];
    return m ? mapUnitsPerWorld(m) : undefined;
  });
  const unitLabel = useAppStore((s) => {
    const m = s.project.maps[s.activeMapId];
    return m ? mapUnitLabel(m) : "ед";
  });

  const toKm = (worldUnits: number) =>
    upw && upw > 0 ? formatPhysicalLength(worldUnits, upw, unitLabel) : `${worldUnits} ед`;

  const typesFor = (shape: "area" | "line" | "point") =>
    legend.filter((t) => t.shape === shape);

  return (
    <div className="battle-controls">
      <div className="field">
        <label>Режим «Баттл»</label>
        <select
          value={battleMode}
          onChange={(e) => setBattleMode(e.target.value === "generate" ? "generate" : "copy")}
        >
          <option value="copy">Копировать регион (как есть)</option>
          <option value="generate">Сгенерировать поле боя</option>
        </select>
      </div>

      {battleMode === "copy" ? (
        <div className="hint">Выделите рамкой область — она развернётся в дочернюю карту копией.</div>
      ) : (
        <>
          <div className="hint">
            Кликните по холсту, чтобы задать центр поля боя{ battleGen.rectPick ? " (теперь выделите рамку)" : "" }.
          </div>
          <div className="field-row">
            <div className="field">
              <label>Ширина, ед. ({toKm(battleGen.size.width)})</label>
              <input
                type="number"
                min={4}
                value={battleGen.size.width}
                onChange={(e) =>
                  patchBattleGen({
                    size: { ...battleGen.size, width: Math.max(4, Number(e.target.value) || 4) },
                  })
                }
              />
            </div>
            <div className="field">
              <label>Высота, ед. ({toKm(battleGen.size.height)})</label>
              <input
                type="number"
                min={4}
                value={battleGen.size.height}
                onChange={(e) =>
                  patchBattleGen({
                    size: { ...battleGen.size, height: Math.max(4, Number(e.target.value) || 4) },
                  })
                }
              />
            </div>
          </div>
          <div className="buttons">
            <button className={battleGen.rectPick ? "active" : undefined} onClick={beginBattleRectPick}>
              Задать рамкой
            </button>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Зерно</label>
              <div className="seed-row">
                <input
                  type="text"
                  value={battleGen.seed}
                  onChange={(e) => patchBattleGen({ seed: e.target.value })}
                />
                <button
                  className="mini"
                  title="Случайное зерно"
                  onClick={() => patchBattleGen({ seed: `bf-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}` })}
                >
                  🎲
                </button>
              </div>
            </div>
            <div className="field">
              <label>Единиц на клетку сетки</label>
              <input
                type="number"
                min={0.1}
                step={0.5}
                value={battleGen.targetUnitsPerCell}
                onChange={(e) => patchBattleGen({ targetUnitsPerCell: Math.max(0.1, Number(e.target.value) || 5) })}
              />
            </div>
          </div>
          <div className="field">
            <label>Детализация: {Math.round(battleGen.detail * 100)}%</label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={battleGen.detail}
              onChange={(e) => patchBattleGen({ detail: Number(e.target.value) })}
            />
          </div>
          <div className="field">
            <label>Тип для областей деталей</label>
            <select
              value={battleGen.typeMapping.area}
              onChange={(e) => patchBattleGen({ typeMapping: { ...battleGen.typeMapping, area: e.target.value } })}
            >
              <option value="">— по умолчанию —</option>
              {typesFor("area").map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Тип для линий деталей</label>
            <select
              value={battleGen.typeMapping.line}
              onChange={(e) => patchBattleGen({ typeMapping: { ...battleGen.typeMapping, line: e.target.value } })}
            >
              <option value="">— по умолчанию —</option>
              {typesFor("line").map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Тип для точек деталей</label>
            <select
              value={battleGen.typeMapping.point}
              onChange={(e) => patchBattleGen({ typeMapping: { ...battleGen.typeMapping, point: e.target.value } })}
            >
              <option value="">— по умолчанию —</option>
              {typesFor("point").map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div className="buttons">
            {battleGen.center && (
              <button onClick={cancelBattleGenerate}>Отменить центр</button>
            )}
          </div>
          <div className="hint">
            {battleGen.center ? (
              "Проверьте рамку на холсте — открылось подтверждение создания поля боя."
            ) : (
              <>Карта «{mapName} — поле боя» будет сгенерирована из участка родителя. Родительская карта не изменится.</>
            )}
          </div>
        </>
      )}
    </div>
  );
}
