import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { feedback } from '../../../components/ui/FeedbackProvider';
import { ApiClientError, apiClient } from '../services/api-client';
import type {
  ApiKeyEnvironment,
  ApiKeyStatus,
  ApiKeySummaryDto,
  RevealedApiKeyDto,
} from '../types/api.types';
import {
  AlertIcon,
  CloseIcon,
  CopyIcon,
  EditIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  NoteIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  StarIcon,
  TerminalIcon,
  TrashIcon,
} from './Icons';
import { displayHost, toSafeHref } from './VaultModals';

interface ApiKeysWorkspaceProps {
  onNotify: (message: string, type: 'success' | 'error') => void;
}

interface ProviderTemplate {
  provider: string;
  envVarName: string;
  consoleUrl: string;
}

const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  { provider: 'OpenAI', envVarName: 'OPENAI_API_KEY', consoleUrl: 'https://platform.openai.com/api-keys' },
  { provider: 'Anthropic', envVarName: 'ANTHROPIC_API_KEY', consoleUrl: 'https://console.anthropic.com/settings/keys' },
  { provider: 'Google Gemini', envVarName: 'GEMINI_API_KEY', consoleUrl: 'https://aistudio.google.com/apikey' },
  { provider: 'Stripe', envVarName: 'STRIPE_SECRET_KEY', consoleUrl: 'https://dashboard.stripe.com/apikeys' },
  { provider: 'AWS', envVarName: 'AWS_SECRET_ACCESS_KEY', consoleUrl: 'https://console.aws.amazon.com/iam' },
  { provider: 'GitHub', envVarName: 'GITHUB_TOKEN', consoleUrl: 'https://github.com/settings/tokens' },
  { provider: 'Resend', envVarName: 'RESEND_API_KEY', consoleUrl: 'https://resend.com/api-keys' },
  { provider: 'Cloudflare', envVarName: 'CLOUDFLARE_API_TOKEN', consoleUrl: 'https://dash.cloudflare.com/profile/api-tokens' },
];

function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function envBadge(env: ApiKeyEnvironment): { text: string; cls: string } {
  if (env === 'production') return { text: 'Produção', cls: 'badge-danger' };
  if (env === 'staging') return { text: 'Homologação', cls: 'badge-warning' };
  return { text: 'Desenvolvimento', cls: 'badge-info' };
}

function statusBadge(status: ApiKeyStatus): { text: string; cls: string } {
  if (status === 'active') return { text: 'Ativa', cls: 'badge-success' };
  if (status === 'inactive') return { text: 'Inativa', cls: 'badge-warning' };
  return { text: 'Revogada', cls: 'badge-danger' };
}

function formatExpiration(isoDate: string | null): { label: string; isExpired: boolean } | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return null;
  const isExpired = parsed.getTime() < Date.now();
  const formatted = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(parsed);
  return {
    label: isExpired ? `Expirada em ${formatted}` : `Expira em ${formatted}`,
    isExpired,
  };
}

/* ==================== Pop-up de Cadastro / Edição de Chave de API ==================== */
interface ApiKeyModalProps {
  itemToEdit: ApiKeySummaryDto | null;
  onClose: () => void;
  onSaved: (saved: ApiKeySummaryDto, isEdit: boolean) => void;
}

