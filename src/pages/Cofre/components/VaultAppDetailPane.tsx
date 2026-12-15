import { useCallback, useEffect, useMemo, useState } from 'react';
import { feedback } from '../../../components/ui/FeedbackProvider';
import { ApiClientError, apiClient } from '../services/api-client';
import type {
  RevealedCredentialDto,
  VaultAppDto,
  VaultCategory,
  VaultCredentialSummaryDto,
} from '../types/api.types';
import { AppFavicon } from './AppFavicon';
import {
  AlertIcon,
  CloseIcon,
  CopyIcon,
  EditIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  KeyIcon,
  NoteIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
  SmartphoneIcon,
  StarIcon,
  TrashIcon,
} from './Icons';
import {
  CredentialForm,
  TWO_FACTOR_TYPE_LABELS,
  VAULT_CATEGORY_LABELS,
  displayHost,
  toSafeHref,
} from './VaultModals';

interface VaultAppDrawerProps {
  app: VaultAppDto;
  togglingFavorite: boolean;
  onToggleFavorite: (app: VaultAppDto) => void;
  onEditApp: (app: VaultAppDto) => void;
  onDeleteApp: (app: VaultAppDto) => void;
  onClose: () => void;
  onChanged: () => void;
  onNotify: (msg: string, type: 'success' | 'error') => void;
}

function CheckSmallIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function ArrowLeftIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  );
}

