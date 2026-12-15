import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { feedback } from '../../../components/ui/FeedbackProvider';
import { ApiClientError, apiClient } from '../services/api-client';
import type {
  RevealedCredentialDto,
  TwoFactorType,
  VaultAppDto,
  VaultCategory,
  VaultCredentialSummaryDto,
} from '../types/api.types';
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

export const VAULT_CATEGORY_LABELS: Record<VaultCategory, string> = {
  infra: 'Infraestrutura / Cloud',
  finance: 'Financeiro / Bancos',
  erp_saas: 'ERP / SaaS',
  email: 'E-mail / Comunicação',
  dev: 'Desenvolvimento',
  social: 'Redes / Marketing',
  other: 'Outros',
};

export const TWO_FACTOR_TYPE_LABELS: Record<TwoFactorType, string> = {
  authenticator_app: 'App Autenticador (Google / Authy / 1Password)',
  sms: 'SMS / Telefone',
  email: 'Código por E-mail',
  hardware_key: 'Chave Física (YubiKey / Token)',
  recovery_codes: 'Códigos de Recuperação / Backup',
  other: 'Outro',
};

function useEscape(onClose: () => void) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function toSafeHref(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function displayHost(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`;
  } catch {
    return rawUrl;
  }
}

/* ==================== Modal de Aplicativo (+ Primeira Senha Opcional) ==================== */
interface VaultAppModalProps {
  appToEdit: VaultAppDto | null;
  onClose: () => void;
  onSaved: (app: VaultAppDto, isEdit: boolean, createdFirstCredential: boolean) => void;
  onNotify: (msg: string, type: 'success' | 'error') => void;
}

export function VaultAppModal({ appToEdit, onClose, onSaved, onNotify }: VaultAppModalProps) {
  useEscape(onClose);
  const isEdit = Boolean(appToEdit);

  // Dados do App
  const [name, setName] = useState(appToEdit?.name ?? '');
  const [url, setUrl] = useState(appToEdit?.url ?? '');
  const [category, setCategory] = useState<VaultCategory>(appToEdit?.category ?? 'erp_saas');
  const [description, setDescription] = useState(appToEdit?.description ?? '');
  const [isFavorite, setIsFavorite] = useState(appToEdit?.isFavorite ?? false);

  // Primeira conta / senha (ativa por padrão ao criar novo app)
  const [includeFirstCredential, setIncludeFirstCredential] = useState(!isEdit);
  const [credLabel, setCredLabel] = useState('');
  const [credLogin, setCredLogin] = useState('');
  const [credPassword, setCredPassword] = useState('');
  const [showCredPassword, setShowCredPassword] = useState(true);
  const [credNotes, setCredNotes] = useState('');
  const [hasTwoFactor, setHasTwoFactor] = useState(false);
  const [twoFactorType, setTwoFactorType] = useState<TwoFactorType>('authenticator_app');
  const [twoFactorLocation, setTwoFactorLocation] = useState('');
  const [twoFactorSecret, setTwoFactorSecret] = useState('');
  const [generating, setGenerating] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleGeneratePassword() {
    setGenerating(true);
    try {
      const res = await apiClient.generatePassword(22);
      setCredPassword(res.password);
      setShowCredPassword(true);
    } catch {
      onNotify('Falha ao gerar senha forte.', 'error');
    } finally {
      setGenerating(false);
    }
  }

  async function handleCopyPassword() {
    if (!credPassword) return;
    try {
      await navigator.clipboard.writeText(credPassword);
      onNotify('Senha copiada para a área de transferência.', 'success');
    } catch {
      onNotify('Não foi possível copiar automaticamente.', 'error');
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);

    if (!isEdit && includeFirstCredential) {
      if (!credLogin.trim()) {
        setErrorMessage('Informe o login da primeira conta ou desmarque "Cadastrar primeira senha agora".');
        return;
      }
      if (!credPassword) {
        setErrorMessage('Informe a senha da primeira conta ou clique em "Gerar senha forte".');
        return;
      }
      if (hasTwoFactor && twoFactorLocation.trim().length < 2) {
        setErrorMessage('Como o 2FA está marcado como Sim, informe onde esse código está guardado.');
        return;
      }
    }

    setSubmitting(true);
    const normalizedUrl = normalizeUrlInput(url);

    try {
      if (isEdit && appToEdit) {
        const updated = await apiClient.updateVaultApp(appToEdit.id, {
          name,
          url: normalizedUrl,
          category,
          description,
          isFavorite,
        });
        onSaved(updated, true, false);
        return;
      }

      const createdApp = await apiClient.createVaultApp({
        name,
        url: normalizedUrl,
        category,
        description,
        isFavorite,
      });

      if (includeFirstCredential) {
        try {
          await apiClient.createVaultCredential(createdApp.id, {
            label: credLabel,
            url: '',
            login: credLogin,
            password: credPassword,
            notes: credNotes,
            hasTwoFactor,
            twoFactorType: hasTwoFactor ? twoFactorType : null,
            twoFactorLocation: hasTwoFactor ? twoFactorLocation : '',
            twoFactorSecret: hasTwoFactor ? twoFactorSecret : '',
          });
          onSaved(createdApp, false, true);
        } catch (credErr) {
          // App já foi salvo; informa erro específico da credencial
          onSaved(createdApp, false, false);
          onNotify(
            credErr instanceof ApiClientError
              ? `App criado, mas a senha falhou: ${credErr.message}`
              : 'App criado, mas houve erro ao salvar a primeira senha.',
            'error',
          );
        }
      } else {
        onSaved(createdApp, false, false);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Não foi possível salvar o aplicativo.',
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
        style={{ maxWidth: !isEdit && includeFirstCredential ? '42rem' : '34rem' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vault-app-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="vault-app-title" style={{ fontSize: '1.15rem' }}>
              {isEdit ? `Editar aplicativo: ${appToEdit?.name}` : 'Novo aplicativo'}
            </h2>
            <p className="field-hint" style={{ marginTop: '0.2rem' }}>
              {isEdit
                ? 'Atualize os dados principais deste aplicativo.'
                : 'Cadastre o aplicativo e já salve o primeiro login, senha e 2FA no mesmo pop-up.'}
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

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="vault-app-name">
                  Nome do aplicativo
                </label>
                <input
                  id="vault-app-name"
                  className="input"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Central de Integrações, AWS, Conta Azul"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="vault-app-category">
                  Categoria
                </label>
                <select
                  id="vault-app-category"
                  className="select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as VaultCategory)}
                >
                  {(Object.keys(VAULT_CATEGORY_LABELS) as VaultCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {VAULT_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="vault-app-url">
                URL do site / painel
              </label>
              <input
                id="vault-app-url"
                className="input mono"
                type="url"
                inputMode="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://painel.exemplo.com"
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="vault-app-desc">
                Descrição <span className="field-hint">(opcional)</span>
              </label>
              <input
                id="vault-app-desc"
                className="input"
                type="text"
                maxLength={280}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex.: Painel administrativo do cliente ou ambiente principal"
              />
            </div>

            <label className="toggle-label">
              <input
                type="checkbox"
                checked={isFavorite}
                onChange={(e) => setIsFavorite(e.target.checked)}
              />
              <span>Fixar este aplicativo nos favoritos (topo da lista)</span>
            </label>

            {!isEdit && (
              <div className="modal-section-divider">
                <label className="toggle-label" style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                  <input
                    type="checkbox"
                    checked={includeFirstCredential}
                    onChange={(e) => setIncludeFirstCredential(e.target.checked)}
                  />
                  <span>Já cadastrar o primeiro usuário / senha agora</span>
                </label>

                {includeFirstCredential && (
                  <>
                    <div className="form-grid form-grid-2">
                      <div className="field">
                        <label className="field-label" htmlFor="first-cred-login">
                          Login (e-mail ou usuário)
                        </label>
                        <input
                          id="first-cred-login"
                          className="input mono"
                          type="text"
                          required
                          value={credLogin}
                          onChange={(e) => setCredLogin(e.target.value)}
                          placeholder="usuario@empresa.com"
                        />
                      </div>

                      <div className="field">
                        <label className="field-label" htmlFor="first-cred-label">
                          Identificação <span className="field-hint">(opcional)</span>
                        </label>
                        <input
                          id="first-cred-label"
                          className="input"
                          type="text"
                          value={credLabel}
                          onChange={(e) => setCredLabel(e.target.value)}
                          placeholder="Ex.: Admin Principal"
                        />
                      </div>
                    </div>

                    <div className="field">
                      <label className="field-label" htmlFor="first-cred-password">
                        <span>Senha</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ minHeight: '1.8rem', padding: '0 0.5rem' }}
                          onClick={handleGeneratePassword}
                          disabled={generating}
                        >
                          <KeyIcon size={14} />
                          {generating ? 'Gerando...' : 'Gerar senha forte'}
                        </button>
                      </label>
                      <div className="input-group">
                        <input
                          id="first-cred-password"
                          className="input mono"
                          type={showCredPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          value={credPassword}
                          onChange={(e) => setCredPassword(e.target.value)}
                          placeholder="Digite ou gere uma senha"
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-icon"
                          aria-label="Copiar senha"
                          onClick={handleCopyPassword}
                          disabled={!credPassword}
                        >
                          <CopyIcon size={16} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-icon"
                          aria-label={showCredPassword ? 'Ocultar senha' : 'Mostrar senha'}
                          onClick={() => setShowCredPassword((prev) => !prev)}
                        >
                          {showCredPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="field">
                      <label className="field-label" htmlFor="first-cred-notes">
                        Observações <span className="field-hint">(opcional)</span>
                      </label>
                      <textarea
                        id="first-cred-notes"
                        className="textarea"
                        rows={2}
                        value={credNotes}
                        onChange={(e) => setCredNotes(e.target.value)}
                        placeholder="Ex.: PIN, observações de acesso, conta vinculada..."
                      />
                    </div>

                    <div className="twofa-panel-form">
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.75rem',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <SmartphoneIcon size={18} style={{ color: 'var(--color-accent)' }} />
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                              Possui 2FA ou código de verificação?
                            </div>
                            <div className="field-hint">
                              Se marcar &quot;Sim&quot;, informe onde está o código.
                            </div>
                          </div>
                        </div>

                        <div className="segmented-toggle" role="group" aria-label="Possui 2FA">
                          <button
                            type="button"
                            className={!hasTwoFactor ? 'is-selected' : ''}
                            aria-pressed={!hasTwoFactor}
                            onClick={() => setHasTwoFactor(false)}
                          >
                            Não
                          </button>
                          <button
                            type="button"
                            className={hasTwoFactor ? 'is-selected' : ''}
                            aria-pressed={hasTwoFactor}
                            onClick={() => setHasTwoFactor(true)}
                          >
                            Sim
                          </button>
                        </div>
                      </div>

                      {hasTwoFactor && (
                        <div className="form-grid" style={{ marginTop: '0.25rem' }}>
                          <div className="field">
                            <label className="field-label" htmlFor="first-2fa-type">
                              Tipo de verificação
                            </label>
                            <select
                              id="first-2fa-type"
                              className="select"
                              value={twoFactorType}
                              onChange={(e) => setTwoFactorType(e.target.value as TwoFactorType)}
                            >
                              {(Object.keys(TWO_FACTOR_TYPE_LABELS) as TwoFactorType[]).map((t) => (
                                <option key={t} value={t}>
                                  {TWO_FACTOR_TYPE_LABELS[t]}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="field">
                            <label className="field-label" htmlFor="first-2fa-location">
                              Onde está esse código / 2FA? *
                            </label>
                            <input
                              id="first-2fa-location"
                              className="input"
                              type="text"
                              required={hasTwoFactor}
                              value={twoFactorLocation}
                              onChange={(e) => setTwoFactorLocation(e.target.value)}
                              placeholder="Ex.: Google Authenticator no celular do Giovani / SMS (11) 99999-0000"
                            />
                          </div>

                          <div className="field">
                            <label className="field-label" htmlFor="first-2fa-secret">
                              Chave TOTP ou códigos de backup{' '}
                              <span className="field-hint">(opcional, criptografado)</span>
                            </label>
                            <textarea
                              id="first-2fa-secret"
                              className="textarea mono"
                              rows={2}
                              value={twoFactorSecret}
                              onChange={(e) => setTwoFactorSecret(e.target.value)}
                              placeholder="Opcional: chave Base32 para gerar código de 6 dígitos ou códigos de backup"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? 'Salvando...'
                : isEdit
                  ? 'Salvar alterações'
                  : includeFirstCredential
                    ? 'Criar aplicativo e salvar senha'
                    : 'Criar aplicativo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ==================== Formulário Inline de Credencial (usado dentro do Pop-up de Senhas) ==================== */
interface CredentialFormProps {
  app: VaultAppDto;
  credentialToEdit: VaultCredentialSummaryDto | null;
  onCancel: () => void;
  onSaved: (isEdit: boolean) => void;
  onNotify: (msg: string, type: 'success' | 'error') => void;
}

export function CredentialForm({
  app,
  credentialToEdit,
  onCancel,
  onSaved,
  onNotify,
}: CredentialFormProps) {
  const isEdit = Boolean(credentialToEdit);

  const [label, setLabel] = useState(credentialToEdit?.label ?? '');
  const [url, setUrl] = useState(credentialToEdit?.url ?? '');
  const [login, setLogin] = useState(credentialToEdit?.login ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(!isEdit);
  const [notes, setNotes] = useState('');
  const [hasTwoFactor, setHasTwoFactor] = useState(credentialToEdit?.hasTwoFactor ?? false);
  const [twoFactorType, setTwoFactorType] = useState<TwoFactorType>(
    credentialToEdit?.twoFactorType ?? 'authenticator_app',
  );
  const [twoFactorLocation, setTwoFactorLocation] = useState(
    credentialToEdit?.twoFactorLocation ?? '',
  );
  const [twoFactorSecret, setTwoFactorSecret] = useState('');
  const [isExclusive, setIsExclusive] = useState(credentialToEdit?.isExclusive ?? false);
  const [loadingSecrets, setLoadingSecrets] = useState(isEdit);
  const [generating, setGenerating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!credentialToEdit) return;
    let cancelled = false;

    async function loadExistingSecrets() {
      setLoadingSecrets(true);
      try {
        const revealed = await apiClient.revealVaultCredential(credentialToEdit!.id);
        if (!cancelled) {
          setNotes(revealed.notes);
          setTwoFactorSecret(revealed.twoFactorSecret);
        }
      } catch {
        if (!cancelled) {
          setErrorMessage('Não foi possível carregar observações existentes. Você ainda pode editar os campos.');
        }
      } finally {
        if (!cancelled) {
          setLoadingSecrets(false);
        }
      }
    }

    void loadExistingSecrets();
    return () => {
      cancelled = true;
    };
  }, [credentialToEdit]);

  async function handleGeneratePassword() {
    setGenerating(true);
    try {
      const res = await apiClient.generatePassword(22);
      setPassword(res.password);
      setShowPassword(true);
    } catch {
      onNotify('Falha ao gerar senha forte.', 'error');
    } finally {
      setGenerating(false);
    }
  }

  async function handleCopyPassword() {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      onNotify('Senha copiada para a área de transferência.', 'success');
    } catch {
      onNotify('Não foi possível copiar automaticamente.', 'error');
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);

    if (hasTwoFactor && twoFactorLocation.trim().length < 2) {
      setErrorMessage('Como o 2FA / código de verificação está marcado como Sim, informe onde esse código está guardado.');
      return;
    }

    setSubmitting(true);
    const normalizedUrl = url.trim() ? normalizeUrlInput(url) : '';

    try {
      if (isEdit && credentialToEdit) {
        await apiClient.updateVaultCredential(credentialToEdit.id, {
          label,
          url: normalizedUrl,
          login,
          ...(password.trim() ? { password } : {}),
          notes,
          hasTwoFactor,
          twoFactorType: hasTwoFactor ? twoFactorType : null,
          twoFactorLocation: hasTwoFactor ? twoFactorLocation : '',
          twoFactorSecret: hasTwoFactor ? twoFactorSecret : '',
          isExclusive,
        });
        onSaved(true);
      } else {
        await apiClient.createVaultCredential(app.id, {
          label,
          url: normalizedUrl,
          login,
          password,
          notes,
          hasTwoFactor,
          twoFactorType: hasTwoFactor ? twoFactorType : null,
          twoFactorLocation: hasTwoFactor ? twoFactorLocation : '',
          twoFactorSecret: hasTwoFactor ? twoFactorSecret : '',
          isExclusive,
        });
        onSaved(false);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Não foi possível salvar a credencial.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="modal-body">
        {errorMessage && (
          <div className="alert alert-danger" role="alert">
            <AlertIcon size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="form-grid form-grid-2">
          <div className="field">
            <label className="field-label" htmlFor="cred-label">
              Identificação / Rótulo <span className="field-hint">(opcional)</span>
            </label>
            <input
              id="cred-label"
              className="input"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ex.: Admin Principal, Financeiro"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cred-url">
              URL específica <span className="field-hint">(opcional)</span>
            </label>
            <input
              id="cred-url"
              className="input mono"
              type="url"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={app.url}
            />
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="cred-login">
            Login (e-mail, usuário ou conta)
          </label>
          <input
            id="cred-login"
            className="input mono"
            type="text"
            required
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            placeholder="usuario@empresa.com"
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="cred-password">
            <span>{isEdit ? 'Nova senha (deixe vazio para manter atual)' : 'Senha'}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ minHeight: '1.8rem', padding: '0 0.5rem' }}
              onClick={handleGeneratePassword}
              disabled={generating}
            >
              <KeyIcon size={14} />
              {generating ? 'Gerando...' : 'Gerar senha forte'}
            </button>
          </label>
          <div className="input-group">
            <input
              id="cred-password"
              className="input mono"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required={!isEdit}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isEdit ? '•••••••••••• (mantém senha atual)' : 'Digite ou gere uma senha'}
            />
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              aria-label="Copiar senha"
              onClick={handleCopyPassword}
              disabled={!password}
            >
              <CopyIcon size={16} />
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
            </button>
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="cred-notes">
            Observações <span className="field-hint">(opcional)</span>
          </label>
          <textarea
            id="cred-notes"
            className="textarea"
            rows={3}
            disabled={loadingSecrets}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex.: PIN de aprovação, conta vinculada, instruções extras..."
          />
        </div>

        <div className="twofa-panel-form">
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <SmartphoneIcon size={18} style={{ color: 'var(--color-accent)' }} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                  Possui 2FA ou código de verificação?
                </div>
                <div className="field-hint">
                  Marque &quot;Sim&quot; para registrar onde o código está guardado.
                </div>
              </div>
            </div>

            <div className="segmented-toggle" role="group" aria-label="Possui 2FA ou código de verificação">
              <button
                type="button"
                className={!hasTwoFactor ? 'is-selected' : ''}
                aria-pressed={!hasTwoFactor}
                onClick={() => setHasTwoFactor(false)}
              >
                Não
              </button>
              <button
                type="button"
                className={hasTwoFactor ? 'is-selected' : ''}
                aria-pressed={hasTwoFactor}
                onClick={() => setHasTwoFactor(true)}
              >
                Sim
              </button>
            </div>
          </div>

          {hasTwoFactor && (
            <div className="form-grid" style={{ marginTop: '0.25rem' }}>
              <div className="field">
                <label className="field-label" htmlFor="cred-2fa-type">
                  Tipo de verificação
                </label>
                <select
                  id="cred-2fa-type"
                  className="select"
                  value={twoFactorType}
                  onChange={(e) => setTwoFactorType(e.target.value as TwoFactorType)}
                >
                  {(Object.keys(TWO_FACTOR_TYPE_LABELS) as TwoFactorType[]).map((t) => (
                    <option key={t} value={t}>
                      {TWO_FACTOR_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cred-2fa-location">
                  Onde está esse código / 2FA? *
                </label>
                <input
                  id="cred-2fa-location"
                  className="input"
                  type="text"
                  required={hasTwoFactor}
                  value={twoFactorLocation}
                  onChange={(e) => setTwoFactorLocation(e.target.value)}
                  placeholder="Ex.: Google Authenticator no celular do Giovani / SMS (11) 99999-0000"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cred-2fa-secret">
                  Chave TOTP ou códigos de backup{' '}
                  <span className="field-hint">(opcional, criptografado)</span>
                </label>
                <textarea
                  id="cred-2fa-secret"
                  className="textarea mono"
                  rows={2}
                  disabled={loadingSecrets}
                  value={twoFactorSecret}
                  onChange={(e) => setTwoFactorSecret(e.target.value)}
                  placeholder="Cole uma chave Base32 para gerar o código de 6 dígitos aqui, ou códigos de backup"
                />
              </div>
            </div>
          )}
        </div>

        <div className="twofa-panel-form">
          <label className="toggle-label" style={{ color: 'var(--ink-primary)', fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={isExclusive}
              onChange={(e) => setIsExclusive(e.target.checked)}
            />
            <span>Senha exclusiva (pessoal)</span>
          </label>
          <p className="field-hint">
            Quando marcada, esta credencial (login e senha) fica visível somente para você e para o administrador geral do sistema. O aplicativo continua compartilhado.
          </p>
        </div>
      </div>

      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Voltar para as senhas
        </button>
        <button type="submit" className="btn btn-primary" disabled={submitting || loadingSecrets}>
          {submitting ? 'Salvando...' : isEdit ? 'Salvar alterações' : 'Salvar senha'}
        </button>
      </div>
    </form>
  );
}

/* ==================== Pop-up de Senhas do Aplicativo ==================== */
interface AppCredentialsModalProps {
  app: VaultAppDto;
  onClose: () => void;
  onChanged: () => void;
  onEditApp: (app: VaultAppDto) => void;
  onNotify: (msg: string, type: 'success' | 'error') => void;
}

export function AppCredentialsModal({
  app,
  onClose,
  onChanged,
  onEditApp,
  onNotify,
}: AppCredentialsModalProps) {
  useEscape(onClose);

  const [mode, setMode] = useState<'list' | 'create' | 'edit'>('list');
  const [editingCred, setEditingCred] = useState<VaultCredentialSummaryDto | null>(null);

  const [credentials, setCredentials] = useState<VaultCredentialSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [revealedMap, setRevealedMap] = useState<Record<string, RevealedCredentialDto>>({});
  const [revealedNotesMap, setRevealedNotesMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadCredentials = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.listVaultCredentials(app.id);
      setCredentials(list);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Não foi possível carregar as senhas deste app.',
      );
    } finally {
      setLoading(false);
    }
  }, [app.id]);

  useEffect(() => {
    void loadCredentials();
  }, [loadCredentials]);

  async function handleCopyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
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
    const existing = revealedMap[credentialId];
    if (existing) {
      await handleCopyText(existing.password, 'Senha');
      return;
    }
    setBusyId(credentialId);
    try {
      const revealed = await apiClient.revealVaultCredential(credentialId);
      await handleCopyText(revealed.password, 'Senha');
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
    return credentials.filter((c) => {
      if (!q) return true;
      return (
        c.label.toLowerCase().includes(q) ||
        c.login.toLowerCase().includes(q) ||
        c.url.toLowerCase().includes(q) ||
        c.twoFactorLocation.toLowerCase().includes(q)
      );
    });
  }, [credentials, search]);

  const safeAppHref = toSafeHref(app.url);

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-dialog modal-dialog-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-creds-modal-title"
      >
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
              <h2 id="app-creds-modal-title" style={{ fontSize: '1.2rem' }}>
                {mode === 'create'
                  ? `Nova senha em ${app.name}`
                  : mode === 'edit'
                    ? `Editar senha em ${app.name}`
                    : app.name}
              </h2>
              <span className="badge badge-neutral">{VAULT_CATEGORY_LABELS[app.category]}</span>
              {app.isFavorite && (
                <span className="badge badge-warning">
                  <StarIcon size={12} filled />
                  Favorito
                </span>
              )}
            </div>

            {safeAppHref && (
              <div style={{ marginTop: '0.3rem' }}>
                <a
                  href={safeAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="app-url-link"
                >
                  <span>{app.url}</span>
                  <ExternalLinkIcon size={13} />
                </a>
              </div>
            )}
          </div>

          <button type="button" className="btn btn-ghost btn-icon" aria-label="Fechar" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>

        {mode === 'create' || mode === 'edit' ? (
          <CredentialForm
            app={app}
            credentialToEdit={mode === 'edit' ? editingCred : null}
            onCancel={() => {
              setMode('list');
              setEditingCred(null);
            }}
            onNotify={onNotify}
            onSaved={(isEdit) => {
              setMode('list');
              setEditingCred(null);
              setRevealedMap({});
              void loadCredentials();
              onChanged();
              onNotify(
                isEdit ? 'Credencial atualizada com sucesso.' : 'Nova senha salva no Cofre.',
                'success',
              );
            }}
          />
        ) : (
          <>
            <div className="modal-body">
              <div className="toolbar">
                <div className="search-wrap" style={{ maxWidth: 'none' }}>
                  <SearchIcon size={16} className="search-icon" />
                  <input
                    type="search"
                    className="input search-input"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar por rótulo, login ou local do 2FA..."
                    aria-label="Buscar senhas"
                  />
                </div>
                <div className="page-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onEditApp(app)}
                  >
                    <EditIcon size={14} />
                    Editar app
                  </button>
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
                </div>
              </div>

              {loading ? (
                <div className="credential-list">
                  {[1, 2].map((n) => (
                    <div key={n} className="credential-card">
                      <div className="skeleton" style={{ height: '1.4rem', width: '40%' }} />
                      <div className="skeleton" style={{ height: '3.8rem', width: '100%' }} />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <div className="state-box state-box-error" role="alert">
                  <span className="state-icon">
                    <AlertIcon size={22} />
                  </span>
                  <h3 className="state-title">Erro ao carregar senhas</h3>
                  <p className="state-desc">{error}</p>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void loadCredentials()}
                  >
                    <RefreshIcon size={15} />
                    Tentar novamente
                  </button>
                </div>
              ) : filteredCredentials.length === 0 ? (
                <div className="state-box">
                  <span className="state-icon">
                    <KeyIcon size={22} />
                  </span>
                  <h3 className="state-title">
                    {credentials.length === 0
                      ? 'Nenhuma senha cadastrada neste app'
                      : 'Nenhuma senha encontrada na busca'}
                  </h3>
                  <p className="state-desc">
                    {credentials.length === 0
                      ? 'Clique em "Nova senha" para adicionar login, senha, observações e onde está o código 2FA.'
                      : 'Limpe o campo de busca para ver todas as senhas.'}
                  </p>
                  {credentials.length === 0 && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        setEditingCred(null);
                        setMode('create');
                      }}
                    >
                      <PlusIcon size={15} />
                      Adicionar primeira senha
                    </button>
                  )}
                </div>
              ) : (
                <div className="credential-list">
                  {filteredCredentials.map((cred) => {
                    const revealed = revealedMap[cred.id];
                    const isBusy = busyId === cred.id;
                    const effectiveUrl = cred.url || app.url;
                    const safeCredHref = toSafeHref(effectiveUrl);

                    return (
                      <article key={cred.id} className="credential-card">
                        <div className="credential-header">
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                gap: '0.5rem',
                              }}
                            >
                              <h3 style={{ fontSize: 'var(--text-base)', overflowWrap: 'anywhere' }}>
                                {cred.label || cred.login}
                              </h3>
                              {cred.hasTwoFactor ? (
                                <span className="badge badge-accent">
                                  <ShieldIcon size={12} />
                                  2FA ativo
                                </span>
                              ) : (
                                <span className="badge badge-neutral">Sem 2FA</span>
                              )}
                              {cred.isExclusive && (
                                <span
                                  className="badge badge-warning"
                                  title={`Visível somente para ${cred.createdByEmail || 'o criador'} e administrador geral`}
                                >
                                  <ShieldIcon size={12} />
                                  Exclusiva{cred.createdByName || cred.createdByEmail ? ` • ${cred.createdByName || cred.createdByEmail}` : ''}
                                </span>
                              )}
                              {cred.hasNotes && (
                                <span className="badge badge-neutral">
                                  <NoteIcon size={12} />
                                  Com obs.
                                </span>
                              )}
                            </div>

                            {cred.url && safeCredHref && (
                              <div style={{ marginTop: '0.25rem' }}>
                                <a
                                  href={safeCredHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="app-url-link"
                                >
                                  <span>{displayHost(effectiveUrl)}</span>
                                  <ExternalLinkIcon size={13} />
                                </a>
                              </div>
                            )}
                          </div>

                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setEditingCred(cred);
                                setMode('edit');
                              }}
                            >
                              <EditIcon size={14} />
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              aria-label={`Excluir ${cred.label || cred.login}`}
                              onClick={() => void handleDeleteCredential(cred)}
                            >
                              <TrashIcon size={14} />
                            </button>
                          </div>
                        </div>

                        <div className="credential-fields-grid">
                          <div className="secret-box">
                            <div className="secret-box-text">
                              <span className="secret-box-label">Login</span>
                              <span className="secret-box-value">{cred.login}</span>
                            </div>
                            <div className="secret-box-actions">
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => void handleCopyText(cred.login, 'Login')}
                              >
                                <CopyIcon size={14} />
                                Copiar
                              </button>
                            </div>
                          </div>

                          <div className="secret-box">
                            <div className="secret-box-text">
                              <span className="secret-box-label">Senha</span>
                              <span className="secret-box-value">
                                {revealed ? revealed.password : '••••••••••••••••'}
                              </span>
                            </div>
                            <div className="secret-box-actions">
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={isBusy}
                                onClick={() => void handleRevealOrHide(cred.id)}
                                aria-label={revealed ? 'Ocultar senha' : 'Revelar senha'}
                              >
                                {revealed ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
                                {revealed ? 'Ocultar' : 'Ver'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={isBusy}
                                onClick={() => void handleCopyPasswordDirect(cred.id)}
                              >
                                <CopyIcon size={14} />
                                Copiar
                              </button>
                            </div>
                          </div>
                        </div>

                        {cred.hasTwoFactor && (
                          <div className="twofa-panel">
                            <div
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.5rem',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                <SmartphoneIcon size={16} style={{ color: 'var(--color-accent)' }} />
                                <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--color-accent)' }}>
                                  Onde está o código / 2FA:
                                </strong>
                              </div>
                              {cred.twoFactorType && (
                                <span className="badge badge-neutral">
                                  {TWO_FACTOR_TYPE_LABELS[cred.twoFactorType]}
                                </span>
                              )}
                            </div>

                            <p
                              style={{
                                fontSize: 'var(--text-sm)',
                                color: 'var(--ink-primary)',
                                fontWeight: 500,
                                overflowWrap: 'anywhere',
                              }}
                            >
                              {cred.twoFactorLocation}
                            </p>

                            {cred.hasTwoFactorSecret && (
                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  gap: '0.5rem',
                                  marginTop: '0.2rem',
                                }}
                              >
                                {revealed ? (
                                  revealed.totpCode ? (
                                    <>
                                      <span className="totp-pill tabular-nums">
                                        {revealed.totpCode.slice(0, 3)} {revealed.totpCode.slice(3)}
                                      </span>
                                      <span className="field-hint tabular-nums">
                                        Expira em ~{revealed.totpRemainingSeconds}s
                                      </span>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() =>
                                          void handleCopyText(revealed.totpCode!, 'Código 2FA')
                                        }
                                      >
                                        <CopyIcon size={14} />
                                        Copiar código
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        aria-label="Atualizar código TOTP"
                                        onClick={() => void handleRefreshTotp(cred.id)}
                                      >
                                        <RefreshIcon size={14} />
                                      </button>
                                    </>
                                  ) : (
                                    <div className="notes-box mono" style={{ width: '100%' }}>
                                      {revealed.twoFactorSecret}
                                    </div>
                                  )
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    disabled={isBusy}
                                    onClick={() => void handleRevealOrHide(cred.id)}
                                  >
                                    <EyeIcon size={14} />
                                    Revelar código / backup 2FA
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {cred.hasNotes && (
                          <div>
                            {revealedNotesMap[cred.id] !== undefined ? (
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
                                    Observações
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    style={{ minHeight: 'auto', padding: '0.15rem 0.45rem' }}
                                    onClick={() => void handleToggleNotes(cred.id)}
                                  >
                                    Ocultar
                                  </button>
                                </div>
                                {revealedNotesMap[cred.id]}
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ paddingLeft: 0 }}
                                disabled={isBusy}
                                onClick={() => void handleToggleNotes(cred.id)}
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
            </div>

            <div className="modal-footer">
              {safeAppHref && (
                <a
                  href={safeAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary"
                  style={{ marginRight: 'auto' }}
                >
                  <ExternalLinkIcon size={15} />
                  Abrir site
                </a>
              )}
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Fechar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
