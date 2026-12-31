/* Cloudflare Turnstile: o "não sou um robô" invisível da Cloudflare.
   Só liga quando a Vercel tem VITE_TURNSTILE_SITE_KEY (a chave pública do
   widget). Sem ela não desenha nada e os pedidos seguem como antes.

   Uso:
     const captcha = useTurnstile();
     ...{captcha.widget}...
     await supabase.auth.signInWithPassword({ email, password, options: captcha.authOptions() });
     captcha.reset();   // cada código serve uma só vez

   Depois de ligado na Vercel, liga-se também no Supabase (Authentication →
   Attack Protection → CAPTCHA, Turnstile, com a chave secreta) e, para a
   marcação, o segredo TURNSTILE_SECRET_KEY nas Edge Functions. */
import { useCallback, useEffect, useRef, useState } from "react";

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || "";
export const turnstileEnabled = Boolean(SITE_KEY);

let scriptPromise = null;
function loadScript() {
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.defer = true;
    s.onload = () => resolve(window.turnstile);
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("turnstile"));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export function useTurnstile() {
  // Ref por estado: o widget pode aparecer só num passo mais à frente.
  const [box, setBox] = useState(null);
  const widgetId = useRef(null);
  const [token, setToken] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!turnstileEnabled || !box) return undefined;
    let cancelled = false;
    loadScript()
      .then((ts) => {
        if (cancelled || !ts) return;
        widgetId.current = ts.render(box, {
          sitekey: SITE_KEY,
          appearance: "interaction-only",
          language: "pt",
          callback: (t) => { setToken(t); setFailed(false); },
          "expired-callback": () => setToken(""),
          "error-callback": () => { setToken(""); setFailed(true); },
        });
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      if (widgetId.current != null && window.turnstile) {
        try { window.turnstile.remove(widgetId.current); } catch { /* já saiu */ }
      }
      widgetId.current = null;
    };
  }, [box]);

  const reset = useCallback(() => {
    setToken("");
    if (widgetId.current != null && window.turnstile) {
      try { window.turnstile.reset(widgetId.current); } catch { /* sem widget */ }
    }
  }, []);

  // Para o Supabase Auth: { captchaToken } só quando há código.
  const authOptions = useCallback((extra = {}) => (token ? { ...extra, captchaToken: token } : extra), [token]);

  // Ligado mas ainda sem código: o pedido seria recusado pelo Supabase.
  const waiting = turnstileEnabled && !token;
  const waitingMessage = failed
    ? "Não foi possível confirmar que não é um robô. Recarregue a página e tente outra vez."
    : "A confirmar que não é um robô. Tente outra vez daqui a um instante.";

  const widget = turnstileEnabled ? <div ref={setBox} style={{ display: "flex", justifyContent: "center", margin: "8px 0" }} /> : null;

  return { enabled: turnstileEnabled, token, widget, reset, authOptions, waiting, waitingMessage };
}