export function VaultAppDetailPane({
  app,
  togglingFavorite,
  onToggleFavorite,
  onEditApp,
  onDeleteApp,
  onClose,
  onChanged,
  onNotify,
}: VaultAppDrawerProps) {
  const [mode, setMode] = useState<'list' | 'create' | 'edit'>('list');
  const [editingCred, setEditingCred] = useState<VaultCredentialSummaryDto | null>(null);
  const [credentials, setCredentials] = useState<VaultCredentialSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [revealedMap, setRevealedMap] = useState<Record<string, RevealedCredentialDto>>({});
  const [revealedNotesMap, setRevealedNotesMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const loadCredentials = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.listVaultCredentials(app.id);
      setCredentials(list);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Não foi possível carregar as senhas deste aplicativo.',
      );
    } finally {
      setLoading(false);
    }
  }, [app.id]);

  useEffect(() => {
    setMode('list');
    setEditingCred(null);
    setSearch('');
    setRevealedMap({});
    setRevealedNotesMap({});
    void loadCredentials();
  }, [app.id, loadCredentials]);

  async function handleCopyText(text: string, label: string, keyId: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(keyId);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === keyId ? null : prev));
      }, 1800);
      onNotify(`${label} copiado para a área de transferência.`, 'success');
    } catch {
      onNotify(`Não foi possível copiar ${label.toLowerCase()}.`, 'error');
    }
  }

  async function handleRevealOrHide(credentialId: string) {
    if (revealedMap[credentialId]) {
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[credentialId];
        return next;
      });
      return;
    }

    setBusyId(credentialId);
    try {
      const revealed = await apiClient.revealVaultCredential(credentialId);
      setRevealedMap((prev) => ({ ...prev, [credentialId]: revealed }));
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Falha ao revelar credencial.',
        'error',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleNotes(credentialId: string) {
    if (revealedNotesMap[credentialId] !== undefined) {
      setRevealedNotesMap((prev) => {
        const next = { ...prev };
        delete next[credentialId];
        return next;
      });
      return;
    }

    if (revealedMap[credentialId]) {
      setRevealedNotesMap((prev) => ({ ...prev, [credentialId]: revealedMap[credentialId].notes }));
      return;
    }

    setBusyId(credentialId);
    try {
      const revealed = await apiClient.revealVaultCredential(credentialId);
      setRevealedNotesMap((prev) => ({ ...prev, [credentialId]: revealed.notes }));
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Falha ao carregar observações.',
        'error',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopyPasswordDirect(credentialId: string) {
    const keyId = `pwd:${credentialId}`;
    const existing = revealedMap[credentialId];
    if (existing) {
      await handleCopyText(existing.password, 'Senha', keyId);
      return;
    }
    setBusyId(credentialId);
    try {
      const revealed = await apiClient.revealVaultCredential(credentialId);
      await handleCopyText(revealed.password, 'Senha', keyId);
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Falha ao copiar senha.',
        'error',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleRefreshTotp(credentialId: string) {
    setBusyId(credentialId);
    try {
      const revealed = await apiClient.revealVaultCredential(credentialId);
      setRevealedMap((prev) => ({ ...prev, [credentialId]: revealed }));
    } catch {
      onNotify('Não foi possível atualizar o código TOTP.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteCredential(cred: VaultCredentialSummaryDto) {
    const label = cred.label || cred.login;
    const confirmed = await feedback.confirm({
      title: 'Confirmar exclusão',
      message: `Excluir a credencial "${label}"? Esta ação não pode ser desfeita.`,
      confirmLabel: 'Excluir',
    });
    if (!confirmed) return;

    try {
      await apiClient.deleteVaultCredential(cred.id);
      onNotify(`Credencial "${label}" excluída.`, 'success');
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[cred.id];
        return next;
      });
      await loadCredentials();
      onChanged();
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Falha ao excluir credencial.',
        'error',
      );
    }
  }

  const filteredCredentials = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return credentials;
    return credentials.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.login.toLowerCase().includes(q) ||
        c.url.toLowerCase().includes(q) ||
        c.twoFactorLocation.toLowerCase().includes(q),
    );
  }, [credentials, search]);

  const safeAppHref = toSafeHref(app.url);
  const categoryLabel = VAULT_CATEGORY_LABELS[app.category as VaultCategory] || app.category;

  return (
    <div className="pm-drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="pm-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`Credenciais de ${app.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* TOPO DO DRAWER */}
        <header className="pm-drawer__head">
          <div className="pm-drawer__head-top">
            <div className="pm-drawer__app-id">
              <AppFavicon name={app.name} url={app.url} category={app.category} size="lg" />
              <div className="pm-drawer__title-block">
                <div className="pm-drawer__title-row">
                  <h2 className="pm-drawer__title">{app.name}</h2>
                  <span className="pm-cat-tag">{categoryLabel}</span>
                </div>
                {safeAppHref ? (
                  <a
                    href={safeAppHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pm-drawer__url"
                    title={`Abrir ${app.url} em nova aba`}
                  >
                    <span>{displayHost(app.url)}</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                ) : (
                  <span className="pm-drawer__url-empty">Sem URL cadastrada</span>
                )}
              </div>
            </div>

            <button
              type="button"
              className="pm-icon-btn"
              onClick={onClose}
              aria-label="Fechar painel"
              title="Fechar (Esc)"
            >
              <CloseIcon size={18} />
            </button>
          </div>

          {app.description && <p className="pm-drawer__desc">{app.description}</p>}

          <div className="pm-drawer__toolbar">
            {mode === 'list' ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setEditingCred(null);
                  setMode('create');
                }}
              >
                <PlusIcon size={14} />
                Nova senha
              </button>
            ) : (
              <button
                type="button"
                className="pm-back-btn"
                onClick={() => {
                  setMode('list');
                  setEditingCred(null);
                }}
              >
                <ArrowLeftIcon />
                <span>Voltar para contas</span>
              </button>
            )}

            <div className="pm-drawer__toolbar-right">
              <button
                type="button"
                className={`pm-icon-btn ${app.isFavorite ? 'is-fav' : ''}`}
                disabled={togglingFavorite}
                onClick={() => onToggleFavorite(app)}
                aria-label={app.isFavorite ? 'Remover favorito' : 'Favoritar'}
                title={app.isFavorite ? 'Remover dos favoritos' : 'Favoritar'}
              >
                <StarIcon size={15} filled={app.isFavorite} />
              </button>
              <button
                type="button"
                className="pm-icon-btn"
                onClick={() => onEditApp(app)}
                aria-label={`Editar ${app.name}`}
                title="Editar aplicativo"
              >
                <EditIcon size={15} />
              </button>
              <button
                type="button"
                className="pm-icon-btn pm-icon-btn--danger"
                onClick={() => onDeleteApp(app)}
                aria-label={`Excluir ${app.name}`}
                title="Excluir aplicativo"
              >
                <TrashIcon size={15} />
              </button>
            </div>
          </div>
        </header>

        {/* CORPO DO DRAWER */}
        <div className="pm-drawer__body">
          {mode === 'create' || mode === 'edit' ? (
            <div className="pm-drawer__form">
              <CredentialForm
                app={app}
                credentialToEdit={mode === 'edit' ? editingCred : null}
                onCancel={() => {
                  setMode('list');
                  setEditingCred(null);
                }}
                onSaved={(isEdit) => {
                  setMode('list');
                  setEditingCred(null);
                  void loadCredentials();
                  onChanged();
                  onNotify(
                    isEdit ? 'Credencial atualizada com sucesso.' : 'Nova senha salva no Cofre.',
                    'success',
                  );
                }}
                onNotify={onNotify}
              />
            </div>
          ) : loading ? (
            <div className="pm-cred-stack">
              {[1, 2].map((n) => (
                <div key={n} className="pm-cred-card">
                  <div className="skeleton" style={{ height: '1rem', width: '40%' }} />
                  <div className="skeleton" style={{ height: '2.5rem', width: '100%' }} />
                  <div className="skeleton" style={{ height: '2.5rem', width: '100%' }} />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="state-box state-box-error" role="alert">
              <span className="state-icon">
                <AlertIcon size={20} />
              </span>
              <h3 className="state-title">Erro ao carregar senhas</h3>
              <p className="state-desc">{error}</p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadCredentials()}>
                <RefreshIcon size={14} />
                Tentar novamente
              </button>
            </div>
          ) : credentials.length === 0 ? (
            <div className="pm-drawer__empty">
              <span className="pm-drawer__empty-icon">
                <KeyIcon size={20} />
              </span>
              <h3>Nenhuma conta cadastrada</h3>
              <p>Adicione o primeiro login e senha para {app.name}.</p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setEditingCred(null);
                  setMode('create');
                }}
              >
                <PlusIcon size={14} />
                Adicionar senha
              </button>
            </div>
          ) : (
            <>
              {credentials.length > 2 && (
                <div className="pm-drawer-search">
                  <SearchIcon size={14} className="pm-drawer-search__icon" />
                  <input
                    type="search"
                    className="pm-drawer-search__input"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={`Filtrar ${credentials.length} contas...`}
                    aria-label="Filtrar contas"
                  />
                </div>
              )}

              <div className="pm-cred-stack">
                {filteredCredentials.map((cred) => {
                  const revealed = revealedMap[cred.id];
                  const isBusy = busyId === cred.id;
                  const credHref = toSafeHref(cred.url);
                  const loginCopied = copiedKey === `login:${cred.id}`;
                  const pwdCopied = copiedKey === `pwd:${cred.id}`;
                  const totpCopied = copiedKey === `totp:${cred.id}`;

                  return (
                    <article key={cred.id} className="pm-cred-card">
                      <div className="pm-cred-card__head">
                        <div className="pm-cred-card__title-wrap">
                          <h3 className="pm-cred-card__title">
                            {cred.label || 'Acesso principal'}
                          </h3>
                          {cred.isExclusive && (
                            <span
                              className="pm-badge pm-badge--exclusive"
                              title={`Visível somente para ${cred.ownerEmail || cred.ownerName || 'o criador'} e o administrador geral`}
                            >
                              <ShieldIcon size={11} />
                              Exclusiva{cred.ownerName ? ` • ${cred.ownerName}` : ''}
                            </span>
                          )}
                          {cred.hasTwoFactor && (
                            <span className="pm-badge pm-badge--2fa">
                              <SmartphoneIcon size={11} />
                              2FA
                            </span>
                          )}
                        </div>

                        <div className="pm-cred-card__actions">
                          <button
                            type="button"
                            className="pm-icon-btn"
                            title="Editar conta"
                            aria-label={`Editar ${cred.label || cred.login}`}
                            onClick={() => {
                              setEditingCred(cred);
                              setMode('edit');
                            }}
                          >
                            <EditIcon size={14} />
                          </button>
                          <button
                            type="button"
                            className="pm-icon-btn pm-icon-btn--danger"
                            title="Excluir conta"
                            aria-label={`Excluir ${cred.label || cred.login}`}
                            onClick={() => void handleDeleteCredential(cred)}
                          >
                            <TrashIcon size={14} />
                          </button>
                        </div>
                      </div>

                      {credHref && credHref !== safeAppHref && (
                        <a
                          href={credHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="pm-cred-url"
                        >
                          <span>{displayHost(cred.url)}</span>
                          <ExternalLinkIcon size={11} />
                        </a>
                      )}

                      <div className="pm-fields">
                        <div className="pm-field">
                          <span className="pm-field__label">Usuário / Login</span>
                          <div className="pm-field__row">
                            <code className="pm-field__val">{cred.login}</code>
                            <button
                              type="button"
                              className={`pm-action-chip ${loginCopied ? 'is-ok' : ''}`}
                              onClick={() => void handleCopyText(cred.login, 'Login', `login:${cred.id}`)}
                            >
                              {loginCopied ? <CheckSmallIcon /> : <CopyIcon size={13} />}
                              <span>{loginCopied ? 'Copiado' : 'Copiar'}</span>
                            </button>
                          </div>
                        </div>

                        <div className="pm-field">
                          <span className="pm-field__label">Senha</span>
                          <div className="pm-field__row">
                            <code className="pm-field__val pm-field__val--pwd">
                              {revealed ? revealed.password : '••••••••••••••'}
                            </code>
                            <div className="pm-field__group">
                              <button
                                type="button"
                                className="pm-action-chip"
                                disabled={isBusy}
                                onClick={() => void handleRevealOrHide(cred.id)}
                                title={revealed ? 'Ocultar senha' : 'Revelar senha'}
                              >
                                {revealed ? <EyeOffIcon size={13} /> : <EyeIcon size={13} />}
                                <span>{revealed ? 'Ocultar' : 'Ver'}</span>
                              </button>
                              <button
                                type="button"
                                className={`pm-action-chip pm-action-chip--solid ${pwdCopied ? 'is-ok' : ''}`}
                                disabled={isBusy}
                                onClick={() => void handleCopyPasswordDirect(cred.id)}
                              >
                                {pwdCopied ? <CheckSmallIcon /> : <CopyIcon size={13} />}
                                <span>{pwdCopied ? 'Copiada' : 'Copiar'}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      {cred.hasTwoFactor && (
                        <div className="pm-2fa-box">
                          <div className="pm-2fa-box__info">
                            <span className="pm-2fa-box__title">
                              <SmartphoneIcon size={13} />
                              {cred.twoFactorType
                                ? TWO_FACTOR_TYPE_LABELS[cred.twoFactorType]
                                : 'Autenticação 2FA'}
                            </span>
                            {cred.twoFactorLocation && (
                              <span className="pm-2fa-box__loc">
                                Local: <strong>{cred.twoFactorLocation}</strong>
                              </span>
                            )}
                          </div>

                          {cred.hasTotpSecret && (
                            <div className="pm-2fa-box__totp">
                              {revealed?.totpCode ? (
                                <>
                                  <span className="pm-totp-code tabular-nums">
                                    {revealed.totpCode.slice(0, 3)} {revealed.totpCode.slice(3)}
                                  </span>
                                  <span className="pm-totp-sec tabular-nums">
                                    {revealed.totpSecondsRemaining}s
                                  </span>
                                  <button
                                    type="button"
                                    className={`pm-action-chip ${totpCopied ? 'is-ok' : ''}`}
                                    onClick={() =>
                                      void handleCopyText(revealed.totpCode!, 'Código 2FA', `totp:${cred.id}`)
                                    }
                                  >
                                    {totpCopied ? <CheckSmallIcon /> : <CopyIcon size={13} />}
                                    <span>{totpCopied ? 'Copiado' : 'Copiar'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="pm-icon-btn"
                                    disabled={isBusy}
                                    title="Atualizar código 2FA"
                                    onClick={() => void handleRefreshTotp(cred.id)}
                                  >
                                    <RefreshIcon size={13} />
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="pm-action-chip"
                                  disabled={isBusy}
                                  onClick={() => void handleRevealOrHide(cred.id)}
                                >
                                  <ShieldIcon size={13} />
                                  <span>Gerar código 2FA</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {cred.hasNotes && (
                        <div className="pm-notes">
                          <button
                            type="button"
                            className="pm-notes__btn"
                            disabled={isBusy}
                            onClick={() => void handleToggleNotes(cred.id)}
                          >
                            <NoteIcon size={13} />
                            <span>
                              {revealedNotesMap[cred.id] !== undefined
                                ? 'Ocultar observações'
                                : 'Ver observações'}
                            </span>
                          </button>

                          {revealedNotesMap[cred.id] !== undefined && (
                            <div className="pm-notes__content">
                              {revealedNotesMap[cred.id] || 'Sem observações registradas.'}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