function ApiKeyModal({ itemToEdit, onClose, onSaved }: ApiKeyModalProps) {
  const isEdit = Boolean(itemToEdit);

  const [provider, setProvider] = useState(itemToEdit?.provider ?? '');
  const [name, setName] = useState(itemToEdit?.name ?? '');
  const [environment, setEnvironment] = useState<ApiKeyEnvironment>(
    itemToEdit?.environment ?? 'production',
  );
  const [status, setStatus] = useState<ApiKeyStatus>(itemToEdit?.status ?? 'active');
  const [envVarName, setEnvVarName] = useState(itemToEdit?.envVarName ?? '');
  const [consoleUrl, setConsoleUrl] = useState(itemToEdit?.consoleUrl ?? '');
  const [orgOrProjectId, setOrgOrProjectId] = useState(itemToEdit?.orgOrProjectId ?? '');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(!isEdit);
  const [notes, setNotes] = useState('');
  const [expiresAt, setExpiresAt] = useState(itemToEdit?.expiresAt?.slice(0, 10) ?? '');
  const [isFavorite, setIsFavorite] = useState(itemToEdit?.isFavorite ?? false);

  const [loadingSecrets, setLoadingSecrets] = useState(isEdit);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!itemToEdit) return;
    let cancelled = false;

    async function loadNotes() {
      setLoadingSecrets(true);
      try {
        const revealed = await apiClient.revealApiKey(itemToEdit!.id);
        if (!cancelled) {
          setNotes(revealed.notes);
        }
      } catch {
        // Permite editar os demais campos mesmo sem carregar notas
      } finally {
        if (!cancelled) {
          setLoadingSecrets(false);
        }
      }
    }

    void loadNotes();
    return () => {
      cancelled = true;
    };
  }, [itemToEdit]);

  function applyTemplate(tpl: ProviderTemplate) {
    setProvider(tpl.provider);
    if (!envVarName.trim()) setEnvVarName(tpl.envVarName);
    if (!consoleUrl.trim()) setConsoleUrl(tpl.consoleUrl);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    const normalizedUrl = consoleUrl.trim() ? normalizeUrlInput(consoleUrl) : '';
    const cleanedEnv = envVarName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');

    try {
      if (isEdit && itemToEdit) {
        const updated = await apiClient.updateApiKey(itemToEdit.id, {
          name,
          provider,
          environment,
          status,
          envVarName: cleanedEnv,
          consoleUrl: normalizedUrl,
          orgOrProjectId,
          ...(apiKey.trim() ? { apiKey } : {}),
          notes,
          expiresAt: expiresAt.trim() || null,
          isFavorite,
        });
        onSaved(updated, true);
      } else {
        const created = await apiClient.createApiKey({
          name,
          provider,
          environment,
          status,
          envVarName: cleanedEnv,
          consoleUrl: normalizedUrl,
          orgOrProjectId,
          apiKey,
          notes,
          expiresAt: expiresAt.trim() || null,
          isFavorite,
        });
        onSaved(created, false);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Não foi possível salvar a chave de API.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-dialog"
        style={{ maxWidth: '40rem' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="apikey-modal-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="apikey-modal-title" style={{ fontSize: '1.15rem' }}>
              {isEdit ? `Editar chave: ${itemToEdit?.name}` : 'Nova chave de API'}
            </h2>
            <p className="field-hint" style={{ marginTop: '0.2rem' }}>
              Armazenada com criptografia AES-256-GCM. Nunca exibida completa nas listagens.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" aria-label="Fechar" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {errorMessage && (
              <div className="alert alert-danger" role="alert">
                <AlertIcon size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{errorMessage}</span>
              </div>
            )}

            {!isEdit && (
              <div className="field">
                <span className="field-label">Atalhos de provedores</span>
                <div className="filter-pills">
                  {PROVIDER_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.provider}
                      type="button"
                      className={`pill-btn ${provider.toLowerCase() === tpl.provider.toLowerCase() ? 'is-active' : ''}`}
                      onClick={() => applyTemplate(tpl)}
                    >
                      {tpl.provider}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="apikey-provider">
                  Provedor / Serviço
                </label>
                <input
                  id="apikey-provider"
                  className="input"
                  type="text"
                  required
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                  placeholder="Ex.: OpenAI, Anthropic, Stripe"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="apikey-name">
                  Nome da chave / Projeto
                </label>
                <input
                  id="apikey-name"
                  className="input"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Agente Comercial Produção"
                />
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="apikey-env">
                  Ambiente
                </label>
                <select
                  id="apikey-env"
                  className="select"
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value as ApiKeyEnvironment)}
                >
                  <option value="production">Produção</option>
                  <option value="staging">Homologação</option>
                  <option value="development">Desenvolvimento</option>
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="apikey-status">
                  Status
                </label>
                <select
                  id="apikey-status"
                  className="select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ApiKeyStatus)}
                >
                  <option value="active">Ativa</option>
                  <option value="inactive">Inativa</option>
                  <option value="revoked">Revogada</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="apikey-secret">
                <span>{isEdit ? 'Nova chave secreta (vazio mantém atual)' : 'Chave secreta / Token'}</span>
              </label>
              <div className="input-group">
                <input
                  id="apikey-secret"
                  className="input mono"
                  type={showKey ? 'text' : 'password'}
                  autoComplete="off"
                  required={!isEdit}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={
                    isEdit
                      ? `${itemToEdit?.keyPreview} (deixe em branco para manter)`
                      : 'sk-... / sk-ant-... / token'
                  }
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-icon"
                  aria-label={showKey ? 'Ocultar chave' : 'Mostrar chave'}
                  onClick={() => setShowKey((prev) => !prev)}
                >
                  {showKey ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
                </button>
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="apikey-envvar">
                  Variável .env <span className="field-hint">(opcional)</span>
                </label>
                <input
                  id="apikey-envvar"
                  className="input mono"
                  type="text"
                  value={envVarName}
                  onChange={(e) => setEnvVarName(e.target.value.toUpperCase())}
                  placeholder="OPENAI_API_KEY"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="apikey-org">
                  Org / Project ID <span className="field-hint">(opcional)</span>
                </label>
                <input
                  id="apikey-org"
                  className="input mono"
                  type="text"
                  value={orgOrProjectId}
                  onChange={(e) => setOrgOrProjectId(e.target.value)}
                  placeholder="org-xxxx / proj_xxxx"
                />
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="apikey-url">
                  URL do painel / console <span className="field-hint">(opcional)</span>
                </label>
                <input
                  id="apikey-url"
                  className="input mono"
                  type="url"
                  inputMode="url"
                  value={consoleUrl}
                  onChange={(e) => setConsoleUrl(e.target.value)}
                  placeholder="https://platform.openai.com/api-keys"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="apikey-expires">
                  Data de expiração <span className="field-hint">(opcional)</span>
                </label>
                <input
                  id="apikey-expires"
                  className="input"
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="apikey-notes">
                Observações / Escopos / Onde está em uso <span className="field-hint">(opcional)</span>
              </label>
              <textarea
                id="apikey-notes"
                className="textarea"
                rows={3}
                disabled={loadingSecrets}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: Limite de US$ 100/mês, usada no servidor n8n e no robô WhatsApp..."
              />
            </div>

            <label className="toggle-label">
              <input
                type="checkbox"
                checked={isFavorite}
                onChange={(e) => setIsFavorite(e.target.checked)}
              />
              <span>Fixar nos favoritos</span>
            </label>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting || loadingSecrets}>
              {submitting ? 'Salvando...' : isEdit ? 'Salvar alterações' : 'Salvar chave de API'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ==================== Workspace Principal de Chaves de API ==================== */
export function ApiKeysWorkspace({ onNotify }: ApiKeysWorkspaceProps) {
  const [items, setItems] = useState<ApiKeySummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ApiKeyStatus>('all');

  const [revealedMap, setRevealedMap] = useState<Record<string, RevealedApiKeyDto>>({});
  const [revealedNotesMap, setRevealedNotesMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<ApiKeySummaryDto | null>(null);

  const loadApiKeys = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.listApiKeys();
      setItems(list);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Não foi possível carregar as chaves de API.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApiKeys();
  }, [loadApiKeys]);

  const providers = useMemo(() => {
    const unique = new Set(items.map((i) => i.provider));
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (providerFilter !== 'all' && item.provider !== providerFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.provider.toLowerCase().includes(q) ||
        item.envVarName.toLowerCase().includes(q) ||
        item.orgOrProjectId.toLowerCase().includes(q)
      );
    });
  }, [items, search, providerFilter, statusFilter]);

  async function handleRevealOrHide(id: string) {
    if (revealedMap[id]) {
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }

    setBusyId(id);
    try {
      const revealed = await apiClient.revealApiKey(id);
      setRevealedMap((prev) => ({ ...prev, [id]: revealed }));
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Não foi possível revelar a chave.',
        'error',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleNotes(id: string) {
    if (revealedNotesMap[id] !== undefined) {
      setRevealedNotesMap((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }

    if (revealedMap[id]) {
      setRevealedNotesMap((prev) => ({ ...prev, [id]: revealedMap[id].notes }));
      return;
    }

    setBusyId(id);
    try {
      const revealed = await apiClient.revealApiKey(id);
      setRevealedNotesMap((prev) => ({ ...prev, [id]: revealed.notes }));
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Não foi possível carregar as observações.',
        'error',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopyKey(item: ApiKeySummaryDto, asEnvFormat: boolean) {
    let secret = revealedMap[item.id]?.apiKey;
    if (!secret) {
      setBusyId(item.id);
      try {
        const revealed = await apiClient.revealApiKey(item.id);
        secret = revealed.apiKey;
      } catch (err) {
        onNotify(
          err instanceof ApiClientError ? err.message : 'Falha ao obter chave para cópia.',
          'error',
        );
        return;
      } finally {
        setBusyId(null);
      }
    }

    const textToCopy =
      asEnvFormat && item.envVarName ? `${item.envVarName}=${secret}` : secret;

    try {
      await navigator.clipboard.writeText(textToCopy);
      onNotify(
        asEnvFormat && item.envVarName
          ? `Variável ${item.envVarName}=... copiada!`
          : `Chave "${item.name}" copiada para a área de transferência.`,
        'success',
      );
    } catch {
      onNotify('Não foi possível copiar para a área de transferência.', 'error');
    }
  }

  async function handleDelete(item: ApiKeySummaryDto) {
    const confirmed = await feedback.confirm({
      title: 'Confirmar exclusão',
      message: `Excluir a chave "${item.name}" (${item.provider}) do Cofre? Lembre-se de revogá-la também no painel do provedor se não estiver mais em uso.`,
      confirmLabel: 'Excluir',
    });
    if (!confirmed) return;

    try {
      await apiClient.deleteApiKey(item.id);
      onNotify(`Chave "${item.name}" excluída.`, 'success');
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      await loadApiKeys();
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Falha ao excluir chave de API.',
        'error',
      );
    }
  }

  return (
    <div className="container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Chaves de API</h1>
          <p className="page-subtitle">
            Centralize tokens e chaves de provedores como OpenAI, Anthropic, Gemini, Stripe e AWS
            com criptografia AES-256-GCM, cópia rápida em formato <span className="mono">.env</span>{' '}
            e trilha de auditoria.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingItem(null);
              setShowModal(true);
            }}
          >
            <PlusIcon size={16} />
            Nova chave de API
          </button>
        </div>
      </header>

      <div className="toolbar">
        <div className="search-wrap">
          <SearchIcon size={16} className="search-icon" />
          <input
            type="search"
            className="input search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por provedor, nome ou variável .env..."
            aria-label="Buscar chaves de API"
          />
        </div>

        <div className="filter-pills" role="group" aria-label="Filtrar por status">
          <button
            type="button"
            className={`pill-btn ${statusFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setStatusFilter('all')}
          >
            Todas ({items.length})
          </button>
          <button
            type="button"
            className={`pill-btn ${statusFilter === 'active' ? 'is-active' : ''}`}
            onClick={() => setStatusFilter('active')}
          >
            Ativas ({items.filter((i) => i.status === 'active').length})
          </button>
          <button
            type="button"
            className={`pill-btn ${statusFilter === 'inactive' ? 'is-active' : ''}`}
            onClick={() => setStatusFilter('inactive')}
          >
            Inativas ({items.filter((i) => i.status === 'inactive').length})
          </button>
          <button
            type="button"
            className={`pill-btn ${statusFilter === 'revoked' ? 'is-active' : ''}`}
            onClick={() => setStatusFilter('revoked')}
          >
            Revogadas ({items.filter((i) => i.status === 'revoked').length})
          </button>
        </div>
      </div>

      {providers.length > 1 && (
        <div className="filter-pills" role="group" aria-label="Filtrar por provedor">
          <button
            type="button"
            className={`pill-btn ${providerFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setProviderFilter('all')}
          >
            Todos os provedores
          </button>
          {providers.map((prov) => (
            <button
              key={prov}
              type="button"
              className={`pill-btn ${providerFilter === prov ? 'is-active' : ''}`}
              onClick={() => setProviderFilter(prov)}
            >
              {prov}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="credential-list">
          {[1, 2, 3].map((n) => (
            <div key={n} className="credential-card">
              <div className="skeleton" style={{ height: '1.5rem', width: '45%' }} />
              <div className="skeleton" style={{ height: '3.8rem', width: '100%' }} />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="state-box state-box-error" role="alert">
          <span className="state-icon">
            <AlertIcon size={22} />
          </span>
          <h2 className="state-title">Erro ao carregar chaves de API</h2>
          <p className="state-desc">{error}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void loadApiKeys()}>
            <RefreshIcon size={16} />
            Tentar novamente
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="state-box">
          <span className="state-icon">
            <TerminalIcon size={22} />
          </span>
          <h2 className="state-title">
            {items.length === 0
              ? 'Nenhuma chave de API cadastrada ainda'
              : 'Nenhuma chave corresponde aos filtros'}
          </h2>
          <p className="state-desc">
            {items.length === 0
              ? 'Guarde suas chaves da OpenAI, Anthropic, Google Gemini, Stripe, AWS e outros provedores com segurança e copie em 1 clique.'
              : 'Limpe a busca ou altere os filtros de status e provedor.'}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingItem(null);
                setShowModal(true);
              }}
            >
              <PlusIcon size={16} />
              Cadastrar primeira chave de API
            </button>
          )}
        </div>
      ) : (
        <div className="credential-list">
          {filteredItems.map((item) => {
            const env = envBadge(item.environment);
            const st = statusBadge(item.status);
            const exp = formatExpiration(item.expiresAt);
            const revealed = revealedMap[item.id];
            const isBusy = busyId === item.id;
            const safeConsoleHref = item.consoleUrl ? toSafeHref(item.consoleUrl) : null;

            return (
              <article key={item.id} className="credential-card">
                <div className="credential-header">
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: '0.45rem',
                      }}
                    >
                      {item.isFavorite && (
                        <StarIcon
                          size={15}
                          filled
                          style={{ color: 'var(--color-warning)', flexShrink: 0 }}
                        />
                      )}
                      <span className="badge badge-accent">{item.provider}</span>
                      <h2 style={{ fontSize: 'var(--text-lg)', overflowWrap: 'anywhere' }}>
                        {item.name}
                      </h2>
                      <span className={`badge ${env.cls}`}>{env.text}</span>
                      <span className={`badge ${st.cls}`}>{st.text}</span>
                      {exp && (
                        <span className={`badge ${exp.isExpired ? 'badge-danger' : 'badge-neutral'}`}>
                          {exp.label}
                        </span>
                      )}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: '0.75rem',
                        marginTop: '0.35rem',
                      }}
                    >
                      {item.envVarName && (
                        <span className="priv-chip">{item.envVarName}</span>
                      )}
                      {item.orgOrProjectId && (
                        <span className="field-hint mono">ID: {item.orgOrProjectId}</span>
                      )}
                      {safeConsoleHref && (
                        <a
                          href={safeConsoleHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="app-url-link"
                        >
                          <span>{displayHost(item.consoleUrl)}</span>
                          <ExternalLinkIcon size={13} />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setEditingItem(item);
                        setShowModal(true);
                      }}
                    >
                      <EditIcon size={14} />
                      Editar
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      aria-label={`Excluir ${item.name}`}
                      onClick={() => void handleDelete(item)}
                    >
                      <TrashIcon size={14} />
                    </button>
                  </div>
                </div>

                <div className="secret-box">
                  <div className="secret-box-text">
                    <span className="secret-box-label">Chave de API</span>
                    <span className="secret-box-value">
                      {revealed ? revealed.apiKey : item.keyPreview}
                    </span>
                  </div>
                  <div className="secret-box-actions" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={isBusy}
                      onClick={() => void handleRevealOrHide(item.id)}
                    >
                      {revealed ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
                      {revealed ? 'Ocultar' : 'Ver'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isBusy}
                      onClick={() => void handleCopyKey(item, false)}
                    >
                      <CopyIcon size={14} />
                      Copiar chave
                    </button>
                    {item.envVarName && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={isBusy}
                        onClick={() => void handleCopyKey(item, true)}
                        title={`Copiar no formato ${item.envVarName}=...`}
                      >
                        <TerminalIcon size={14} />
                        Copiar .env
                      </button>
                    )}
                  </div>
                </div>

                {item.hasNotes && (
                  <div>
                    {revealedNotesMap[item.id] !== undefined ? (
                      <div className="notes-box">
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.5rem',
                            marginBottom: '0.25rem',
                          }}
                        >
                          <span
                            style={{
                              fontSize: '0.7rem',
                              fontWeight: 600,
                              textTransform: 'uppercase',
                              letterSpacing: '0.05em',
                              color: 'var(--ink-muted)',
                            }}
                          >
                            Observações / Escopos
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ minHeight: 'auto', padding: '0.15rem 0.45rem' }}
                            onClick={() => void handleToggleNotes(item.id)}
                          >
                            Ocultar
                          </button>
                        </div>
                        {revealedNotesMap[item.id]}
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ paddingLeft: 0 }}
                        disabled={isBusy}
                        onClick={() => void handleToggleNotes(item.id)}
                      >
                        <NoteIcon size={14} />
                        Ver observações
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {showModal && (
        <ApiKeyModal
          itemToEdit={editingItem}
          onClose={() => {
            setShowModal(false);
            setEditingItem(null);
          }}
          onSaved={(saved, isEdit) => {
            setShowModal(false);
            setEditingItem(null);
            setRevealedMap({});
            void loadApiKeys();
            onNotify(
              isEdit
                ? `Chave "${saved.name}" atualizada.`
                : `Chave "${saved.name}" (${saved.provider}) salva no Cofre.`,
              'success',
            );
          }}
        />
      )}
    </div>
  );
}
