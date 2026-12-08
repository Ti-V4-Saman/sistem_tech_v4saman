import { useCallback, useEffect, useRef, useState } from "react";
import { Icons } from "../../icons/Icons";

let activeHandlers = null;

/**
 * API imperativa de feedback visual no padrão Design System V4.
 * Substitui alert(), confirm() e prompt() nativos do navegador.
 */
export const feedback = {
  toast(message, tone = "info", duration = 4200) {
    if (activeHandlers?.toast) {
      activeHandlers.toast(String(message || ""), tone, duration);
    }
  },
  success(message, duration) {
    this.toast(message, "success", duration);
  },
  error(message, duration) {
    this.toast(message, "danger", duration);
  },
  warning(message, duration) {
    this.toast(message, "warning", duration);
  },
  info(message, duration) {
    this.toast(message, "info", duration);
  },
  confirm(options) {
    const opts = typeof options === "string" ? { message: options } : (options || {});
    if (activeHandlers?.confirm) {
      return activeHandlers.confirm(opts);
    }
    return Promise.resolve(false);
  },
  prompt(options) {
    const opts = typeof options === "string" ? { title: options } : (options || {});
    if (activeHandlers?.prompt) {
      return activeHandlers.prompt(opts);
    }
    return Promise.resolve(null);
  },
};

const TONE_ICONS = {
  success: Icons.CheckCircle,
  danger: Icons.XCircle,
  warning: Icons.AlertTriangle,
  info: Icons.Info,
};

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const [promptState, setPromptState] = useState(null);
  const [promptValue, setPromptValue] = useState("");
  const promptInputRef = useRef(null);
  const nextIdRef = useRef(1);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((message, tone = "info", duration = 4200) => {
    const id = nextIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    if (duration > 0) {
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    }
  }, []);

  const openConfirm = useCallback((opts) => {
    return new Promise((resolve) => {
      setConfirmState({
        title: opts.title || "Confirmar ação",
        message: opts.message || "",
        confirmLabel: opts.confirmLabel || "Confirmar",
        cancelLabel: opts.cancelLabel || "Cancelar",
        tone: opts.tone || "danger",
        resolve,
      });
    });
  }, []);

  const openPrompt = useCallback((opts) => {
    return new Promise((resolve) => {
      setPromptValue(opts.defaultValue ?? "");
      setPromptState({
        title: opts.title || "Informar valor",
        message: opts.message || "",
        label: opts.label || "",
        placeholder: opts.placeholder || "",
        inputType: opts.inputType || "text",
        confirmLabel: opts.confirmLabel || "Confirmar",
        cancelLabel: opts.cancelLabel || "Cancelar",
        resolve,
      });
    });
  }, []);

  useEffect(() => {
    activeHandlers = {
      toast: addToast,
      confirm: openConfirm,
      prompt: openPrompt,
    };
    return () => {
      activeHandlers = null;
    };
  }, [addToast, openConfirm, openPrompt]);

  useEffect(() => {
    if (promptState) {
      setTimeout(() => promptInputRef.current?.focus(), 30);
    }
  }, [promptState]);

  const closeConfirm = useCallback((accepted) => {
    setConfirmState((current) => {
      if (current) current.resolve(Boolean(accepted));
      return null;
    });
  }, []);

  const closePrompt = useCallback((value) => {
    setPromptState((current) => {
      if (current) current.resolve(value);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!confirmState && !promptState) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        if (promptState) closePrompt(null);
        else if (confirmState) closeConfirm(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmState, promptState, closeConfirm, closePrompt]);

  return (
    <>
      {children}

      {/* Pilha de Toasts V4 */}
      <div className="v4-toast-stack" role="region" aria-label="Notificações" aria-live="polite">
        {toasts.map((item) => {
          const IconComp = TONE_ICONS[item.tone] || Icons.Info;
          return (
            <div key={item.id} className={`v4-toast v4-toast--${item.tone}`} role="status">
              <span className="v4-toast__icon"><IconComp /></span>
              <span className="v4-toast__message">{item.message}</span>
              <button
                type="button"
                className="v4-toast__close"
                aria-label="Fechar notificação"
                onClick={() => dismissToast(item.id)}
              >
                <Icons.X />
              </button>
            </div>
          );
        })}
      </div>

      {/* Modal de Confirmação V4 */}
      {confirmState && (
        <div
          className="doc-overlay v4-dialog-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="v4-confirm-title"
          onClick={() => closeConfirm(false)}
        >
          <div className="v4-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="v4-dialog__head">
              <span className={`v4-dialog__icon v4-dialog__icon--${confirmState.tone}`}>
                {confirmState.tone === "danger" ? <Icons.AlertTriangle /> : <Icons.Info />}
              </span>
              <div>
                <h3 id="v4-confirm-title" className="v4-dialog__title">{confirmState.title}</h3>
                {confirmState.message && <p className="v4-dialog__message">{confirmState.message}</p>}
              </div>
            </div>
            <div className="v4-dialog__actions">
              <button type="button" className="btn btn--outline" onClick={() => closeConfirm(false)}>
                {confirmState.cancelLabel}
              </button>
              <button
                type="button"
                className={`btn ${confirmState.tone === "danger" ? "btn--danger" : "btn--primary"}`}
                onClick={() => closeConfirm(true)}
                autoFocus
              >
                {confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Entrada (Prompt) V4 */}
      {promptState && (
        <div
          className="doc-overlay v4-dialog-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="v4-prompt-title"
          onClick={() => closePrompt(null)}
        >
          <form
            className="v4-dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              closePrompt(promptValue);
            }}
          >
            <div className="v4-dialog__head">
              <span className="v4-dialog__icon v4-dialog__icon--primary">
                <Icons.Edit />
              </span>
              <div>
                <h3 id="v4-prompt-title" className="v4-dialog__title">{promptState.title}</h3>
                {promptState.message && <p className="v4-dialog__message">{promptState.message}</p>}
              </div>
            </div>
            <div className="v4-dialog__body">
              {promptState.label && (
                <label className="v4-dialog__label" htmlFor="v4-prompt-input">{promptState.label}</label>
              )}
              <input
                ref={promptInputRef}
                id="v4-prompt-input"
                type={promptState.inputType}
                className="form-input v4-dialog__input"
                placeholder={promptState.placeholder}
                value={promptValue}
                onChange={(e) => setPromptValue(e.target.value)}
              />
            </div>
            <div className="v4-dialog__actions">
              <button type="button" className="btn btn--outline" onClick={() => closePrompt(null)}>
                {promptState.cancelLabel}
              </button>
              <button type="submit" className="btn btn--primary">
                {promptState.confirmLabel}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

export default FeedbackProvider;
