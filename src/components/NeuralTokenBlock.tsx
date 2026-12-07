import { useState } from "react";
import {
  dataUrlByteLength,
  downscaleFactor,
  shouldDownscaleImage,
  specFromImage,
  trimImageData,
  type TokenSpec,
} from "../core/tokens";
import { createImageAdapter } from "../core/imagemodel/sdwebui";
import { useAppStore } from "../state/store";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/**
 * Локальная нейросеть для образов токенов (итерация 16): описание →
 * генерация через A1111-совместимый сервер (только 127.0.0.1, opt-in) →
 * автообрезка полей и контроль размера (как импорт 13.3) → предпросмотр →
 * явное «Добавить в базу». Ядро и генераторы от сервера не зависят.
 */
export default function NeuralTokenBlock({
  onAdded,
}: {
  onAdded: (spec: TokenSpec) => void;
}) {
  const settings = useAppStore((s) => s.imageModelSettings);
  const status = useAppStore((s) => s.imageModelStatus);
  const suffix = useAppStore((s) => s.imagePromptSuffix);
  const setSettings = useAppStore((s) => s.setImageModelSettings);
  const setSuffix = useAppStore((s) => s.setImagePromptSuffix);
  const checkConnection = useAppStore((s) => s.checkImageModelConnection);
  const pushToast = useAppStore((s) => s.pushToast);

  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ dataUrl: string; width: number; height: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");

  const generate = async () => {
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const image = await createImageAdapter(settings).generate(prompt, { width: 512, height: 512 }, { suffix, style: useAppStore.getState().imageStyle || undefined });
      // Постобработка: декод → обрезка полей → контроль 4 МБ (уменьшение).
      const raster = await decodeToRaster(image.dataUrl);
      const box = trimImageData({ width: raster.width, height: raster.height, data: raster.data });
      let dataUrl = image.dataUrl;
      let w = raster.width;
      let h = raster.height;
      if (box && (box.width !== w || box.height !== h)) {
        const cropped = cropRaster(raster, box);
        dataUrl = rasterToDataUrl(cropped);
        w = box.width;
        h = box.height;
      }
      if (shouldDownscaleImage(dataUrl, MAX_IMAGE_BYTES)) {
        const k = downscaleFactor(dataUrl, MAX_IMAGE_BYTES);
        const nw = Math.max(64, Math.floor(w * k));
        const nh = Math.max(64, Math.floor(h * k));
        const small = resizeRaster(await decodeToRaster(dataUrl), nw, nh);
        dataUrl = rasterToDataUrl(small);
        w = nw;
        h = nh;
      }
      if (dataUrlByteLength(dataUrl) > MAX_IMAGE_BYTES) {
        throw new Error("Образ всё ещё больше 4 МБ — попробуйте более простой фон");
      }
      setPreview({ dataUrl, width: w, height: h });
      if (!name.trim()) setName(prompt.trim().slice(0, 40));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Генерация не удалась");
    } finally {
      setBusy(false);
    }
  };

  const addToBase = () => {
    if (!preview) return;
    const spec = specFromImage(
      crypto.randomUUID(),
      name.trim() || "Сгенерированный образ",
      preview.dataUrl,
      preview.width,
      preview.height,
      new Date().toISOString(),
    );
    const withCategory = { ...spec, category: category.trim() };
    onAdded(withCategory);
    pushToast(`Образ «${withCategory.name}» добавлен в базу`);
    setPreview(null);
    setPrompt("");
    setName("");
  };

  return (
    <div className="neural-token-block">
      <h3>Локальная нейросеть (образы токенов)</h3>
      <div className="hint">
        Генерация образа токена локальной моделью (только 127.0.0.1, офлайн).
        Результат попадает в базу как импортированный образ. Сервер: см.
        docs/LOCAL_IMAGE_MODEL.md.
      </div>
      <label className="field">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(e) => setSettings({ enabled: e.target.checked })}
        />{" "}
        Включить генерацию изображений
      </label>
      {settings.enabled && (
        <>
          <div className="field">
            <label>Адрес сервера (только 127.0.0.1 / localhost)</label>
            <input
              key={settings.host}
              type="text"
              defaultValue={settings.host}
              onBlur={(e) => setSettings({ host: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </div>
          <div className="buttons">
            <button disabled={status === "checking"} onClick={() => void checkConnection()}>
              {status === "checking" ? "Проверка…" : "Проверить соединение"}
            </button>
          </div>
          <div className="field">
            <label>Технический суффикс промпта (редактируемый)</label>
            <input
              type="text"
              value={suffix}
              onChange={(e) => setSuffix(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Описание образа</label>
            <textarea
              rows={2}
              placeholder="например: фигура в плаще, вид сбоку"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </div>
          <div className="buttons">
            <button
              disabled={busy || !prompt.trim() || status !== "available"}
              title={status !== "available" ? "Сначала проверьте соединение" : "Сгенерировать образ"}
              onClick={() => void generate()}
            >
              {busy ? "Генерация…" : "Сгенерировать образ"}
            </button>
          </div>
          {error && <div className="hint neural-error">{error}</div>}
          {status === "unavailable" && !error && (
            <div className="hint">Сервер не отвечает — процедурный композитор и импорт работают как раньше.</div>
          )}
          {preview && (
            <div className="neural-preview">
              <img src={preview.dataUrl} alt="Предпросмотр образа токена" />
              <div className="field">
                <label>Имя</label>
                <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="field">
                <label>Категория</label>
                <input
                  type="text"
                  placeholder="например: NPC"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                />
              </div>
              <div className="buttons">
                <button onClick={addToBase}>Добавить в базу</button>
                <button onClick={() => setPreview(null)}>Отказаться</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- DOM-хелперы постобработки ---------- */

interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

async function decodeToRaster(dataUrl: string): Promise<Raster> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Не удалось прочитать изображение"));
    img.src = dataUrl;
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Нет доступа к canvas");
  ctx.drawImage(img, 0, 0);
  return { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}

function cropRaster(raster: Raster, box: { x: number; y: number; width: number; height: number }): Raster {
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height), 0, 0);
  const out = document.createElement("canvas");
  out.width = box.width;
  out.height = box.height;
  const octx = out.getContext("2d")!;
  octx.drawImage(canvas, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
  return { width: box.width, height: box.height, data: octx.getImageData(0, 0, box.width, box.height).data };
}

function resizeRaster(raster: Raster, width: number, height: number): Raster {
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height), 0, 0);
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const octx = out.getContext("2d")!;
  octx.drawImage(canvas, 0, 0, width, height);
  return { width, height, data: octx.getImageData(0, 0, width, height).data };
}

function rasterToDataUrl(raster: Raster): string {
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height), 0, 0);
  return canvas.toDataURL("image/png");
}
