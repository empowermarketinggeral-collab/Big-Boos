import { useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { c, sans, serif, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { isVideoUrl, longDate, NETWORK_LABEL } from "./contentData.js";

/* ---------------------------------------------------------
   Um conteúdo para a cliente decidir: a peça como sai na rede
   (imagens a deslizar e legenda) ou só o roteiro, com Aprovar e
   Pedir alterações. Ao pedir alterações a cliente toca na imagem
   para marcar o sítio; cada marca fica com um número e um texto.
   Usado na página sem login e dentro do Big Boss.
--------------------------------------------------------- */

const initials = (name) => String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const handle = (name) => String(name || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

export function PostFrame({ item, brandName, logoUrl, slide, setSlide, pins = [], onPick }) {
  const media = item.media || [];
  const url = media[slide];
  return (
    <div style={{ border: `1px solid ${c.line}`, borderRadius: 3, background: c.folha, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px" }}>
        {logoUrl ? (
          <img src={logoUrl} alt="" style={{ width: 30, height: 30, borderRadius: 999, objectFit: "cover" }} />
        ) : (
          <span style={{ ...sans, width: 30, height: 30, borderRadius: 999, background: c.boss, color: c.onBoss, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12.5, fontWeight: 700 }}>{initials(brandName)}</span>
        )}
        <span style={{ ...sans, fontSize: 14, fontWeight: 700, color: c.ink }}>{handle(brandName) || brandName}</span>
      </div>
      {media.length > 0 ? (
        <div style={{ position: "relative", background: c.paper, aspectRatio: item.isVideo ? "9 / 16" : "4 / 5", maxHeight: 520, margin: "0 auto", width: "100%" }}>
          <div
            onClick={onPick ? (e) => {
              if (isVideoUrl(url)) return;
              const r = e.currentTarget.getBoundingClientRect();
              onPick({ media: slide, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
            } : undefined}
            style={{ position: "absolute", inset: 0, cursor: onPick ? "crosshair" : "default" }}
          >
            {isVideoUrl(url) ? (
              <video src={url} controls playsInline style={{ width: "100%", height: "100%", objectFit: "contain", background: "#000" }} />
            ) : (
              <img src={url} alt="" style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
            )}
            {pins.filter((p) => p.media === slide).map((p) => (
              <span key={p.n} style={{ position: "absolute", left: `${p.x * 100}%`, top: `${p.y * 100}%`, transform: "translate(-50%, -50%)", width: 26, height: 26, borderRadius: 999, background: c.roseSolid, color: "#fff", border: "2px solid #fff", display: "flex", alignItems: "center", justifyContent: "center", ...sans, fontSize: 13, fontWeight: 700, pointerEvents: "none" }}>{p.n}</span>
            ))}
          </div>
          {media.length > 1 && (
            <>
              <button type="button" aria-label="Anterior" disabled={slide === 0} onClick={() => setSlide(slide - 1)} style={navBtn("left", slide === 0)}><ChevronLeft size={16} /></button>
              <button type="button" aria-label="Seguinte" disabled={slide === media.length - 1} onClick={() => setSlide(slide + 1)} style={navBtn("right", slide === media.length - 1)}><ChevronRight size={16} /></button>
              <span style={{ position: "absolute", top: 8, right: 8, ...sans, fontSize: 12.5, fontWeight: 700, color: "#fff", background: "rgba(0,0,0,0.55)", borderRadius: 999, padding: "2px 9px" }}>{slide + 1} de {media.length}</span>
            </>
          )}
        </div>
      ) : (
        <div style={{ ...sans, fontSize: 14, color: c.mist, background: c.paper, padding: "40px 16px", textAlign: "center" }}>Ainda sem imagens.</div>
      )}
      {item.caption && (
        <div style={{ ...sans, fontSize: 14.5, color: c.ink, lineHeight: 1.55, padding: "10px 12px", whiteSpace: "pre-wrap" }}>
          <b>{handle(brandName) || brandName}</b> {item.caption}
        </div>
      )}
    </div>
  );
}

const navBtn = (side, disabled) => ({
  position: "absolute", top: "50%", [side]: 8, transform: "translateY(-50%)", width: 32, height: 32, borderRadius: 999, border: "none",
  background: "rgba(255,255,255,0.9)", color: "#111", display: disabled ? "none" : "flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
});

export default function ApprovalReview({ item, brandName, logoUrl, onDecide, busy, error }) {
  const [slide, setSlide] = useState(0);
  const [changing, setChanging] = useState(false);
  const [pins, setPins] = useState([]);
  const [comment, setComment] = useState("");
  const [localError, setLocalError] = useState("");
  const scriptOnly = item.kind === "script" || item.kind === "oldscript";

  const addPin = (p) => setPins((list) => [...list, { ...p, n: list.length + 1, text: "" }]);
  const removePin = (n) => setPins((list) => list.filter((p) => p.n !== n).map((p, i) => ({ ...p, n: i + 1 })));
  const send = async (decision) => {
    setLocalError("");
    if (decision === "rejected" && !comment.trim() && !pins.some((p) => p.text.trim())) {
      setLocalError("Diga-nos o que mudar.");
      return;
    }
    await onDecide({ decision, comment: comment.trim(), pins: decision === "rejected" ? pins : [] });
  };

  const when = [item.date ? longDate(item.date) : null, item.time].filter(Boolean).join(", às ");
  const networks = (item.platforms || item.networks || []).map((n) => NETWORK_LABEL[n] || n).join(", ");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div style={{ ...sans, fontSize: 13, color: c.mist }}>{[item.type, networks].filter(Boolean).join(", ")}</div>
        <div style={{ ...serif, fontSize: 19, color: c.ink }}>{item.title}</div>
        {when && <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Sai {when}</div>}
      </div>

      {scriptOnly ? (
        <>
          <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Só o roteiro. O vídeo grava-se depois de aprovado.</div>
          <div style={{ ...sans, fontSize: 14.5, color: c.ink, lineHeight: 1.6, background: c.paper, border: `1px solid ${c.line}`, borderRadius: 3, padding: "12px 14px", whiteSpace: "pre-wrap" }}>{item.script || "Sem texto."}</div>
        </>
      ) : (
        <>
          <PostFrame item={item} brandName={brandName} logoUrl={logoUrl} slide={slide} setSlide={setSlide} pins={changing ? pins : []} onPick={changing ? addPin : null} />
          {item.script && (
            <div>
              <div style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist, marginBottom: 4 }}>Roteiro</div>
              <div style={{ ...sans, fontSize: 14, color: c.ink, lineHeight: 1.55, background: c.paper, borderRadius: 3, padding: "10px 12px", whiteSpace: "pre-wrap" }}>{item.script}</div>
            </div>
          )}
        </>
      )}

      {(item.comments || []).length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {item.comments.map((m, i) => (
            <div key={i} style={{ ...sans, fontSize: 13.5, color: c.ink, background: c.paper, borderRadius: 3, padding: "7px 10px" }}>
              <b>{m.fromClient ? m.name || "Cliente" : "Equipa"}</b>{m.pin ? ` (marca ${m.pin.n})` : ""}: {m.body}
            </div>
          ))}
        </div>
      )}

      {!changing ? (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button type="button" disabled={busy} onClick={() => setChanging(true)} style={{ ...btnGhost, flex: "1 1 150px" }}>Pedir alterações</button>
          <button type="button" disabled={busy} onClick={() => send("approved")} style={{ ...btnPrimary, flex: "1 1 150px" }}>{busy ? "A guardar…" : "Aprovar"}</button>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, border: `1px solid ${c.lineStrong}`, borderRadius: 3, padding: 12 }}>
          <div style={{ ...serif, fontSize: 16, color: c.ink }}>O que quer mudar?</div>
          {!scriptOnly && (item.media || []).length > 0 && (
            <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Toque na imagem para marcar o sítio. Cada marca fica com um número.</div>
          )}
          {pins.map((p) => (
            <div key={p.n} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ ...sans, width: 24, height: 24, flexShrink: 0, borderRadius: 999, background: c.roseSolid, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12.5, fontWeight: 700 }}>{p.n}</span>
              <input
                value={p.text}
                onChange={(e) => setPins((list) => list.map((x) => (x.n === p.n ? { ...x, text: e.target.value } : x)))}
                placeholder="O que mudar aqui"
                style={{ ...inputStyle, minHeight: 36 }}
              />
              <button type="button" aria-label="Tirar a marca" onClick={() => removePin(p.n)} style={{ background: "none", border: "none", color: c.mist, cursor: "pointer", padding: 4 }}><X size={16} /></button>
            </div>
          ))}
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} placeholder="Comentário geral" style={{ ...inputStyle, resize: "vertical" }} />
          {(localError || error) && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{localError || error}</div>}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" onClick={() => { setChanging(false); setPins([]); setLocalError(""); }} style={{ ...btnGhost, flex: "1 1 120px" }}>Cancelar</button>
            <button type="button" disabled={busy} onClick={() => send("rejected")} style={{ ...btnPrimary, flex: "1 1 150px" }}>{busy ? "A enviar…" : "Enviar à equipa"}</button>
          </div>
        </div>
      )}
      {!changing && error && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{error}</div>}
    </div>
  );
}
