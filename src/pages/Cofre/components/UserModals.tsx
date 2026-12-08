import { useEffect, useState, type FormEvent } from 'react';
import { ApiClientError, apiClient } from '../services/api-client';
import type {
  DatabaseEngine,
  PrivilegePreset,
  RemoteDatabaseDto,
  RemoteDbUserDto,
  ServerUserSummaryDto,
} from '../types/api.types';
import {
  AlertIcon,
  CloseIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  KeyIcon,
} from './Icons';

function useEscapeToClose(onClose: () => void) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

function defaultPrivsForPreset(
  engine: DatabaseEngine,
  preset: PrivilegePreset,
  allowed: string[],
): string[] {
  if (preset === 'admin') return [...allowed];
  if (engine === 'mysql') {
    if (preset === 'readonly') return ['SELECT', 'SHOW VIEW'];
    if (preset === 'readwrite') {
      return ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'EXECUTE', 'SHOW VIEW', 'CREATE TEMPORARY TABLES'];
    }
    return [];
  }
  if (preset === 'readonly') return ['CONNECT', 'USAGE', 'SELECT'];
  if (preset === 'readwrite') return ['CONNECT', 'USAGE', 'SELECT', 'INSERT', 'UPDATE', 'DELETE'];
  return [];
}

/* ==================== Criar Usuário de Banco ==================== */
interface CreateDbUserModalProps {
  schemaId: string;
  databaseName: string;
  engine: DatabaseEngine;
  allowedPrivileges: string[];
  allowAdminPreset?: boolean;
  onClose: () => void;
  onSuccess: (username: string) => void;
  onNotify: (msg: string, type: 'success' | 'error') => void;
}

