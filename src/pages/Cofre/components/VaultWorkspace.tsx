import { useCallback, useEffect, useMemo, useState } from 'react';
import { feedback } from '../../../components/ui/FeedbackProvider';
import { ApiClientError, apiClient } from '../services/api-client';
import type { VaultAppDto, VaultCategory } from '../types/api.types';
import {
  AlertIcon,
  EditIcon,
  ExternalLinkIcon,
  KeyIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
  StarIcon,
  TrashIcon,
} from './Icons';
import {
  AppCredentialsModal,
  VAULT_CATEGORY_LABELS,
  VaultAppModal,
  displayHost,
  toSafeHref,
} from './VaultModals';

interface VaultWorkspaceProps {
  onNotify: (message: string, type: 'success' | 'error') => void;
}

export function VaultWorkspace({ onNotify }: VaultWorkspaceProps) {
  const [apps, setApps] = useState<VaultAppDto[]>([]);
  const [loadingApps, setLoadingApps] = useState(true);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [appSearch, setAppSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'favorites' | VaultCategory>('all');

  const [showAppModal, setShowAppModal] = useState(false);
  const [editingApp, setEditingApp] = useState<VaultAppDto | null>(null);
  const [openCredsAppId, setOpenCredsAppId] = useState<string | null>(null);

  const loadApps = useCallback(async () => {
    setLoadingApps(true);
    setAppsError(null);
    try {
      const list = await apiClient.listVaultApps();
      setApps(list);
    } catch (err) {
      setAppsError(
        err instanceof ApiClientError ? err.message : 'Não foi possível carregar os aplicativos.',
      );
    } finally {
      setLoadingApps(false);
    }
  }, []);

  useEffect(() => {
    void loadApps();
  }, [loadApps]);

  const activeCredsApp = useMemo(
    () => (openCredsAppId ? apps.find((a) => a.id === openCredsAppId) ?? null : null),
    [apps, openCredsAppId],
  );

  async function handleDeleteApp(app: VaultAppDto) {
    const confirmed = await feedback.confirm({
      title: 'Confirmar exclusão',
      message: `Excluir o aplicativo "${app.name}" e todas as ${app.credentialCount} senha(s) vinculadas a ele? Esta ação não pode ser desfeita.`,
      confirmLabel: 'Excluir',
    });
    if (!confirmed) return;

    try {
      await apiClient.deleteVaultApp(app.id);
      onNotify(`Aplicativo "${app.name}" excluído.`, 'success');
      if (openCredsAppId === app.id) {
        setOpenCredsAppId(null);
      }
      await loadApps();
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Falha ao excluir aplicativo.',
        'error',
      );
    }
  }

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return apps.filter((app) => {
      if (categoryFilter === 'favorites' && !app.isFavorite) return false;
      if (
        categoryFilter !== 'all' &&
        categoryFilter !== 'favorites' &&
        app.category !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.url.toLowerCase().includes(q) ||
        app.description.toLowerCase().includes(q)
      );
    });
  }, [apps, appSearch, categoryFilter]);

  return (
    <div className="container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Senhas de Aplicativos</h1>
          <p className="page-subtitle">
            Cadastre cada aplicativo com sua URL clicável e organize todas as contas, senhas,
            observações e locais de códigos 2FA com criptografia AES-256-GCM.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingApp(null);
              setShowAppModal(true);
            }}
          >
            <PlusIcon size={16} />
            Novo aplicativo
          </button>
        </div>
      </header>

      <div className="toolbar">
        <div className="search-wrap">
          <SearchIcon size={16} className="search-icon" />
          <input
            type="search"
            className="input search-input"
            value={appSearch}
            onChange={(e) => setAppSearch(e.target.value)}
            placeholder="Buscar aplicativo por nome ou URL..."
            aria-label="Buscar aplicativos"
          />
        </div>

        <div className="filter-pills" role="group" aria-label="Filtrar aplicativos">
          <button
            type="button"
            className={`pill-btn ${categoryFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setCategoryFilter('all')}
          >
            Todos ({apps.length})
          </button>
          <button
            type="button"
            className={`pill-btn ${categoryFilter === 'favorites' ? 'is-active' : ''}`}
            onClick={() => setCategoryFilter('favorites')}
          >
            Favoritos ({apps.filter((a) => a.isFavorite).length})
          </button>
          {(Object.keys(VAULT_CATEGORY_LABELS) as VaultCategory[]).map((cat) => {
            const count = apps.filter((a) => a.category === cat).length;
            if (count === 0) return null;
            return (
              <button
                key={cat}
                type="button"
                className={`pill-btn ${categoryFilter === cat ? 'is-active' : ''}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {VAULT_CATEGORY_LABELS[cat]} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {loadingApps ? (
        <div className="schema-grid">
          {[1, 2, 3].map((n) => (
            <div key={n} className="surface-card schema-card">
              <div className="skeleton" style={{ height: '1.5rem', width: '60%' }} />
              <div className="skeleton" style={{ height: '3.5rem', width: '100%' }} />
              <div className="skeleton" style={{ height: '2.4rem', width: '100%' }} />
            </div>
          ))}
        </div>
      ) : appsError ? (
        <div className="state-box state-box-error" role="alert">
          <span className="state-icon">
            <AlertIcon size={22} />
          </span>
          <h2 className="state-title">Erro ao carregar aplicativos</h2>
          <p className="state-desc">{appsError}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void loadApps()}>
            <RefreshIcon size={16} />
            Tentar novamente
          </button>
        </div>
      ) : filteredApps.length === 0 ? (
        <div className="state-box">
          <span className="state-icon">
            <KeyIcon size={22} />
          </span>
          <h2 className="state-title">
            {apps.length === 0
              ? 'Nenhum aplicativo cadastrado ainda'
              : 'Nenhum aplicativo corresponde ao filtro'}
          </h2>
          <p className="state-desc">
            {apps.length === 0
              ? 'Crie seu primeiro aplicativo e já salve login, senha, observações e onde está o código 2FA tudo no mesmo pop-up.'
              : 'Limpe a pesquisa ou mude a categoria selecionada.'}
          </p>
          {apps.length === 0 && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingApp(null);
                setShowAppModal(true);
              }}
            >
              <PlusIcon size={16} />
              Criar primeiro aplicativo
            </button>
          )}
        </div>
      ) : (
        <div className="schema-grid">
          {filteredApps.map((app) => {
            const safeHref = toSafeHref(app.url);
            return (
              <article key={app.id} className="surface-card schema-card">
                <div className="schema-card-top">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      {app.isFavorite && (
                        <StarIcon
                          size={15}
                          filled
                          style={{ color: 'var(--color-warning)', flexShrink: 0 }}
                        />
                      )}
                      <h2 className="schema-card-title">{app.name}</h2>
                    </div>
                    {app.description && <p className="schema-card-desc">{app.description}</p>}
                  </div>
                  <span className="badge badge-neutral">
                    {VAULT_CATEGORY_LABELS[app.category]}
                  </span>
                </div>

                {safeHref && (
                  <a
                    href={safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="app-url-link"
                    title={`Abrir ${app.url} em nova aba`}
                  >
                    <span>{displayHost(app.url)}</span>
                    <ExternalLinkIcon size={13} style={{ flexShrink: 0 }} />
                  </a>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <span className="badge badge-accent tabular-nums">
                    <KeyIcon size={12} />
                    {app.credentialCount}{' '}
                    {app.credentialCount === 1 ? 'senha' : 'senhas'}
                  </span>
                  {app.twoFactorCount > 0 && (
                    <span className="badge badge-success tabular-nums">
                      <ShieldIcon size={12} />
                      {app.twoFactorCount} com 2FA
                    </span>
                  )}
                </div>

                <div className="schema-card-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ flex: 1 }}
                    onClick={() => setOpenCredsAppId(app.id)}
                  >
                    <KeyIcon size={14} />
                    Abrir senhas
                  </button>
                  {safeHref && (
                    <a
                      href={safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                      aria-label={`Abrir site ${app.name}`}
                      title="Abrir site em nova aba"
                    >
                      <ExternalLinkIcon size={14} />
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={`Editar ${app.name}`}
                    onClick={() => {
                      setEditingApp(app);
                      setShowAppModal(true);
                    }}
                  >
                    <EditIcon size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    aria-label={`Excluir ${app.name}`}
                    onClick={() => void handleDeleteApp(app)}
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {activeCredsApp && (
        <AppCredentialsModal
          app={activeCredsApp}
          onClose={() => setOpenCredsAppId(null)}
          onChanged={() => void loadApps()}
          onNotify={onNotify}
          onEditApp={(app) => {
            setOpenCredsAppId(null);
            setEditingApp(app);
            setShowAppModal(true);
          }}
        />
      )}

      {showAppModal && (
        <VaultAppModal
          appToEdit={editingApp}
          onClose={() => {
            setShowAppModal(false);
            setEditingApp(null);
          }}
          onNotify={onNotify}
          onSaved={(saved, isEdit, createdFirstCredential) => {
            setShowAppModal(false);
            setEditingApp(null);
            void loadApps();
            onNotify(
              isEdit
                ? `Aplicativo "${saved.name}" atualizado.`
                : createdFirstCredential
                  ? `Aplicativo "${saved.name}" e primeira senha salvos no Cofre.`
                  : `Aplicativo "${saved.name}" criado.`,
              'success',
            );
          }}
        />
      )}
    </div>
  );
}
