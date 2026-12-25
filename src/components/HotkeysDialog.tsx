import { hotkeysByContext } from "../core/ui/hotkeys";

/**
 * Справка «Горячие клавиши» (итерация 29, UI/UX P2.6): список из
 * единого реестра core/ui/hotkeys. Открывается по F1 и из меню
 * «Проект». Закрытие — Esc, клик по подложке, кнопка ✕.
 */
export default function HotkeysDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-label="Горячие клавиши"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        className="modal"
        style={{ width: 520, maxWidth: "92vw", maxHeight: "85vh", overflow: "auto", padding: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <strong>Горячие клавиши</strong>
          <button className="mini" onClick={onClose} aria-label="Закрыть справку">✕</button>
        </div>
        {hotkeysByContext().map(([context, entries]) => (
          <div key={context} style={{ marginBottom: 8 }}>
            <div style={{ fontWeight: 600, marginBottom: 2 }}>{context}</div>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <tbody>
                {entries.map((h) => (
                  <tr key={`${context}-${h.keys}`}>
                    <td style={{ padding: "1px 8px 1px 0", whiteSpace: "nowrap", color: "var(--accent, #61afef)" }}>{h.keys}</td>
                    <td style={{ padding: "1px 0" }}>{h.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        <div className="hint">Буквы инструментов срабатывают вне полей ввода.</div>
      </div>
    </div>
  );
}