export function CreateDbUserModal({
  schemaId,
  databaseName,
  engine,
  allowedPrivileges,
  allowAdminPreset = true,
  onClose,
  onSuccess,
  onNotify,
}: CreateDbUserModalProps) {
  useEscapeToClose(onClose);

  const [username, setUsername] = useState('');
  const [host, setHost] = useState(engine === 'mysql' ? '%' : 'any');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(true);
  const [preset, setPreset] = useState<PrivilegePreset>('readwrite');
  const [privileges, setPrivileges] = useState<string[]>(() =>
    defaultPrivsForPreset(engine, 'readwrite', allowedPrivileges),
  );
  const [connectionLimit, setConnectionLimit] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleGeneratePassword() {
    setGenerating(true);
    try {
      const res = await apiClient.generatePassword(22);
      setPassword(res.password);
      setShowPassword(true);
    } catch {
      onNotify('Não foi possível gerar uma senha segura.', 'error');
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

  function handlePresetChange(next: PrivilegePreset) {
    setPreset(next);
    if (next !== 'custom') {
      setPrivileges(defaultPrivsForPreset(engine, next, allowedPrivileges));
    }
  }

  function togglePrivilege(priv: string) {
    setPreset('custom');
    setPrivileges((prev) =>
      prev.includes(priv) ? prev.filter((item) => item !== priv) : [...prev, priv],
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      const parsedLimit = connectionLimit.trim() === '' ? null : Number(connectionLimit);
      await apiClient.createDatabaseUser(schemaId, databaseName, {
        username,
        host: engine === 'mysql' ? host : 'any',
        password,
        preset,
        privileges,
        connectionLimit: parsedLimit,
        validUntil: engine === 'postgres' && validUntil.trim() ? validUntil.trim() : null,
      });
      onSuccess(username);
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Erro ao criar usuário.');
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
      <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="create-user-title">
        <div className="modal-header">
          <div>
            <h2 id="create-user-title" style={{ fontSize: '1.15rem' }}>
              Novo usuário em <span className="mono">{databaseName}</span>
            </h2>
            <p className="field-hint" style={{ marginTop: '0.2rem' }}>
              Cria a conta no servidor {engine === 'mysql' ? 'MySQL' : 'PostgreSQL'} e aplica permissões neste banco.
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

            <div className={`form-grid ${engine === 'mysql' ? 'form-grid-2' : ''}`}>
              <div className="field">
                <label className="field-label" htmlFor="new-db-username">
                  Nome do usuário
                </label>
                <input
                  id="new-db-username"
                  className="input mono"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="app_financeiro"
                />
              </div>

              {engine === 'mysql' && (
                <div className="field">
                  <label className="field-label" htmlFor="new-db-host">
                    Host permitido
                  </label>
                  <input
                    id="new-db-host"
                    className="input mono"
                    type="text"
                    required
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="% ou localhost ou 10.0.0.%"
                  />
                </div>
              )}
            </div>

            <div className="field">
              <label className="field-label" htmlFor="new-db-password">
                <span>Senha do usuário</span>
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
                  id="new-db-password"
                  className="input mono"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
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
              <label className="field-label" htmlFor="new-db-preset">
                Perfil de permissão em <span className="mono">{databaseName}</span>
              </label>
              <select
                id="new-db-preset"
                className="select"
                value={preset}
                onChange={(e) => handlePresetChange(e.target.value as PrivilegePreset)}
              >
                <option value="readonly">Somente Leitura (SELECT)</option>
                <option value="readwrite">Leitura e Escrita (SELECT, INSERT, UPDATE, DELETE)</option>
                {allowAdminPreset && (
                  <>
                    <option value="admin">Administrador do Banco (todos os privilégios)</option>
                    <option value="custom">Personalizado (escolher privilégios abaixo)</option>
                  </>
                )}
              </select>
              {!allowAdminPreset && (
                <span className="field-hint">
                  Seu perfil permite conceder no máximo Leitura e Escrita.
                </span>
              )}
            </div>

            {allowAdminPreset && (
              <div className="field">
                <span className="field-label">
                  Privilégios granulares ({privileges.length} selecionados)
                </span>
                <div className="priv-checkbox-grid">
                  {allowedPrivileges.map((priv) => (
                    <label key={priv} className="priv-checkbox-item">
                      <input
                        type="checkbox"
                        checked={privileges.includes(priv)}
                        onChange={() => togglePrivilege(priv)}
                      />
                      <span>{priv}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className={`form-grid ${engine === 'postgres' ? 'form-grid-2' : ''}`}>
              <div className="field">
                <label className="field-label" htmlFor="new-db-connlimit">
                  Limite de conexões simultâneas <span className="field-hint">(opcional)</span>
                </label>
                <input
                  id="new-db-connlimit"
                  className="input tabular-nums"
                  type="number"
                  min={0}
                  max={10000}
                  value={connectionLimit}
                  onChange={(e) => setConnectionLimit(e.target.value)}
                  placeholder="Sem limite"
                />
              </div>

              {engine === 'postgres' && (
                <div className="field">
                  <label className="field-label" htmlFor="new-db-validuntil">
                    Expira em <span className="field-hint">(opcional)</span>
                  </label>
                  <input
                    id="new-db-validuntil"
                    className="input"
                    type="date"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Criando usuário...' : 'Criar usuário'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ==================== Editar Usuário de Banco ==================== */
interface EditDbUserModalProps {
  schemaId: string;
  databaseName: string;
  engine: DatabaseEngine;
  user: RemoteDbUserDto;
  onClose: () => void;
  onSuccess: () => void;
  onNotify: (msg: string, type: 'success' | 'error') => void;
}

export function EditDbUserModal({
  schemaId,
  databaseName,
  engine,
  user,
  onClose,
  onSuccess,
  onNotify,
}: EditDbUserModalProps) {
  useEscapeToClose(onClose);

  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(true);
  const [connectionLimit, setConnectionLimit] = useState(
    user.connectionLimit !== null ? String(user.connectionLimit) : '',
  );
  const [validUntil, setValidUntil] = useState(
    user.validUntil ? user.validUntil.slice(0, 10) : '',
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleGeneratePassword() {
    try {
      const res = await apiClient.generatePassword(22);
      setNewPassword(res.password);
      setShowPassword(true);
    } catch {
      onNotify('Falha ao gerar senha.', 'error');
    }
  }

  async function handleCopy() {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      onNotify('Nova senha copiada.', 'success');
    } catch {
      onNotify('Não foi possível copiar.', 'error');
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      const parsedLimit = connectionLimit.trim() === '' ? null : Number(connectionLimit);
      await apiClient.updateDatabaseUser(schemaId, databaseName, user.username, {
        host: user.host,
        ...(newPassword.trim() ? { newPassword } : {}),
        connectionLimit: parsedLimit,
        ...(engine === 'postgres' ? { validUntil: validUntil.trim() || null } : {}),
      });
      onSuccess();
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Erro ao alterar usuário.');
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
      <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-user-title">
        <div className="modal-header">
          <div>
            <h2 id="edit-user-title" style={{ fontSize: '1.15rem' }}>
              Editar usuário{' '}
              <span className="mono">
                {user.username}
                {engine === 'mysql' ? `@${user.host}` : ''}
              </span>
            </h2>
            <p className="field-hint" style={{ marginTop: '0.2rem' }}>
              Altere a senha ou limites de conexão desta conta diretamente no servidor.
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

            <div className="field">
              <label className="field-label" htmlFor="edit-db-password">
                <span>Nova senha (opcional)</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ minHeight: '1.8rem', padding: '0 0.5rem' }}
                  onClick={handleGeneratePassword}
                >
                  <KeyIcon size={14} />
                  Gerar senha
                </button>
              </label>
              <div className="input-group">
                <input
                  id="edit-db-password"
                  className="input mono"
                  type={showPassword ? 'text' : 'password'}
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Deixe vazio para não alterar a senha"
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-icon"
                  aria-label="Copiar nova senha"
                  onClick={handleCopy}
                  disabled={!newPassword}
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

            <div className={`form-grid ${engine === 'postgres' ? 'form-grid-2' : ''}`}>
              <div className="field">
                <label className="field-label" htmlFor="edit-db-connlimit">
                  Limite de conexões simultâneas
                </label>
                <input
                  id="edit-db-connlimit"
                  className="input tabular-nums"
                  type="number"
                  min={0}
                  max={10000}
                  value={connectionLimit}
                  onChange={(e) => setConnectionLimit(e.target.value)}
                  placeholder="Sem limite"
                />
              </div>

              {engine === 'postgres' && (
                <div className="field">
                  <label className="field-label" htmlFor="edit-db-validuntil">
                    Data de expiração
                  </label>
                  <input
                    id="edit-db-validuntil"
                    className="input"
                    type="date"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ==================== Gerenciar Permissões no Banco ==================== */
interface PrivilegesModalProps {
  schemaId: string;
  databaseName: string;
  engine: DatabaseEngine;
  user: RemoteDbUserDto;
  allowedPrivileges: string[];
  onClose: () => void;
  onSuccess: () => void;
}

export function PrivilegesModal({
  schemaId,
  databaseName,
  engine,
  user,
  allowedPrivileges,
  onClose,
  onSuccess,
}: PrivilegesModalProps) {
  useEscapeToClose(onClose);

  const [preset, setPreset] = useState<PrivilegePreset>(
    user.preset === 'none' ? 'custom' : user.preset,
  );
  const [privileges, setPrivileges] = useState<string[]>([...user.privileges]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function handlePresetChange(next: PrivilegePreset) {
    setPreset(next);
    if (next !== 'custom') {
      setPrivileges(defaultPrivsForPreset(engine, next, allowedPrivileges));
    }
  }

  function togglePrivilege(priv: string) {
    setPreset('custom');
    setPrivileges((prev) =>
      prev.includes(priv) ? prev.filter((item) => item !== priv) : [...prev, priv],
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      await apiClient.updateDatabaseUserPrivileges(schemaId, databaseName, user.username, {
        host: user.host,
        preset,
        privileges,
      });
      onSuccess();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Não foi possível atualizar as permissões.',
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
      <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="priv-modal-title">
        <div className="modal-header">
          <div>
            <h2 id="priv-modal-title" style={{ fontSize: '1.15rem' }}>
              Permissões de <span className="mono">{user.username}</span> em{' '}
              <span className="mono">{databaseName}</span>
            </h2>
            <p className="field-hint" style={{ marginTop: '0.2rem' }}>
              Desmarcar todos os privilégios revoga completamente o acesso deste usuário ao banco.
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

            <div className="filter-pills" role="group" aria-label="Perfis rápidos de permissão">
              <button
                type="button"
                className={`pill-btn ${preset === 'readonly' ? 'is-active' : ''}`}
                onClick={() => handlePresetChange('readonly')}
              >
                Somente Leitura
              </button>
              <button
                type="button"
                className={`pill-btn ${preset === 'readwrite' ? 'is-active' : ''}`}
                onClick={() => handlePresetChange('readwrite')}
              >
                Leitura e Escrita
              </button>
              <button
                type="button"
                className={`pill-btn ${preset === 'admin' ? 'is-active' : ''}`}
                onClick={() => handlePresetChange('admin')}
              >
                Admin do Banco
              </button>
              <button
                type="button"
                className="pill-btn"
                onClick={() => {
                  setPreset('custom');
                  setPrivileges([]);
                }}
              >
                Revogar tudo
              </button>
            </div>

            <div className="field">
              <span className="field-label">
                Privilégios concedidos ({privileges.length} de {allowedPrivileges.length})
              </span>
              <div className="priv-checkbox-grid">
                {allowedPrivileges.map((priv) => (
                  <label key={priv} className="priv-checkbox-item">
                    <input
                      type="checkbox"
                      checked={privileges.includes(priv)}
                      onChange={() => togglePrivilege(priv)}
                    />
                    <span>{priv}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Aplicando...' : 'Aplicar permissões'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ==================== Confirmar Exclusão de Usuário ==================== */
interface DeleteDbUserModalProps {
  schemaId: string;
  databaseName: string;
  engine: DatabaseEngine;
  user: RemoteDbUserDto;
  onClose: () => void;
  onSuccess: () => void;
}

export function DeleteDbUserModal({
  schemaId,
  databaseName,
  engine,
  user,
  onClose,
  onSuccess,
}: DeleteDbUserModalProps) {
  useEscapeToClose(onClose);

  const [confirmation, setConfirmation] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canConfirm = confirmation.trim() === user.username;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canConfirm) return;
    setErrorMessage(null);
    setSubmitting(true);

    try {
      await apiClient.deleteDatabaseUser(schemaId, databaseName, user.username, {
        host: user.host,
      });
      onSuccess();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Erro ao excluir o usuário no servidor.',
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
      <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-user-title">
        <div className="modal-header">
          <div>
            <h2 id="delete-user-title" style={{ fontSize: '1.15rem', color: 'var(--color-danger)' }}>
              Excluir usuário permanentemente
            </h2>
            <p className="field-hint" style={{ marginTop: '0.2rem' }}>
              Esta ação executa {engine === 'mysql' ? 'DROP USER' : 'DROP ROLE'} no servidor e não pode ser desfeita.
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

            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
              Para confirmar a exclusão de{' '}
              <strong className="mono" style={{ color: 'var(--ink-primary)' }}>
                {user.username}
                {engine === 'mysql' ? `@${user.host}` : ''}
              </strong>
              , digite exatamente o nome do usuário abaixo. Se preferir apenas bloquear o acesso
              temporariamente, use a opção <strong>Inativar</strong>.
            </p>

            <div className="field">
              <label className="field-label" htmlFor="confirm-delete-user">
                Digite <span className="mono">{user.username}</span> para confirmar
              </label>
              <input
                id="confirm-delete-user"
                className="input mono"
                type="text"
                autoComplete="off"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                placeholder={user.username}
              />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-danger" disabled={!canConfirm || submitting}>
              {submitting ? 'Excluindo...' : 'Excluir usuário'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ==================== Vincular Usuário Existente ao Banco Atual ==================== */
interface GrantExistingUserModalProps {
  schemaId: string;
  databaseName: string;
  engine: DatabaseEngine;
  availableUsers: RemoteDbUserDto[];
  allowedPrivileges: string[];
  allowAdminPreset?: boolean;
  onClose: () => void;
  onSuccess: (username: string) => void;
}

export function GrantExistingUserModal({
  schemaId,
  databaseName,
  engine,
  availableUsers,
  allowedPrivileges,
  allowAdminPreset = true,
  onClose,
  onSuccess,
}: GrantExistingUserModalProps) {
  useEscapeToClose(onClose);

  const selectableUsers = availableUsers.filter((u) => !u.isProtected);
  const [selectedKey, setSelectedKey] = useState(() => {
    const withoutAccess = selectableUsers.find((u) => !u.hasDatabaseAccess);
    const first = withoutAccess ?? selectableUsers[0];
    return first ? `${first.username}@${first.host}` : '';
  });
  const [preset, setPreset] = useState<PrivilegePreset>('readwrite');
  const [privileges, setPrivileges] = useState<string[]>(() =>
    defaultPrivsForPreset(engine, 'readwrite', allowedPrivileges),
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const selectedUser = selectableUsers.find((u) => `${u.username}@${u.host}` === selectedKey) ?? null;

  function handlePresetChange(next: PrivilegePreset) {
    setPreset(next);
    if (next !== 'custom') {
      setPrivileges(defaultPrivsForPreset(engine, next, allowedPrivileges));
    }
  }

  function togglePrivilege(priv: string) {
    setPreset('custom');
    setPrivileges((prev) =>
      prev.includes(priv) ? prev.filter((item) => item !== priv) : [...prev, priv],
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedUser) return;
    setErrorMessage(null);
    setSubmitting(true);

    try {
      await apiClient.updateDatabaseUserPrivileges(schemaId, databaseName, selectedUser.username, {
        host: selectedUser.host,
        preset,
        privileges,
      });
      onSuccess(selectedUser.username);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Não foi possível conceder acesso ao usuário.',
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
      <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="grant-existing-title">
        <div className="modal-header">
          <div>
            <h2 id="grant-existing-title" style={{ fontSize: '1.15rem' }}>
              Vincular usuário existente a <span className="mono">{databaseName}</span>
            </h2>
            <p className="field-hint" style={{ marginTop: '0.2rem' }}>
              Escolha um usuário já existente no servidor e defina quais privilégios ele terá neste banco.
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

            {selectableUsers.length === 0 ? (
              <p className="field-hint">
                Não há usuários não protegidos cadastrados neste servidor ainda. Crie um novo usuário primeiro.
              </p>
            ) : (
              <>
                <div className="field">
                  <label className="field-label" htmlFor="grant-existing-user">
                    Usuário existente no servidor
                  </label>
                  <select
                    id="grant-existing-user"
                    className="select mono"
                    value={selectedKey}
                    onChange={(e) => setSelectedKey(e.target.value)}
                  >
                    {selectableUsers.map((u) => {
                      const key = `${u.username}@${u.host}`;
                      const label = engine === 'mysql' ? `${u.username}@${u.host}` : u.username;
                      const suffix = u.hasDatabaseAccess ? ' (já possui acesso)' : '';
                      return (
                        <option key={key} value={key}>
                          {label}
                          {suffix}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="grant-existing-preset">
                    Perfil de permissão
                  </label>
                  <select
                    id="grant-existing-preset"
                    className="select"
                    value={preset}
                    onChange={(e) => handlePresetChange(e.target.value as PrivilegePreset)}
                  >
                    <option value="readonly">Somente Leitura (SELECT)</option>
                    <option value="readwrite">Leitura e Escrita (SELECT, INSERT, UPDATE, DELETE)</option>
                    {allowAdminPreset && (
                      <>
                        <option value="admin">Administrador do Banco (todos os privilégios)</option>
                        <option value="custom">Personalizado (escolher privilégios abaixo)</option>
                      </>
                    )}
                  </select>
                  {!allowAdminPreset && (
                    <span className="field-hint">
                      Seu perfil permite conceder no máximo Leitura e Escrita.
                    </span>
                  )}
                </div>

                {allowAdminPreset && (
                  <div className="field">
                    <span className="field-label">
                      Privilégios ({privileges.length} selecionados)
                    </span>
                    <div className="priv-checkbox-grid">
                      {allowedPrivileges.map((priv) => (
                        <label key={priv} className="priv-checkbox-item">
                          <input
                            type="checkbox"
                            checked={privileges.includes(priv)}
                            onChange={() => togglePrivilege(priv)}
                          />
                          <span>{priv}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!selectedUser || privileges.length === 0 || submitting}
            >
              {submitting ? 'Concedendo...' : 'Conceder acesso'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ==================== Conceder Banco Existente para Usuário Selecionado ==================== */
interface GrantDatabaseToUserModalProps {
  schemaId: string;
  engine: DatabaseEngine;
  user: ServerUserSummaryDto;
  databases: RemoteDatabaseDto[];
  allowedPrivileges: string[];
  allowAdminPreset?: boolean;
  onClose: () => void;
  onSuccess: (databaseName: string) => void;
}

export function GrantDatabaseToUserModal({
  schemaId,
  engine,
  user,
  databases,
  allowedPrivileges,
  allowAdminPreset = true,
  onClose,
  onSuccess,
}: GrantDatabaseToUserModalProps) {
  useEscapeToClose(onClose);

  const nonSystemFirst = [...databases].sort((a, b) => Number(a.isSystem) - Number(b.isSystem));
  const [selectedDb, setSelectedDb] = useState(() => {
    const notYetAssigned = nonSystemFirst.find((d) => !d.isSystem && !user.databases.includes(d.name));
    return notYetAssigned?.name ?? nonSystemFirst[0]?.name ?? '';
  });
  const [preset, setPreset] = useState<PrivilegePreset>('readwrite');
  const [privileges, setPrivileges] = useState<string[]>(() =>
    defaultPrivsForPreset(engine, 'readwrite', allowedPrivileges),
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function handlePresetChange(next: PrivilegePreset) {
    setPreset(next);
    if (next !== 'custom') {
      setPrivileges(defaultPrivsForPreset(engine, next, allowedPrivileges));
    }
  }

  function togglePrivilege(priv: string) {
    setPreset('custom');
    setPrivileges((prev) =>
      prev.includes(priv) ? prev.filter((item) => item !== priv) : [...prev, priv],
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedDb) return;
    setErrorMessage(null);
    setSubmitting(true);

    try {
      await apiClient.updateDatabaseUserPrivileges(schemaId, selectedDb, user.username, {
        host: user.host,
        preset,
        privileges,
      });
      onSuccess(selectedDb);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Não foi possível conceder acesso ao banco.',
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
      <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="grant-db-user-title">
        <div className="modal-header">
          <div>
            <h2 id="grant-db-user-title" style={{ fontSize: '1.15rem' }}>
              Dar acesso a banco para{' '}
              <span className="mono">
                {user.username}
                {engine === 'mysql' ? `@${user.host}` : ''}
              </span>
            </h2>
            <p className="field-hint" style={{ marginTop: '0.2rem' }}>
              Escolha qualquer banco existente neste schema e defina o nível de permissão.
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

            <div className="field">
              <label className="field-label" htmlFor="grant-target-db">
                Banco de dados destino
              </label>
              <select
                id="grant-target-db"
                className="select mono"
                value={selectedDb}
                onChange={(e) => setSelectedDb(e.target.value)}
              >
                {nonSystemFirst.map((db) => (
                  <option key={db.name} value={db.name}>
                    {db.name}
                    {user.databases.includes(db.name) ? ' (já possui acesso)' : ''}
                    {db.isSystem ? ' [sistema]' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="grant-db-preset">
                Perfil de permissão
              </label>
              <select
                id="grant-db-preset"
                className="select"
                value={preset}
                onChange={(e) => handlePresetChange(e.target.value as PrivilegePreset)}
              >
                <option value="readonly">Somente Leitura (SELECT)</option>
                <option value="readwrite">Leitura e Escrita (SELECT, INSERT, UPDATE, DELETE)</option>
                {allowAdminPreset && (
                  <>
                    <option value="admin">Administrador do Banco (todos os privilégios)</option>
                    <option value="custom">Personalizado (escolher privilégios abaixo)</option>
                  </>
                )}
              </select>
              {!allowAdminPreset && (
                <span className="field-hint">
                  Seu perfil permite conceder no máximo Leitura e Escrita.
                </span>
              )}
            </div>

            {allowAdminPreset && (
              <div className="field">
                <span className="field-label">
                  Privilégios ({privileges.length} selecionados)
                </span>
                <div className="priv-checkbox-grid">
                  {allowedPrivileges.map((priv) => (
                    <label key={priv} className="priv-checkbox-item">
                      <input
                        type="checkbox"
                        checked={privileges.includes(priv)}
                        onChange={() => togglePrivilege(priv)}
                      />
                      <span>{priv}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!selectedDb || privileges.length === 0 || submitting}
            >
              {submitting ? 'Aplicando...' : 'Conceder acesso ao banco'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
