import { useCallback, useEffect, useMemo, useState } from 'react';
import { feedback } from '../../../components/ui/FeedbackProvider';
import { ApiClientError, apiClient } from '../services/api-client';
import type { VaultAppDto, VaultCategory } from '../types/api.types';
import { AppFavicon } from './AppFavicon';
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
import { VaultAppDetailPane } from './VaultAppDetailPane';
import {
  VAULT_CATEGORY_LABELS,
  VaultAppModal,
  displayHost,
  toSafeHref,
} from './VaultModals';

interface VaultWorkspaceProps {
  onNotify: (message: string, type: 'success' | 'error') => void;
}

function ChevronRightIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

export function VaultWorkspace({ onNotify }: VaultWorkspaceProps) {
  const [apps, setApps] = useState<VaultAppDto[]>([]);
  const [loadingApps, setLoadingApps] = useState(true);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [appSearch, setAppSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'favorites' | VaultCategory>('all');
  const [drawerAppId, setDrawerAppId] = useState<string | null>(null);
  const [togglingFavId, setTogglingFavId] = useState<string | null>(null);

  const [showAppModal, setShowAppModal] = useState(false);
  const [editingApp, setEditingApp] = useState<VaultAppDto | null>(null);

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

  const stats = useMemo(() => {
    const totalCreds = apps.reduce((sum, a) => sum + (a.credentialCount || 0), 0);
    const total2fa = apps.reduce((sum, a) => sum + (a.twoFactorCount || 0), 0);
    const totalFavs = apps.filter((a) => a.isFavorite).length;
    return { totalApps: apps.length, totalCreds, total2fa, totalFavs };
  }, [apps]);

  const activeDrawerApp = useMemo(
    () => (drawerAppId ? apps.find((a) => a.id === drawerAppId) ?? null : null),
    [apps, drawerAppId],
  );

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return apps
      .filter((app) => {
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
          app.description.toLowerCase().includes(q) ||
          (VAULT_CATEGORY_LABELS[app.category] || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
        return a.name.localeCompare(b.name, 'pt-BR');
      });
  }, [apps, appSearch, categoryFilter]);

  async function handleToggleFavorite(app: VaultAppDto) {
    if (togglingFavId) return;
    const nextFav = !app.isFavorite;
    setTogglingFavId(app.id);
    setApps((prev) => prev.map((item) => (item.id === app.id ? { ...item, isFavorite: nextFav } : item)));
    try {
      await apiClient.updateVaultApp(app.id, {
        name: app.name,
        url: app.url,
        category: app.category,
        description: app.description,
        isFavorite: nextFav,
      });
    } catch (err) {
      setApps((prev) => prev.map((item) => (item.id === app.id ? { ...item, isFavorite: app.isFavorite } : item)));
      onNotify(
        err instanceof ApiClientError ? err.message : 'Não foi possível atualizar favorito.',
        'error',
      );
    } finally {
      setTogglingFavId(null);
    }
  }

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
      if (drawerAppId === app.id) {
        setDrawerAppId(null);
      }
      await loadApps();
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Falha ao excluir aplicativo.',
        'error',
      );
    }
  }

  const availableCategories = useMemo(
    () =>
      (Object.keys(VAULT_CATEGORY_LABELS) as VaultCategory[])
        .map((cat) => ({
          key: cat,
          label: VAULT_CATEGORY_LABELS[cat],
          count: apps.filter((a) => a.category === cat).length,
        }))
        .filter((c) => c.count > 0),
    [apps],
  );

  return (
    <div className="container pm-vault">
      {/* BARRA SUPERIOR DO GERENCIADOR DE SENHAS */}
      <div className="pm-bar">
        <div className="pm-bar__search">
          <SearchIcon size={16} className="pm-bar__search-icon" />
          <input
            type="search"
            className="pm-bar__search-input"
            value={appSearch}
            onChange={(e) => setAppSearch(e.target.value)}
            placeholder="Buscar no cofre por aplicativo, domínio ou categoria..."
            aria-label="Buscar no cofre"
          />
        </div>

        <div className="pm-bar__controls">
          <button
            type="button"
            className={`pm-fav-filter ${categoryFilter === 'favorites' ? 'is-active' : ''}`}
            onClick={() =>
              setCategoryFilter((prev) => (prev === 'favorites' ? 'all' : 'favorites'))
            }
            title="Filtrar favoritos"
          >
            <StarIcon size={14} filled={categoryFilter === 'favorites'} />
            <span>Favoritos</span>
            {stats.totalFavs > 0 && <span className="pm-fav-filter__count tabular-nums">{stats.totalFavs}</span>}
          </button>

          <select
            className="pm-cat-select"
            value={categoryFilter === 'favorites' ? 'all' : categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | VaultCategory)}
            aria-label="Filtrar por categoria"
          >
            <option value="all">Todas categorias ({apps.length})</option>
            {availableCategories.map((cat) => (
              <option key={cat.key} value={cat.key}>
                {cat.label} ({cat.count})
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-primary pm-new-btn"
            onClick={() => {
              setEditingApp(null);
              setShowAppModal(true);
            }}
          >
            <PlusIcon size={16} />
            <span>Novo item</span>
          </button>
        </div>
      </div>

      {/* CONTEÚDO PRINCIPAL — DIRETÓRIO DE SENHAS (BITWARDEN / PROTON PASS) */}
      {loadingApps ? (
        <div className="pm-table-card">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="pm-row pm-row--skeleton">
              <div className="skeleton" style={{ width: '36px', height: '36px', borderRadius: '10px' }} />
              <div style={{ flex: 1, display: 'grid', gap: '0.38rem' }}>
                <div className="skeleton" style={{ height: '0.95rem', width: '34%' }} />
                <div className="skeleton" style={{ height: '0.75rem', width: '22%' }} />
              </div>
              <div className="skeleton" style={{ height: '1.45rem', width: '5.5rem', borderRadius: '6px' }} />
              <div className="skeleton" style={{ height: '1.45rem', width: '5rem', borderRadius: '999px' }} />
            </div>
          ))}
        </div>
      ) : appsError ? (
        <div className="state-box state-box-error" role="alert">
          <span className="state-icon">
            <AlertIcon size={22} />
          </span>
          <h2 className="state-title">Erro ao carregar o cofre</h2>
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
              ? 'Seu cofre de senhas está vazio'
              : 'Nenhum item corresponde à busca'}
          </h2>
          <p className="state-desc">
            {apps.length === 0
              ? 'Adicione o primeiro aplicativo com login, senha, observações e código 2FA criptografados com AES-256-GCM.'
              : 'Limpe o campo de busca ou troque o filtro de categoria.'}
          </p>
          {apps.length === 0 ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingApp(null);
                setShowAppModal(true);
              }}
            >
              <PlusIcon size={16} />
              Adicionar primeiro item
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setAppSearch('');
                setCategoryFilter('all');
              }}
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <section className="pm-table-card" aria-label="Cofre de senhas de aplicativos">
          <div className="pm-table-head" aria-hidden="true">
            <span>Serviço / Aplicativo</span>
            <span>Categoria</span>
            <span>Credenciais</span>
            <span className="pm-table-head__right">Ações</span>
          </div>

          <div className="pm-table-body">
            {filteredApps.map((app) => {
              const safeHref = toSafeHref(app.url);
              const isOpen = drawerAppId === app.id;
              return (
                <div
                  key={app.id}
                  className={`pm-row ${isOpen ? 'is-open' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setDrawerAppId(app.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDrawerAppId(app.id);
                    }
                  }}
                >
                  <div className="pm-row__service">
                    <button
                      type="button"
                      className={`pm-star-btn ${app.isFavorite ? 'is-fav' : ''}`}
                      aria-label={app.isFavorite ? `Remover ${app.name} dos favoritos` : `Favoritar ${app.name}`}
                      title={app.isFavorite ? 'Remover dos favoritos' : 'Favoritar'}
                      disabled={togglingFavId === app.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggleFavorite(app);
                      }}
                    >
                      <StarIcon size={15} filled={app.isFavorite} />
                    </button>

                    <AppFavicon name={app.name} url={app.url} category={app.category} />

                    <div className="pm-row__meta">
                      <span className="pm-row__name">{app.name}</span>
                      <div className="pm-row__sub">
                        {safeHref ? (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="pm-row__domain"
                            title={`Abrir ${app.url} em nova aba`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span>{displayHost(app.url)}</span>
                            <ExternalLinkIcon size={11} />
                          </a>
                        ) : (
                          <span className="pm-row__domain-empty">
                            {app.description || 'Sem URL cadastrada'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pm-row__cat">
                    <span className="pm-cat-tag">{VAULT_CATEGORY_LABELS[app.category]}</span>
                  </div>

                  <div className="pm-row__creds">
                    <span className="pm-count-pill tabular-nums">
                      <KeyIcon size={12} />
                      {app.credentialCount} {app.credentialCount === 1 ? 'conta' : 'contas'}
                    </span>
                    {app.twoFactorCount > 0 && (
                      <span className="pm-2fa-tag tabular-nums" title={`${app.twoFactorCount} conta(s) com 2FA`}>
                        <ShieldIcon size={12} />
                        2FA
                      </span>
                    )}
                  </div>

                  <div className="pm-row__actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="pm-open-pill"
                      onClick={() => setDrawerAppId(app.id)}
                    >
                      <span>Ver senhas</span>
                      <ChevronRightIcon />
                    </button>

                    {safeHref && (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="pm-icon-btn"
                        aria-label={`Abrir ${app.name}`}
                        title="Abrir site em nova aba"
                      >
                        <ExternalLinkIcon size={15} />
                      </a>
                    )}
                    <button
                      type="button"
                      className="pm-icon-btn"
                      aria-label={`Editar ${app.name}`}
                      title="Editar aplicativo"
                      onClick={() => {
                        setEditingApp(app);
                        setShowAppModal(true);
                      }}
                    >
                      <EditIcon size={15} />
                    </button>
                    <button
                      type="button"
                      className="pm-icon-btn pm-icon-btn--danger"
                      aria-label={`Excluir ${app.name}`}
                      title="Excluir aplicativo"
                      onClick={() => void handleDeleteApp(app)}
                    >
                      <TrashIcon size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <footer className="pm-table-foot tabular-nums">
            <span>
              Mostrando <strong>{filteredApps.length}</strong> de {stats.totalApps}{' '}
              {stats.totalApps === 1 ? 'aplicativo' : 'aplicativos'}
            </span>
            <span className="pm-table-foot__right">
              <ShieldIcon size={13} />
              <span>
                {stats.totalCreds} {stats.totalCreds === 1 ? 'conta criptografada' : 'contas criptografadas'}
                {stats.total2fa > 0 ? ` • ${stats.total2fa} com 2FA` : ''}
              </span>
            </span>
          </footer>
        </section>
      )}

      {/* PAINEL LATERAL DESLIZANTE (SLIDE-OVER DRAWER) DE CREDENCIAIS */}
      {activeDrawerApp && (
        <VaultAppDetailPane
          app={activeDrawerApp}
          togglingFavorite={togglingFavId === activeDrawerApp.id}
          onToggleFavorite={(a) => void handleToggleFavorite(a)}
          onEditApp={(a) => {
            setEditingApp(a);
            setShowAppModal(true);
          }}
          onDeleteApp={(a) => void handleDeleteApp(a)}
          onClose={() => setDrawerAppId(null)}
          onChanged={() => void loadApps()}
          onNotify={onNotify}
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
            setDrawerAppId(saved.id);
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
