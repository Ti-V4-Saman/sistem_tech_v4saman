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
      width: 360,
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
          <div className="v4-login__kicker">
            <span className="v4-login__kicker-bar" />
            <span>TECHOPS</span>
          </div>
          <h1 className="v4-login__headline">
            CENTRAL DE<br />
            TECNOLOGIA<br />
            <span>E OPERAÇÕES</span>
          </h1>
        </div>

        <footer className="v4-login__showcase-foot">
          <span>V4 Company • Unidade Saman</span>
          <span>Ambiente Interno</span>
        </footer>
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
              <div className="v4-login__google-wrap">
                <div className="v4-login__google-visual" aria-hidden="true">
                  <svg className="v4-login__google-icon" viewBox="0 0 24 24" width="20" height="20">
                    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
                    <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
                  </svg>
                  <span className="v4-login__google-label">
                    {googleReady ? "Continuar com Google" : "Carregando Google..."}
                  </span>
                  <span className="v4-login__google-arrow">
                    <Icons.ChevronRight />
                  </span>
                </div>
                <div ref={googleButtonRef} className="v4-login__google-overlay" />
              </div>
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
