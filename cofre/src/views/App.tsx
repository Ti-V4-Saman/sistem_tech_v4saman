import { useCallback, useEffect, useState } from 'react';
import { ApiClientError, apiClient } from './services/api-client';
import type { AuthUserDto } from './types/api.types';
import { ApiKeysWorkspace } from './components/ApiKeysWorkspace';
import { AuditView } from './components/AuditView';
import { AuthView } from './components/AuthView';
import { DatabaseWorkspace } from './components/DatabaseWorkspace';
import { VaultWorkspace } from './components/VaultWorkspace';
import {
  ClockIcon,
  CloseIcon,
  DatabaseIcon,
  KeyIcon,
  LogOutIcon,
  MenuIcon,
  TerminalIcon,
  VaultIcon,
} from './components/Icons';

type ActiveSection = 'databases' | 'passwords' | 'api_keys' | 'audit';

interface ToastItem {
  id: number;
  message: string;
  type: 'success' | 'error';
}

export function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [activeSection, setActiveSection] = useState<ActiveSection>('databases');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, type: 'success' | 'error') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, type === 'error' ? 7500 : 4500);
  }, []);

  const bootstrapSession = useCallback(async () => {
    setBootLoading(true);
    try {
      const status = await apiClient.getAuthStatus();
      setNeedsSetup(status.needsSetup);
      if (!status.needsSetup) {
        try {
          const currentUser = await apiClient.me();
          setUser(currentUser);
        } catch (err) {
          if (err instanceof ApiClientError && err.status === 401) {
            setUser(null);
          }
        }
      }
    } catch {
      setUser(null);
    } finally {
      setBootLoading(false);
    }
  }, []);

  useEffect(() => {
    void bootstrapSession();
  }, [bootstrapSession]);

  useEffect(() => {
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape' && sidebarOpen) {
        setSidebarOpen(false);
      }
    }
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [sidebarOpen]);

  async function handleLogout() {
    try {
      await apiClient.logout();
    } catch {
      // Limpa estado local mesmo em caso de sessão já expirada
    } finally {
      setUser(null);
      setSidebarOpen(false);
      setActiveSection('databases');
    }
  }

  if (bootLoading) {
    return (
      <main
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: '2rem',
        }}
      >
        <div style={{ width: 'min(24rem, 100%)', display: 'grid', gap: '0.85rem' }}>
          <div className="skeleton" style={{ height: '2.2rem', width: '48%' }} />
          <div className="skeleton" style={{ height: '10rem', width: '100%' }} />
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <AuthView
        needsSetup={needsSetup}
        onAuthenticated={(loggedUser) => {
          setNeedsSetup(false);
          setUser(loggedUser);
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="mobile-topbar">
        <div className="brand-lockup">
          <span className="brand-icon" style={{ width: '2rem', height: '2rem' }}>
            <VaultIcon size={17} />
          </span>
          <span className="brand-name">Cofre</span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Abrir menu de navegação"
          aria-expanded={sidebarOpen}
          onClick={() => setSidebarOpen(true)}
        >
          <MenuIcon size={20} />
        </button>
      </header>

      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          role="presentation"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside className={`sidebar ${sidebarOpen ? 'is-open' : ''}`} aria-label="Navegação principal">
        <div>
          <div className="sidebar-header">
            <div className="brand-lockup">
              <span className="brand-icon">
                <VaultIcon size={19} />
              </span>
              <div>
                <div className="brand-name">Cofre</div>
                <div className="brand-sub">Credenciais &amp; Bancos</div>
              </div>
            </div>
            {sidebarOpen && (
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Fechar menu"
                onClick={() => setSidebarOpen(false)}
              >
                <CloseIcon size={18} />
              </button>
            )}
          </div>

          <div className="nav-section-label">Módulos</div>
          <nav className="nav-list">
            <button
              type="button"
              className={`nav-item ${activeSection === 'databases' ? 'is-active' : ''}`}
              onClick={() => {
                setActiveSection('databases');
                setSidebarOpen(false);
              }}
            >
              <span className="nav-item-left">
                <DatabaseIcon size={18} />
                <span>Bancos de Dados</span>
              </span>
            </button>

            <button
              type="button"
              className={`nav-item ${activeSection === 'passwords' ? 'is-active' : ''}`}
              onClick={() => {
                setActiveSection('passwords');
                setSidebarOpen(false);
              }}
            >
              <span className="nav-item-left">
                <KeyIcon size={18} />
                <span>Senhas de Apps</span>
              </span>
            </button>

            <button
              type="button"
              className={`nav-item ${activeSection === 'api_keys' ? 'is-active' : ''}`}
              onClick={() => {
                setActiveSection('api_keys');
                setSidebarOpen(false);
              }}
            >
              <span className="nav-item-left">
                <TerminalIcon size={18} />
                <span>Chaves de API</span>
              </span>
            </button>

            <button
              type="button"
              className={`nav-item ${activeSection === 'audit' ? 'is-active' : ''}`}
              onClick={() => {
                setActiveSection('audit');
                setSidebarOpen(false);
              }}
            >
              <span className="nav-item-left">
                <ClockIcon size={18} />
                <span>Auditoria</span>
              </span>
            </button>
          </nav>
        </div>

        <div className="sidebar-footer">
          <div className="actor-card">
            <span className="actor-name">{user.name}</span>
            <span className="actor-email">{user.email}</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ justifyContent: 'flex-start' }}
            onClick={() => void handleLogout()}
          >
            <LogOutIcon size={15} />
            Encerrar sessão
          </button>
        </div>
      </aside>

      <main className="main-content">
        {activeSection === 'databases' && <DatabaseWorkspace onNotify={pushToast} />}

        {activeSection === 'passwords' && <VaultWorkspace onNotify={pushToast} />}

        {activeSection === 'api_keys' && <ApiKeysWorkspace onNotify={pushToast} />}

        {activeSection === 'audit' && <AuditView />}
      </main>

      <div className="toast-region" aria-live="polite" aria-atomic="true">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.type}`} role="status">
            <span>{toast.message}</span>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              style={{ color: '#ffffff', minWidth: '1.75rem', minHeight: '1.75rem' }}
              aria-label="Dispensar notificação"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== toast.id))}
            >
              <CloseIcon size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
