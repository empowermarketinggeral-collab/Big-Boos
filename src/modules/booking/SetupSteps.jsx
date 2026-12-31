import { c, sans, serif } from "../../shared/theme.jsx";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useUrlState, getParam } from "../../shared/urlState.js";

/* ---------------------------------------------------------
   CONFIGURAR — tudo o que se configura uma vez, passo a passo.
   Cada passo: { key, title, summary, state: "done" | "todo" | "optional",
   content }. Só um passo aberto de cada vez (?passo=<key>).
   Pronto = feito, ou opcional.
--------------------------------------------------------- */

const STATE = {
  done: { label: "Feito", color: () => c.sage },
  todo: { label: "Falta", color: () => c.amber },
  optional: { label: "Opcional", color: () => c.mist },
};

export const readyCount = (steps) => steps.filter((s) => s.state !== "todo").length;

export default function SetupSteps({ steps, defaultOpen }) {
  // Sem escolha da pessoa, abre o passo sugerido (o primeiro que falta).
  const [chosen, setChosen] = useUrlState("passo", "");
  const [touched, setTouched] = useState(() => !!getParam("passo"));
  const open = touched ? chosen : chosen || defaultOpen || "";
  const setOpen = (key) => { setTouched(true); setChosen(key); };
  const ready = readyCount(steps);
  const all = ready === steps.length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <div style={{ ...sans, fontSize: 14, color: c.mist, flex: "1 1 240px" }}>Tudo o que se configura uma vez, passo a passo.</div>
        <div style={{ ...sans, fontSize: 14, fontWeight: 700, color: all ? c.sage : c.ink }}>{ready} de {steps.length} prontos{all ? "" : ready >= steps.length - 2 ? ", falta pouco" : ""}</div>
      </div>
      <div style={{ height: 6, background: c.paper, border: `1px solid ${c.line}`, borderRadius: 3, overflow: "hidden" }}>
        <div style={{ width: `${(ready / steps.length) * 100}%`, height: "100%", background: all ? c.sageSolid : c.boss }} />
      </div>

      {steps.map((s, i) => {
        const isOpen = open === s.key;
        const st = STATE[s.state] || STATE.optional;
        return (
          <div key={s.key} id={`passo-${s.key}`} style={{ background: c.folha, border: `1px solid ${isOpen ? c.lineStrong : c.line}`, borderRadius: 3, scrollMarginTop: 16 }}>
            <button
              type="button"
              onClick={() => setOpen(isOpen ? "" : s.key)}
              aria-expanded={isOpen}
              style={{ ...sans, display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", background: "none", border: "none", padding: "14px 16px", cursor: "pointer", color: c.ink }}
            >
              <span style={{ ...sans, width: 26, height: 26, flexShrink: 0, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, border: `1px solid ${st.color()}`, color: st.color() }}>{i + 1}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ ...serif, fontSize: 16, display: "block" }}>{s.title}</span>
                {s.summary && <span style={{ fontSize: 13, color: c.mist, display: "block", marginTop: 2 }}>{s.summary}</span>}
              </span>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: st.color(), border: `1px solid ${st.color()}`, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>{st.label}</span>
              {isOpen ? <ChevronDown size={16} color={c.mist} /> : <ChevronRight size={16} color={c.mist} />}
            </button>
            {isOpen && (
              <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 14, maxWidth: 720 }}>
                {s.content}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
