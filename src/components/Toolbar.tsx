import { useEffect, useRef, useState } from "react";
import { useAppStore, type Tool } from "../state/store";
import ArchiveDialog from "./ArchiveDialog";
import PrimitivesDialog from "./PrimitivesDialog";
import ProfilesDialog from "./ProfilesDialog";
import TokensDialog from "./TokensDialog";
import ExportDialog from "./ExportDialog";
import ConfirmDialog from "./ConfirmDialog";

/** Нейтральные геометрические иконки инструментов (inline SVG, локальные). */
const TOOL_ICONS: Record<Tool, JSX.Element> = {
  select: (
    <svg viewBox="0 0 20 20"><path d="M5 3 L15 9 L10.5 10.5 L12.5 15.5 L10.5 16.5 L8.5 11.5 L5 14 Z" fill="currentColor" /></svg>
  ),
  point: (
    <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="4" fill="currentColor" /></svg>
  ),
  line: (
    <svg viewBox="0 0 20 20"><path d="M4 16 L9 6 L16 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
  ),
  area: (
    <svg viewBox="0 0 20 20"><path d="M4 14 L6 5 L15 6 L16 14 Z" stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round" /></svg>
  ),
  pen: (
    <svg viewBox="0 0 20 20"><path d="M3 15 Q6 4 9 10 T15 8 T18 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" /></svg>
  ),
  label: (
    <svg viewBox="0 0 20 20"><rect x="3" y="6" width="14" height="8" rx="2" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M6 10 h8" stroke="currentColor" strokeWidth="2" /></svg>
  ),
  "add-location": (
    <svg viewBox="0 0 20 20"><path d="M10 17 C6 12 4 10 4 7 a6 6 0 0 1 12 0 c0 3 -2 5 -6 10 Z" stroke="currentColor" strokeWidth="2" fill="none" /><circle cx="10" cy="7" r="2" fill="currentColor" /></svg>
  ),
  fog: (
    <svg viewBox="0 0 20 20"><circle cx="9" cy="8" r="4" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M3 15 h14 M5 18 h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
  ),
  ruler: (
    <svg viewBox="0 0 20 20"><rect x="3" y="8" width="14" height="5" rx="1" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M7 8 v3 M10 8 v3 M13 8 v3" stroke="currentColor" strokeWidth="1.5" /></svg>
  ),
  battle: (
    <svg viewBox="0 0 20 20"><rect x="3" y="3" width="14" height="14" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M10 3 v14 M3 10 h14" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" /></svg>
  ),
  delete: (
    <svg viewBox="0 0 20 20"><path d="M5 5 L15 15 M15 5 L5 15" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg>
  ),
};

const TOOLS: { id: Tool; label: string; title: string }[] = [
  { id: "select", label: "Выбор", title: "Выбор и перемещение (V); рамка — мультивыделение; Shift+клик — добавить к выбору" },
  { id: "point", label: "Точка", title: "Клик по холсту ставит точку (T)" },
  { id: "line", label: "Линия", title: "Клики ставят точки линии (L); Enter, двойной клик или Esc" },
  { id: "area", label: "Область", title: "Клики ставят вершины полигона (A); Enter, двойной клик, клик по первой вершине или Esc" },
  { id: "pen", label: "Перо", title: "Свободное рисование линии (P): зажмите и ведите; Esc — отменить" },
  { id: "label", label: "Подпись", title: "Клик по холсту открывает поле текста подписи (B)" },
  { id: "add-location", label: "Локация", title: "Клик по холсту создаёт маркер и дочернюю карту (M)" },
  { id: "fog", label: "Туман", title: "Кисть тумана войны (F): раскрыть/скрыть области по категориям" },
  { id: "ruler", label: "Рулетка", title: "Измерение расстояний (R): клики ставят точки, Esc — очистить. Видно только мастеру" },
  { id: "battle", label: "Поле боя", title: "Поле боя (G): копировать регион или сгенерировать" },
  { id: "delete", label: "Удаление", title: "Клик — удалить объект под курсором; рамка — удалить всё внутри (попадание: вершина или bbox примитива, центр маркера/токена)" },
];

