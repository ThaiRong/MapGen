import { useEffect } from "react";
import { useAppStore } from "./state/store";
import { countRegionContents } from "./core/project";
import { battleSizeWarning } from "./core/generation/battleDetail";
import { mapUnitsPerWorld } from "./core/physicalSize";
import Toolbar from "./components/Toolbar";
import Breadcrumbs from "./components/Breadcrumbs";
import LeftColumn from "./components/LeftColumn";
import CanvasView from "./components/CanvasView";
import RightColumn from "./components/RightColumn";
import StatusBar from "./components/StatusBar";
import ConfirmDialog from "./components/ConfirmDialog";
import HotkeysDialog from "./components/HotkeysDialog";

export default function App() {
  const branchConfirm = useAppStore((s) => s.branchConfirm);
  const resolveBranchOverwrite = useAppStore((s) => s.resolveBranchOverwrite);
  const battleRegionPreview = useAppStore((s) => s.battleRegionPreview);
  const battleGenSummary = useAppStore((s) => {
    const g = s.battleGen;
    if (!g.center) return null;
    const map = s.project.maps[s.activeMapId];
    if (!map) return null;
    const rect = {
      x: g.center.x - g.size.width / 2,
      y: g.center.y - g.size.height / 2,
      width: g.size.width,
      height: g.size.height,
    };
    const contents = countRegionContents(map, rect);
    const warning = battleSizeWarning(
      {
        center: g.center,
        size: g.size,
        targetUnitsPerCell: g.targetUnitsPerCell,
        seed: g.seed,
        detail: g.detail,
        typeMapping: g.typeMapping,
      },
      mapUnitsPerWorld(map),
    );
    return {
      mapName: map.name,
      rect,
      primitives: contents.primitives.length,
      markers: contents.markers.length,
      warning,
    };
  });
  const confirmBattleGenerate = useAppStore((s) => s.confirmBattleGenerate);
  const cancelBattleGenerate = useAppStore((s) => s.cancelBattleGenerate);
  const battleMapName = useAppStore((s) => {
    const map = s.project.maps[s.activeMapId];
    return map ? `${map.name} — сцена` : "";
  });
  const confirmBattleConversion = useAppStore((s) => s.confirmBattleConversion);
  const cancelBattleConversion = useAppStore((s) => s.cancelBattleConversion);
  const hotkeysOpen = useAppStore((s) => s.hotkeysOpen);
  const setHotkeysOpen = useAppStore((s) => s.setHotkeysOpen);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) useAppStore.getState().redoChange();
        else useAppStore.getState().undoChange();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        useAppStore.getState().redoChange();
        return;
      }
      // Справка по горячим клавишам (итерация 29): работает и из полей ввода.
      if (e.key === "F1") {
        e.preventDefault();
        const s = useAppStore.getState();
        s.setHotkeysOpen(!s.hotkeysOpen);
        return;
      }
      // Сохранение проекта (итерация 29): привычное Ctrl+S.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void useAppStore.getState().saveProject();
        return;
      }
      if (typing) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        const s = useAppStore.getState();
        if (s.selectedPrimitiveIds.length === 1) {
          e.preventDefault();
          s.copySelectedPrimitive();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        e.preventDefault();
        useAppStore.getState().pastePrimitive();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        const s = useAppStore.getState();
        if (s.selectedPrimitiveIds.length === 1) {
          e.preventDefault();
          s.duplicateSelectedPrimitive();
        }
        return;
      }
      // Навигация (итерация 14.4): Ctrl+0 — вся карта, Ctrl+1 — 100%.
      if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        useAppStore.getState().requestCameraFit();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "1") {
        e.preventDefault();
        useAppStore.getState().requestCameraZoom100();
        return;
      }
      // Горячие клавиши инструментов (итерация 14.4). Одиночные буквы —
      // после всех Ctrl-комбинаций, чтобы Ctrl+V и прочие не конфликтовали.
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const toolKey: Record<string, import("./state/store").Tool> = {
          v: "select",
          t: "point",
          l: "line",
          a: "area",
          p: "pen",
          b: "label",
          m: "add-location",
          f: "fog",
          r: "ruler",
          g: "battle",
        };
        const mapped = toolKey[e.key.toLowerCase()];
        if (mapped) {
          e.preventDefault();
          useAppStore.getState().setTool(mapped);
          return;
        }
      }

      if (!e.ctrlKey && !e.metaKey && (e.key === "+" || e.key === "=")) {
        const s = useAppStore.getState();
        if (s.selectedPrimitiveIds.length === 1) {
          const map = s.project.maps[s.activeMapId];
          const p = map?.primitives.find((x) => x.id === s.selectedPrimitiveIds[0]);
          if (p?.kind === "label") {
            e.preventDefault();
            s.adjustLabelFontSize(p.id, 2);
          }
        }
        return;
      }
      if (!e.ctrlKey && !e.metaKey && (e.key === "-" || e.key === "_")) {
        const s = useAppStore.getState();
        if (s.selectedPrimitiveIds.length === 1) {
          const map = s.project.maps[s.activeMapId];
          const p = map?.primitives.find((x) => x.id === s.selectedPrimitiveIds[0]);
          if (p?.kind === "label") {
            e.preventDefault();
            s.adjustLabelFontSize(p.id, -2);
          }
        }
        return;
      }

      if (e.key === "Enter") {
        const s = useAppStore.getState();
        if (s.drawingDraft) {
          e.preventDefault();
          s.finishDrawing();
        }
        return;
      }
      if (e.key === "Escape") {
        const s = useAppStore.getState();
        if (s.generationBoundsPick) {
          e.preventDefault();
          s.cancelGenerationBoundsPick();
          return;
        }
        if (s.battleRegionRect) {
          e.preventDefault();
          s.cancelBattleConversion();
          return;
        }
        if (s.battleGen.center || s.battleGen.rectPick) {
          e.preventDefault();
          s.cancelBattleGenerate();
          return;
        }
        if (s.tool === "ruler" && s.rulerPoints.length > 0) {
          e.preventDefault();
          s.rulerClear();
          return;
        }
        if (s.tokenPlacement) {
          e.preventDefault();
          s.cancelTokenPlacement();
          return;
        }
        if (s.labelDraft) {
          e.preventDefault();
          s.cancelLabelDraft();
          return;
        }
        if (s.drawingDraft) {
          e.preventDefault();
          s.cancelDrawing();
          return;
        }
        if (s.selectedTypeId) {
          e.preventDefault();
          s.selectLegendType(null);
          return;
        }
        if (s.selectedEntityId || s.selectedPrimitiveIds.length > 0) {
          e.preventDefault();
          s.clearSelection();
        }
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        const s = useAppStore.getState();
        if (s.selectedPrimitiveIds.length > 0) {
          e.preventDefault();
          s.requestDeleteSelectedPrimitives();
          return;
        }
        if (s.selectedTokenId) {
          e.preventDefault();
          s.deleteTokenById(s.selectedTokenId);
          return;
        }
        if (s.selectedEntityId) {
          e.preventDefault();
          s.deleteSelectedMarker();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="app">
      <header className="app-header">
        <Toolbar />
        <Breadcrumbs />
      </header>
      <div className="app-body">
        <LeftColumn />
        <CanvasView />
        <RightColumn />
      </div>
      <StatusBar />
      <HotkeysDialog open={hotkeysOpen} onClose={() => setHotkeysOpen(false)} />
      <Toasts />
      <GroupDeleteDialog />
      <AreaDeleteDialog />
      <ConfirmDialog
        open={branchConfirm !== null}
        title="Перезаписать отменённые действия?"
        message={
          branchConfirm === null
            ? ""
            : `Вы вернулись к более раннему состоянию. Выполнение действия перезапишет отменённую ветвь истории (${branchConfirm.futureCount} ${plural(branchConfirm.futureCount)}). Это нельзя будет отменить. Продолжить?`
        }
        confirmLabel="Перезаписать и выполнить"
        danger
        onConfirm={() => resolveBranchOverwrite(true)}
        onCancel={() => resolveBranchOverwrite(false)}
      />
      <ConfirmDialog
        open={battleRegionPreview !== null}
        title="Развернуть регион в баттл-сцену?"
        message={
          battleRegionPreview === null
            ? ""
            : `Будет создана дочерняя карта «${battleMapName}» с включённой сеткой. ` +
              `Исходная карта не изменится. Перенесутся копии: примитивов — ${battleRegionPreview.primitives}, ` +
              `маркеров — ${battleRegionPreview.markers}. Ручная работа сохранит свои признаки (origin, блокировки).`
        }
        confirmLabel="Создать сцену"
        onConfirm={confirmBattleConversion}
        onCancel={cancelBattleConversion}
      />
      <ConfirmDialog
        open={battleGenSummary !== null}
        title="Сгенерировать поле боя?"
        message={
          battleGenSummary === null
            ? ""
            : `Будет создана дочерняя карта «${battleGenSummary.mapName} — поле боя» с включённой сеткой. ` +
              `Участок ${battleGenSummary.rect.width}×${battleGenSummary.rect.height} ед. ` +
              `Примитивов родителя в участке: ${battleGenSummary.primitives}, маркеров: ${battleGenSummary.markers}. ` +
              `Их геометрия перейдёт в детализированный вид; родительская карта не изменится.` +
              (battleGenSummary.warning ? ` ${battleGenSummary.warning}` : "")
        }
        confirmLabel="Создать поле боя"
        danger={battleGenSummary?.warning != null}
        onConfirm={confirmBattleGenerate}
        onCancel={cancelBattleGenerate}
      />
    </div>
  );
}

