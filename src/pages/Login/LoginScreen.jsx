import { useState, useEffect, useRef } from "react";
import { api } from "../../services/api";
import { BrandMark } from "../../components/app/BrandMark";
import { Icons } from "../../icons/Icons";

export default function LoginScreen({ onLogin, theme, onToggleTheme }) {
  const [loading, setLoading] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [error, setError] = useState("");
  const [developmentLoginEnabled, setDevelopmentLoginEnabled] = useState(false);

  const googleButtonRef = useRef(null);
  const [activeClientId, setActiveClientId] = useState(() => {
    const envId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    return (envId && !envId.includes("seu-client-id")) ? envId : "";
  });
  const [activeDomain, setActiveDomain] = useState(import.meta.env.VITE_GOOGLE_ALLOWED_DOMAIN || "v4company.com");

  // Busca a configuração pública de autenticação do backend.
  useEffect(() => {
    let alive = true;
    api.getAuthConfig()
      .then((config) => {
        if (!alive) return;
        if (config?.googleClientId) setActiveClientId(config.googleClientId);
        if (config?.googleAllowedDomain) setActiveDomain(config.googleAllowedDomain);
        setDevelopmentLoginEnabled(config?.developmentLoginEnabled === true);
      })
      .catch((err) => console.error("Erro ao carregar auth config:", err));
    return () => { alive = false; };
  }, []);

  // Carrega o SDK do Google Identity Services
  useEffect(() => {
    if (!activeClientId) return;
    const existing = document.querySelector('script[data-google-identity="true"]');
    const loadScript = () => new Promise((resolve, reject) => {
      if (window.google?.accounts?.id) return resolve();
      if (existing) {
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", reject, { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.dataset.googleIdentity = "true";
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
    loadScript()
      .then(() => setGoogleReady(true))
      .catch(() => setError("Não foi possível carregar o login do Google. Verifique sua conexão."));
  }, [activeClientId]);

  // Renderiza o botão do Google
  useEffect(() => {
    if (!googleReady || !googleButtonRef.current || !window.google?.accounts?.id || !activeClientId) return;
    googleButtonRef.current.replaceChildren();
    window.google.accounts.id.initialize({
      client_id: activeClientId,
      hosted_domain: activeDomain,
      callback: async ({ credential }) => {
        setLoading(true);
        setError("");
        try {
          const session = await api.loginWithGoogle(credential);
          onLogin(session);
        } catch (err) {
          setError(err.message || "Não foi possível autenticar com Google.");
        } finally {
          setLoading(false);
        }
      },
    });
    window.google.accounts.id.renderButton(googleButtonRef.current, {
      theme: theme === "dark" ? "filled_black" : "outline",
      size: "large",
      text: "continue_with",
      shape: "rectangular",
      width: 280,
    });
  }, [googleReady, activeClientId, activeDomain, loading, onLogin, theme]);

  const handleDevelopmentLogin = async () => {
    setLoading(true);
    setError("");
    try {
      const session = await api.loginForDevelopment();
      onLogin(session);
    } catch (err) {
      setError(err.message || "Não foi possível entrar no ambiente de desenvolvimento.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="v4-login">
      <button
        className="theme-toggle v4-login__theme"
        onClick={onToggleTheme}
        type="button"
        aria-label={theme === "dark" ? "Usar tema claro" : "Usar tema escuro"}
        title={theme === "dark" ? "Usar tema claro" : "Usar tema escuro"}
      >
        {theme === "dark" ? <Icons.Sun /> : <Icons.Moon />}
      </button>

      {/* Painel Institucional V4 (Editorial Dark) */}
      <aside className="v4-login__showcase" aria-hidden="true">
        <div className="v4-login__brand-row">
          <BrandMark className="v4-login__logo" />
          <div>
            <strong>V4 Company</strong>
            <span>Saman &amp; Associados</span>
          </div>
        </div>

        <div className="v4-login__hero">
          <span className="v4-login__pill">CENTRAL TECHOPS</span>
          <h1 className="v4-login__headline">
            OPERAÇÃO, DADOS E<br />
            <span>AUTOMAÇÃO EM ESCALA</span>
          </h1>
          <p className="v4-login__copy">
            Monitoramento de fluxos n8n e Typebot, gestão da carteira de clientes,
            base de conhecimento e BI operacional do time de tecnologia.
          </p>
        </div>

        <ul className="v4-login__pillars">
          <li>
            <span className="v4-login__pillar-dot v4-login__pillar-dot--rose" />
            <span>Saúde de automações e alertas em tempo real</span>
          </li>
          <li>
            <span className="v4-login__pillar-dot v4-login__pillar-dot--blue" />
            <span>Carteira de clientes, squads e instâncias centralizadas</span>
          </li>
          <li>
            <span className="v4-login__pillar-dot v4-login__pillar-dot--emerald" />
            <span>BI Operacional BRIU integrado ao eKyte</span>
          </li>
        </ul>
      </aside>

      {/* Painel de Autenticação */}
      <main className="v4-login__panel">
        <div className="v4-login__card">
          <div className="v4-login__card-head">
            <BrandMark compact className="v4-login__logo-sm" />
            <span className="v4-login__eyebrow">Acesso Corporativo</span>
            <h2 className="v4-login__title">Entrar no TechOps</h2>
            <p className="v4-login__subtitle">
              {developmentLoginEnabled
                ? "Entre rapidamente no ambiente de testes ou use sua conta corporativa Google."
                : "Acesse com sua conta corporativa Google autorizada."}
            </p>
          </div>

          {error && (
            <div className="alert alert--danger v4-login__error" role="alert">
              <Icons.AlertTriangle />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="v4-login__loading" role="status" aria-live="polite">
              <div className="v4-login__spinner" />
              <span>Validando sessão...</span>
            </div>
          ) : (
            <div className="login-options">
              {developmentLoginEnabled && (
                <>
                  <button type="button" className="login-development-button" onClick={handleDevelopmentLogin}>
                    <Icons.Zap />
                    <span>
                      <strong>Entrar no ambiente de desenvolvimento</strong>
                      <small>Sessão local rápida sem Google OAuth</small>
                    </span>
                    <Icons.ChevronRight />
                  </button>
                  <div className="login-divider"><span>ou entre com Google</span></div>
                </>
              )}
              <div ref={googleButtonRef} className="v4-login__google" />
            </div>
          )}

          {!activeClientId && (
            <div className="alert alert--warning v4-login__warning">
              <span>Configure <code>GOOGLE_CLIENT_ID</code> no <code>.env</code> para habilitar o login Google.</span>
            </div>
          )}

          <div className="v4-login__footer">
            {developmentLoginEnabled ? (
              <span className="status-chip status-chip--healthy">Modo desenvolvimento ativo</span>
            ) : (
              <p className="v4-login__domain">
                Exclusivo para contas <strong>@{activeDomain}</strong>
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
