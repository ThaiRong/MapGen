import { useEffect, useMemo, useRef, useState } from "react";
import {
  GEAR_NAMES,
  HEADGEAR_NAMES,
  SILHOUETTE_NAMES,
  WEAPON_NAMES,
  renderTokenCommands,
  specFromSeed,
  specFromImage,
  trimImageData,
  tokenCommands,
  type TokenSpec,
} from "../core/tokens";
import { useAppStore } from "../state/store";
import ConfirmDialog from "./ConfirmDialog";
import TokenPreview from "./TokenPreview";
import NeuralTokenBlock from "./NeuralTokenBlock";
import ResizableModal from "./ResizableModal";

function newSeed(): string {
  return `t-${Math.floor(Math.random() * 0xffffffff).toString(36)}-${Date.now().toString(36)}`;
}

type SortMode = "manual" | "name" | "updated";

/**
 * База токенов и процедурный композитор (итерация 10.2/10.4).
 * Слева — список: поиск, фильтр по категории, сортировка, порядок;
 * справа — редактор/композитор с живым предпросмотром.
 */
export default function TokensDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tokenList = useAppStore((s) => s.tokenList);
  const refreshTokens = useAppStore((s) => s.refreshTokens);
  const saveToken = useAppStore((s) => s.saveToken);
  const deleteTokenSpec = useAppStore((s) => s.deleteTokenSpec);
  const startTokenPlacement = useAppStore((s) => s.startTokenPlacement);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<SortMode>("manual");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  // Импорт PNG/JPG: data URL → растр → обрезка однородных полей → база.
  const onImportFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      useAppStore.setState({ status: "Образ больше 4 МБ — уменьшите изображение" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const raster = ctx.getImageData(0, 0, w, h);
        const box = trimImageData({ width: w, height: h, data: raster.data });
        if (!box || (box.width === w && box.height === h)) {
          // Обрезка не нужна или изображение однородно — сохраняем как есть.
          const spec = specFromImage(
            crypto.randomUUID(),
            file.name.replace(/\.[^.]+$/, "") || "Импортированный образ",
            dataUrl,
            w,
            h,
            new Date().toISOString(),
          );
          saveToken(spec);
          setEditingId(spec.id);
          return;
        }
        const cropped = document.createElement("canvas");
        cropped.width = box.width;
        cropped.height = box.height;
        const cctx = cropped.getContext("2d");
        if (!cctx) return;
        cctx.drawImage(
          canvas,
          box.x,
          box.y,
          box.width,
          box.height,
          0,
          0,
          box.width,
          box.height,
        );
        const spec = specFromImage(
          crypto.randomUUID(),
          file.name.replace(/\.[^.]+$/, "") || "Импортированный образ",
          cropped.toDataURL("image/png"),
          box.width,
          box.height,
          new Date().toISOString(),
        );
        saveToken(spec);
        setEditingId(spec.id);
      };
      img.onerror = () => useAppStore.setState({ status: "Не удалось прочитать изображение" });
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  // Диалог открывается — подтягиваем свежую базу.
  useEffect(() => {
    if (open) refreshTokens();
  }, [open, refreshTokens]);

  const categories = useMemo(
    () => Array.from(new Set(tokenList.map((t) => t.category).filter((c) => c.trim() !== ""))).sort(),
    [tokenList],
  );

  const filtered = useMemo(() => {
    let list = tokenList;
    const q = search.trim().toLowerCase();
    if (q) list = list.filter((t) => t.name.toLowerCase().includes(q));
    if (category) list = list.filter((t) => t.category === category);
    if (sort === "name") {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name, "ru"));
    } else if (sort === "updated") {
      list = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } else {
      list = [...list].sort((a, b) => a.order - b.order);
    }
    return list;
  }, [tokenList, search, category, sort]);

  const editing = editingId ? tokenList.find((t) => t.id === editingId) ?? null : null;

  const createNew = () => {
    const seed = newSeed();
    const spec = specFromSeed(seed, crypto.randomUUID(), "Новый токен", new Date().toISOString());
    saveToken(spec);
    setEditingId(spec.id);
  };

  const moveInOrder = (spec: TokenSpec, dir: -1 | 1) => {
    const ordered = [...tokenList].sort((a, b) => a.order - b.order);
    const idx = ordered.findIndex((t) => t.id === spec.id);
    const swapWith = ordered[idx + dir];
    if (!swapWith) return;
    saveToken({ ...spec, order: swapWith.order });
    saveToken({ ...swapWith, order: spec.order });
  };

  if (!open) return null;

  return (
    <ResizableModal
      storageKey="tokens"
      defaultSize={{ width: 900, height: 640 }}
      minSize={{ width: 720, height: 520 }}
      onClose={onClose}
      modalClassName="profile-modal"
    >
        <div className="profile-layout">
          <div className="profile-list-pane">
            <div className="profile-list-header">
              <h3>База токенов</h3>
              <div className="row">
                <button className="mini" onClick={createNew} title="Создать токен в композиторе">
                  + Создать
                </button>
                <button className="mini" onClick={() => importRef.current?.click()} title="Импорт PNG/JPG в базу токенов (лимит 4 МБ)">
                  Импорт
                </button>
                <button className="mini" onClick={onClose}>✕ Закрыть</button>
              </div>
            </div>
            <input
              ref={importRef}
              type="file"
              accept="image/png,image/jpeg"
              style={{ display: "none" }}
              onChange={(e) => {
                onImportFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="tokens-toolbar">
              <input
                type="text"
                placeholder="Поиск по имени…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Все категории</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value as SortMode)}>
                <option value="manual">Порядок вручную</option>
                <option value="name">По имени</option>
                <option value="updated">По дате правки</option>
              </select>
            </div>
            {filtered.length === 0 && (
              <div className="tokens-empty">
                {tokenList.length === 0
                  ? "База пуста. Создайте первый токен — образ собирается процедурно из зерна и слоёв."
                  : "Ничего не найдено — измените поиск или фильтр."}
              </div>
            )}
            <ul className="tokens-list">
              {filtered.map((t) => (
                <li
                  key={t.id}
                  className={`tokens-row${t.id === editingId ? " active" : ""}`}
                  onClick={() => setEditingId(t.id)}
                >
                  <TokenPreview spec={t} size={34} />
                  <span className="tokens-row-name">
                    {t.name}
                    {t.category ? <span className="legend-cat"> · {t.category}</span> : null}
                  </span>
                  <span className="tokens-row-actions">
                    <button
                      className="mini"
                      title="Поставить на карту"
                      onClick={(e) => {
                        e.stopPropagation();
                        startTokenPlacement(t);
                        onClose();
                      }}
                    >
                      На карту
                    </button>
                    <button className="mini" title="Выше в списке" onClick={(e) => { e.stopPropagation(); moveInOrder(t, -1); }}>↑</button>
                    <button className="mini" title="Ниже в списке" onClick={(e) => { e.stopPropagation(); moveInOrder(t, 1); }}>↓</button>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="profile-editor-pane">
            {editing ? (
              <TokenComposer
                key={editing.id}
                spec={editing}
                onSave={saveToken}
                onDelete={() => setConfirmDelete(true)}
              />
            ) : (
              <div className="tokens-empty">
                Выберите токен слева или создайте новый. Один seed — один узнаваемый
                образ; цвета и слои можно подправить вручную.
              </div>
            )}
            <NeuralTokenBlock
              onAdded={(spec) => {
                saveToken(spec);
                setEditingId(spec.id);
              }}
            />
          </div>
        </div>

        <ConfirmDialog
          open={confirmDelete && editing !== null}
          title="Удалить токен из базы?"
          message={
            editing
              ? `Запись «${editing.name}» будет удалена из локальной базы. Экземпляры, уже поставленные на карты, сохранят свою копию образа.`
              : ""
          }
          confirmLabel="Удалить"
          danger
          onConfirm={() => {
            if (editing) deleteTokenSpec(editing.id);
            setConfirmDelete(false);
            setEditingId(null);
          }}
          onCancel={() => setConfirmDelete(false)}
        />
    </ResizableModal>
  );
}

/** Композитор: имя, зерно, слои, цвета — с живым предпросмотром. */
function TokenComposer({
  spec,
  onSave,
  onDelete,
}: {
  spec: TokenSpec;
  onSave: (spec: TokenSpec) => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState<TokenSpec>(spec);
  const previewRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    setDraft(spec);
  }, [spec]);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    const size = 150;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath();
    ctx.ellipse(size / 2, size * 0.72, size * 0.32, size * 0.12, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(13, 14, 18, 0.6)";
    ctx.fill();
    renderTokenCommands(ctx, tokenCommands(draft, undefined), {
      x: size / 2,
      y: size * 0.72,
      sizePx: size * 0.62,
      rotationDeg: 0,
      grayscale: false,
    });
  }, [draft]);

  const patch = (p: Partial<TokenSpec>) => setDraft((d) => ({ ...d, ...p }));

  const commit = () => onSave({ ...draft, name: draft.name.trim() || spec.name, updatedAt: new Date().toISOString() });

  return (
    <div className="token-composer">
      <div className="token-composer-preview">
        <canvas ref={previewRef} style={{ width: 150, height: 150 }} />
      </div>

      <div className="field">
        <label>Название</label>
        <input
          type="text"
          value={draft.name}
          onChange={(e) => patch({ name: e.target.value })}
          onBlur={commit}
        />
      </div>

      <div className="field">
        <label>Категория (для фильтра базы)</label>
        <input
          type="text"
          value={draft.category}
          placeholder="например: Отряд А, NPC"
          onChange={(e) => patch({ category: e.target.value })}
          onBlur={commit}
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label>Зерно образа</label>
          <div className="seed-row">
            <input type="text" value={draft.seed} onChange={(e) => patch({ seed: e.target.value })} onBlur={commit} />
            <button
              className="mini"
              title="Случайное зерно"
              onClick={() => {
                const s = specFromSeed(newSeed(), draft.id, draft.name, new Date().toISOString());
                patch({ seed: s.seed, silhouette: s.silhouette, palette: s.palette, gear: s.gear, weapon: s.weapon, headgear: s.headgear });
              }}
            >
              🎲
            </button>
          </div>
        </div>
      </div>

      <div className="field">
        <label>Силуэт: {SILHOUETTE_NAMES[draft.silhouette]}</label>
        <input
          type="range"
          min={0}
          max={SILHOUETTE_NAMES.length - 1}
          step={1}
          value={draft.silhouette}
          onChange={(e) => patch({ silhouette: Number(e.target.value) })}
          onMouseUp={commit}
          onTouchEnd={commit}
        />
      </div>
      <div className="field">
        <label>Снаряжение: {GEAR_NAMES[draft.gear]}</label>
        <input
          type="range" min={0} max={GEAR_NAMES.length - 1} step={1} value={draft.gear}
          onChange={(e) => patch({ gear: Number(e.target.value) })}
          onMouseUp={commit}
          onTouchEnd={commit}
        />
      </div>
      <div className="field">
        <label>Предмет в руке: {WEAPON_NAMES[draft.weapon]}</label>
        <input
          type="range" min={0} max={WEAPON_NAMES.length - 1} step={1} value={draft.weapon}
          onChange={(e) => patch({ weapon: Number(e.target.value) })}
          onMouseUp={commit}
          onTouchEnd={commit}
        />
      </div>
      <div className="field">
        <label>Головной убор: {HEADGEAR_NAMES[draft.headgear]}</label>
        <input
          type="range" min={0} max={HEADGEAR_NAMES.length - 1} step={1} value={draft.headgear}
          onChange={(e) => patch({ headgear: Number(e.target.value) })}
          onMouseUp={commit}
          onTouchEnd={commit}
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label>Основной цвет</label>
          <input type="color" value={draft.palette.body} onChange={(e) => patch({ palette: { ...draft.palette, body: e.target.value } })} onBlur={commit} />
        </div>
        <div className="field">
          <label>Тёмный</label>
          <input type="color" value={draft.palette.trim} onChange={(e) => patch({ palette: { ...draft.palette, trim: e.target.value } })} onBlur={commit} />
        </div>
        <div className="field">
          <label>Акцент</label>
          <input type="color" value={draft.palette.accent} onChange={(e) => patch({ palette: { ...draft.palette, accent: e.target.value } })} onBlur={commit} />
        </div>
      </div>

      <div className="buttons">
        <button className="danger" onClick={onDelete}>Удалить из базы</button>
      </div>
    </div>
  );
}