function plural(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "действие";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return "действия";
  return "действий";
}

/* ---------- Тосты и подтверждения (итерация 15.5/15.4) ---------- */

function Toasts() {
  const toasts = useAppStore((s) => s.toasts);
  if (toasts.length === 0) return null;
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Одно подтверждение на удаление группы выделенных примитивов. */
function GroupDeleteDialog() {
  const confirm = useAppStore((s) => s.confirmGroupDelete);
  const cancel = useAppStore((s) => s.cancelGroupDelete);
  const confirmNow = useAppStore((s) => s.confirmGroupDeleteNow);
  if (!confirm) return null;
  return (
    <ConfirmDialog
      open
      title={`Удалить выбранные объекты (${confirm.count})?`}
      message={
        confirm.locked > 0
          ? `Будет удалено примитивов: ${confirm.count - confirm.locked}. Заблокированные (${confirm.locked}) будут пропущены. Отмена — Ctrl+Z.`
          : `Будет удалено примитивов: ${confirm.count}. Отмена — Ctrl+Z.`
      }
      confirmLabel="Удалить"
      danger
      onConfirm={confirmNow}
      onCancel={cancel}
    />
  );
}

/** Одно подтверждение удаления всего содержимого рамки (фикс F2). */
function AreaDeleteDialog() {
  const draft = useAppStore((s) => s.areaDeleteDraft);
  const cancel = useAppStore((s) => s.cancelAreaDelete);
  const confirm = useAppStore((s) => s.confirmAreaDeleteNow);
  if (!draft) return null;
  return (
    <ConfirmDialog
      open
      title="Удалить всё внутри области?"
      message={
        `Будет удалено: примитивов ${draft.primitiveIds.length}, маркеров ${draft.markerIds.length}, ` +
        `токенов ${draft.tokenIds.length}. ` +
        (draft.lockedSkipped > 0 ? `Заблокированные (${draft.lockedSkipped}) будут пропущены. ` : "") +
        "Маркеры перейдут в архив (восстановимы), их карты не удаляются. Отмена — Ctrl+Z."
      }
      confirmLabel="Удалить"
      danger
      onConfirm={confirm}
      onCancel={cancel}
    />
  );
}