/** Выпадающее меню тулбара: закрывается по клику вне и по Escape. */
function Menu({
  label,
  items,
}: {
  label: string;
  items: { label: string; title?: string; disabled?: boolean; onClick: () => void }[];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="menu" ref={ref}>
      <button className={open ? "active" : undefined} onClick={() => setOpen(!open)}>
        {label} ▾
      </button>
      {open && (
        <div className="menu-dropdown" role="menu">
          {items.map((item, i) => (
            <button
              key={i}
              role="menuitem"
              disabled={item.disabled}
              title={item.title}
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Toolbar() {
  const canUndo = useAppStore((s) => s.history.position >= 0);
  const canRedo = useAppStore(
    (s) => s.history.position < s.history.entries.length - 1,
  );
  const archiveCount = useAppStore((s) => s.project.markerArchive.length);
  const playerWindowOpen = useAppStore((s) => s.playerWindowOpen);
  const primitiveCount = useAppStore(
    (s) => s.project.maps[s.activeMapId]?.primitives.length ?? 0,
  );
  const canPaste = useAppStore((s) => s.clipboard !== null);
  const tool = useAppStore((s) => s.tool);
  // Сводка «что видит игрок» по активной карте (итерация 29, P2.9).
  const playerSummary = useAppStore((s) => {
    if (!s.playerWindowOpen) return null;
    const map = s.project.maps[s.activeMapId];
    if (!map) return null;
    const underlay = map.underlay
      ? map.underlay.playerVisible === true
        ? "подложка видна"
        : "подложка скрыта"
      : "без подложки";
    const categoryLabels = {
      landscape: "ландшафт",
      topography: "топография",
      objects: "объекты",
    } as const;
    const fogActive = map.fog
      ? (["landscape", "topography", "objects"] as const)
          .filter((c) => {
            const m = map.fog![c];
            return m.inverted || m.tiles.length > 0;
          })
          .map((c) => categoryLabels[c])
      : [];
    const tokensAll = map.tokens ?? [];
    const visibleTokens = tokensAll.filter((t) => t.playerVisible !== false).length;
    const hiddenCount =
      map.entities.filter((e) => e.playerVisible === false).length +
      map.primitives.filter((p) => p.playerVisible === false).length +
      tokensAll.filter((t) => t.playerVisible === false).length;
    return (
      `Что видит игрок (активная карта «${map.name}»): ${underlay}` +
      ` · туман: ${fogActive.length > 0 ? fogActive.join(", ") : "нет (всё раскрыто)"}` +
      ` · токенов видно: ${visibleTokens} из ${tokensAll.length}` +
      (hiddenCount > 0 ? ` · скрыто объектов: ${hiddenCount}` : "")
    );
  });
  const [confirmNew, setConfirmNew] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [primitivesOpen, setPrimitivesOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [tokensOpen, setTokensOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const store = useAppStore.getState();

  return (
    <div className="toolbar">
      <div className="toolbar-row">
        <Menu
          label="Проект"
          items={[
            {
              label: "Новый проект",
              onClick: () => {
                const s = useAppStore.getState();
                if (s.projectPath || s.history.entries.length > 0) setConfirmNew(true);
                else s.newProject();
              },
            },
            { label: "Открыть…", onClick: () => void store.openProject() },
            { label: "Сохранить", onClick: () => void store.saveProject() },
            { label: "Сохранить как…", onClick: () => void store.saveProjectAs() },
            { label: "Экспорт PNG…", onClick: () => setExportOpen(true) },
            { label: "Горячие клавиши (F1)", onClick: () => store.setHotkeysOpen(true) },
            { label: canPaste ? "Вставить (Ctrl+V)" : "Вставить", disabled: !canPaste, onClick: () => store.pastePrimitive() },
          ]}
        />
        <div className="sep" />
        <button disabled={!canUndo} onClick={() => store.undoChange()} title="Отменить (Ctrl+Z)">
          ↶ Отмена
        </button>
        <button disabled={!canRedo} onClick={() => store.redoChange()} title="Повторить (Ctrl+Y)">
          ↷ Повтор
        </button>
        <div className="sep" />
        <Menu
          label="Библиотека"
          items={[
            { label: `Архив удалённых маркеров (${archiveCount})`, disabled: archiveCount === 0, onClick: () => setArchiveOpen(true) },
            { label: `Список примитивов карты (${primitiveCount})`, disabled: primitiveCount === 0, onClick: () => setPrimitivesOpen(true) },
            { label: "Профили сеттинга…", onClick: () => setProfilesOpen(true) },
            { label: "База токенов…", onClick: () => setTokensOpen(true) },
          ]}
        />
        <button onClick={() => void store.togglePlayerWindow()}
          title="Открыть/скрыть окно игрока (только просмотр раскрытого)"
        >
          Окно игрока
        </button>
        {playerWindowOpen && (
          <span className="broadcast-indicator" title={playerSummary ?? "Трансляция в окно игрока активна"}>
            ● трансляция
          </span>
        )}
      </div>

      <div className="toolbar-row">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`tool-btn${tool === t.id ? " active" : ""}`}
            title={t.title}
            onClick={() => store.setTool(t.id)}
          >
            <span className="tool-icon">{TOOL_ICONS[t.id]}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      <ConfirmDialog
        open={confirmNew}
        title="Новый проект"
        message="Текущий проект будет закрыт. Если он не сохранён, изменения останутся только в автосохранении. Продолжить?"
        confirmLabel="Создать новый"
        danger
        onConfirm={() => {
          setConfirmNew(false);
          store.newProject();
        }}
        onCancel={() => setConfirmNew(false)}
      />
      <ArchiveDialog open={archiveOpen} onClose={() => setArchiveOpen(false)} />
      <PrimitivesDialog open={primitivesOpen} onClose={() => setPrimitivesOpen(false)} />
      <ProfilesDialog open={profilesOpen} onClose={() => setProfilesOpen(false)} />
      <TokensDialog open={tokensOpen} onClose={() => setTokensOpen(false)} />
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
    </div>
  );
}
