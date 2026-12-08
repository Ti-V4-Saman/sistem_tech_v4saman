import { useCallback, useEffect, useMemo, useState } from 'react';
import { feedback } from '../../../components/ui/FeedbackProvider';
import { ApiClientError, apiClient } from '../services/api-client';
import type {
  DatabaseEngine,
  PrivilegeMetadataDto,
  RemoteDatabaseDto,
  RemoteDbUserDto,
  SchemaDto,
  ServerUserSummaryDto,
} from '../types/api.types';
import {
  AlertIcon,
  ChevronRightIcon,
  DatabaseIcon,
  EditIcon,
  PlusIcon,
  PowerIcon,
  RefreshIcon,
  SearchIcon,
  ServerIcon,
  ShieldIcon,
  TrashIcon,
  UsersIcon,
} from './Icons';
import { SchemaModal } from './SchemaModal';
import {
  CreateDbUserModal,
  DeleteDbUserModal,
  EditDbUserModal,
  GrantDatabaseToUserModal,
  GrantExistingUserModal,
  PrivilegesModal,
} from './UserModals';

interface DatabaseWorkspaceProps {
  onNotify: (message: string, type: 'success' | 'error') => void;
  canManageSchemas?: boolean;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || Number.isNaN(bytes)) return '—';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(val >= 100 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function envLabel(env: SchemaDto['environment']): { text: string; cls: string } {
  if (env === 'production') return { text: 'Produção', cls: 'badge-danger' };
  if (env === 'staging') return { text: 'Homologação', cls: 'badge-warning' };
  return { text: 'Desenvolvimento', cls: 'badge-info' };
}

function presetLabel(preset: RemoteDbUserDto['preset']): string {
  if (preset === 'readonly') return 'Somente leitura';
  if (preset === 'readwrite') return 'Leitura e escrita';
  if (preset === 'admin') return 'Admin do banco';
  if (preset === 'custom') return 'Personalizado';
  return 'Sem acesso';
}

export function DatabaseWorkspace({ onNotify, canManageSchemas = false }: DatabaseWorkspaceProps) {
  // Nível 1: Schemas (conexões MySQL/Postgres)
  const [schemas, setSchemas] = useState<SchemaDto[]>([]);
  const [loadingSchemas, setLoadingSchemas] = useState(true);
  const [schemasError, setSchemasError] = useState<string | null>(null);
  const [schemaSearch, setSchemaSearch] = useState('');
  const [engineFilter, setEngineFilter] = useState<'all' | DatabaseEngine>('all');
  const [testingSchemaId, setTestingSchemaId] = useState<string | null>(null);

  // Modais de Schema
  const [showSchemaModal, setShowSchemaModal] = useState(false);
  const [editingSchema, setEditingSchema] = useState<SchemaDto | null>(null);

  // Nível 2: Bancos e Usuários do Schema selecionado
  const [selectedSchema, setSelectedSchema] = useState<SchemaDto | null>(null);
  const [schemaTab, setSchemaTab] = useState<'databases' | 'users'>('databases');
  const [databases, setDatabases] = useState<RemoteDatabaseDto[]>([]);
  const [loadingDatabases, setLoadingDatabases] = useState(false);
  const [databasesError, setDatabasesError] = useState<string | null>(null);
  const [dbSearch, setDbSearch] = useState('');
  const [showSystemDbs, setShowSystemDbs] = useState(false);

  const [serverUsers, setServerUsers] = useState<ServerUserSummaryDto[]>([]);
  const [loadingServerUsers, setLoadingServerUsers] = useState(false);
  const [serverUsersError, setServerUsersError] = useState<string | null>(null);
  const [serverUserSearch, setServerUserSearch] = useState('');
  const [grantDbTargetUser, setGrantDbTargetUser] = useState<ServerUserSummaryDto | null>(null);

  // Nível 3: Usuários e Permissões do Banco selecionado
  const [selectedDatabase, setSelectedDatabase] = useState<string | null>(null);
  const [users, setUsers] = useState<RemoteDbUserDto[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userScopeFilter, setUserScopeFilter] = useState<'db_access' | 'all'>('db_access');
  const [togglingUserKey, setTogglingUserKey] = useState<string | null>(null);

  // Metadados de privilégios e modais de usuário
  const [privMetadata, setPrivMetadata] = useState<PrivilegeMetadataDto>({ mysql: [], postgres: [] });
  const [showCreateUserModal, setShowCreateUserModal] = useState(false);
  const [showGrantExistingModal, setShowGrantExistingModal] = useState(false);
  const [editingUser, setEditingUser] = useState<RemoteDbUserDto | null>(null);
  const [privEditingUser, setPrivEditingUser] = useState<RemoteDbUserDto | null>(null);
  const [deletingUser, setDeletingUser] = useState<RemoteDbUserDto | null>(null);

  const loadSchemas = useCallback(async () => {
    setLoadingSchemas(true);
    setSchemasError(null);
    try {
      const [schemaList, meta] = await Promise.all([
        apiClient.listSchemas(),
        apiClient.getPrivilegeMetadata(),
      ]);
      setSchemas(schemaList);
      setPrivMetadata(meta);
    } catch (err) {
      setSchemasError(
        err instanceof ApiClientError ? err.message : 'Não foi possível carregar os schemas.',
      );
    } finally {
      setLoadingSchemas(false);
    }
  }, []);

  useEffect(() => {
    void loadSchemas();
  }, [loadSchemas]);

  const loadDatabases = useCallback(async (schema: SchemaDto) => {
    setLoadingDatabases(true);
    setDatabasesError(null);
    try {
      const list = await apiClient.listDatabases(schema.id);
      setDatabases(list);
    } catch (err) {
      setDatabasesError(
        err instanceof ApiClientError
          ? err.message
          : 'Não foi possível conectar ao servidor para listar os bancos.',
      );
    } finally {
      setLoadingDatabases(false);
    }
  }, []);

  const loadServerUsers = useCallback(async (schema: SchemaDto) => {
    setLoadingServerUsers(true);
    setServerUsersError(null);
    try {
      const list = await apiClient.listServerUsers(schema.id);
      setServerUsers(list);
    } catch (err) {
      setServerUsersError(
        err instanceof ApiClientError
          ? err.message
          : 'Não foi possível listar os usuários do servidor.',
      );
    } finally {
      setLoadingServerUsers(false);
    }
  }, []);

  const loadUsers = useCallback(async (schema: SchemaDto, dbName: string) => {
    setLoadingUsers(true);
    setUsersError(null);
    try {
      const list = await apiClient.listDatabaseUsers(schema.id, dbName);
      setUsers(list);
    } catch (err) {
      setUsersError(
        err instanceof ApiClientError
          ? err.message
          : 'Não foi possível listar os usuários deste banco.',
      );
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  function openSchema(schema: SchemaDto) {
    setSelectedSchema(schema);
    setSelectedDatabase(null);
    setSchemaTab('databases');
    setDbSearch('');
    setServerUserSearch('');
    void loadDatabases(schema);
    void loadServerUsers(schema);
  }

  function openDatabase(dbName: string) {
    if (!selectedSchema) return;
    setSelectedDatabase(dbName);
    setUserSearch('');
    setUserScopeFilter('db_access');
    void loadUsers(selectedSchema, dbName);
  }

  async function handleTestConnection(schema: SchemaDto) {
    setTestingSchemaId(schema.id);
    try {
      const result = await apiClient.testSchemaConnection(schema.id);
      onNotify(
        `Conectado a ${schema.name} (${result.serverVersion}) em ${result.latencyMs}ms.`,
        'success',
      );
      await loadSchemas();
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Falha ao testar conexão.',
        'error',
      );
      await loadSchemas();
    } finally {
      setTestingSchemaId(null);
    }
  }

  async function handleDeleteSchema(schema: SchemaDto) {
    const confirmed = await feedback.confirm({
      title: 'Confirmar exclusão',
      message: `Remover a conexão "${schema.name}" do Cofre? Nenhum dado do servidor remoto será excluído.`,
      confirmLabel: 'Excluir',
    });
    if (!confirmed) return;

    try {
      await apiClient.deleteSchema(schema.id);
      onNotify(`Schema "${schema.name}" removido do Cofre.`, 'success');
      if (selectedSchema?.id === schema.id) {
        setSelectedSchema(null);
        setSelectedDatabase(null);
      }
      await loadSchemas();
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Não foi possível remover o schema.',
        'error',
      );
    }
  }

  async function handleToggleUserStatus(user: RemoteDbUserDto) {
    if (!selectedSchema || !selectedDatabase) return;
    const key = `${user.username}@${user.host}`;
    const nextActive = !user.isActive;
    setTogglingUserKey(key);

    try {
      await apiClient.toggleDatabaseUserStatus(selectedSchema.id, selectedDatabase, user.username, {
        host: user.host,
        active: nextActive,
      });
      onNotify(
        `Usuário "${user.username}" ${nextActive ? 'reativado' : 'inativado'} com sucesso.`,
        'success',
      );
      await loadUsers(selectedSchema, selectedDatabase);
    } catch (err) {
      onNotify(
        err instanceof ApiClientError ? err.message : 'Falha ao alterar o status do usuário.',
        'error',
      );
    } finally {
      setTogglingUserKey(null);
    }
  }

  const filteredSchemas = useMemo(() => {
    const q = schemaSearch.trim().toLowerCase();
    return schemas.filter((s) => {
      if (engineFilter !== 'all' && s.engine !== engineFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.host.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
      );
    });
  }, [schemas, schemaSearch, engineFilter]);

  const filteredDatabases = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    return databases.filter((db) => {
      if (!showSystemDbs && db.isSystem) return false;
      if (!q) return true;
      return db.name.toLowerCase().includes(q);
    });
  }, [databases, dbSearch, showSystemDbs]);

  const filteredServerUsers = useMemo(() => {
    const q = serverUserSearch.trim().toLowerCase();
    return serverUsers.filter((u) => {
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.host.toLowerCase().includes(q) ||
        u.databases.some((d) => d.toLowerCase().includes(q))
      );
    });
  }, [serverUsers, serverUserSearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userScopeFilter === 'db_access' && !u.hasDatabaseAccess) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.host.toLowerCase().includes(q) ||
        u.privileges.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [users, userSearch, userScopeFilter]);

  const allowedPrivsForCurrentEngine =
    selectedSchema?.engine === 'postgres' ? privMetadata.postgres : privMetadata.mysql;

  /* ==================== NÍVEL 3: USUÁRIOS E PERMISSÕES DO BANCO ==================== */
  if (selectedSchema && selectedDatabase) {
    return (
      <div className="container">
        <nav className="breadcrumb" aria-label="Navegação hierárquica">
          <button
            type="button"
            className="breadcrumb-btn"
            onClick={() => {
              setSelectedSchema(null);
              setSelectedDatabase(null);
            }}
          >
            Schemas
          </button>
          <ChevronRightIcon size={14} />
          <button
            type="button"
            className="breadcrumb-btn"
            onClick={() => {
              setSelectedDatabase(null);
            }}
          >
            {selectedSchema.name}
          </button>
          <ChevronRightIcon size={14} />
          <span className="breadcrumb-current mono">{selectedDatabase}</span>
        </nav>

        <header className="page-header">
          <div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
              <h1 className="page-title mono">{selectedDatabase}</h1>
              <span className="badge badge-accent">
                {selectedSchema.engine === 'mysql' ? 'MySQL' : 'PostgreSQL'}
              </span>
            </div>
            <p className="page-subtitle">
              Gerencie usuários, senhas, status (ativo/inativo) e permissões deste banco conectado via{' '}
              <span className="mono">{selectedSchema.rootUsername}@{selectedSchema.host}</span>.
            </p>
          </div>
          <div className="page-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadUsers(selectedSchema, selectedDatabase)}
              disabled={loadingUsers}
            >
              <RefreshIcon size={16} />
              Atualizar
            </button>
            {canManageSchemas && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowGrantExistingModal(true)}
                  disabled={loadingUsers}
                >
                  <ShieldIcon size={16} />
                  Vincular usuário existente
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowCreateUserModal(true)}
                >
                  <PlusIcon size={16} />
                  Novo usuário
                </button>
              </>
            )}
          </div>
        </header>

        {!canManageSchemas && (
          <div className="alert alert-info" role="note">
            <ShieldIcon size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>Modo somente leitura: alterações em schemas e bancos de dados são restritas ao administrador responsável.</span>
          </div>
        )}

        <div className="toolbar">
          <div className="search-wrap">
            <SearchIcon size={16} className="search-icon" />
            <input
              type="search"
              className="input search-input"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Buscar usuário, host ou privilégio..."
              aria-label="Buscar usuários"
            />
          </div>

          <div className="filter-pills" role="group" aria-label="Filtro de escopo de usuários">
            <button
              type="button"
              className={`pill-btn ${userScopeFilter === 'db_access' ? 'is-active' : ''}`}
              onClick={() => setUserScopeFilter('db_access')}
            >
              Com acesso a este banco ({users.filter((u) => u.hasDatabaseAccess).length})
            </button>
            <button
              type="button"
              className={`pill-btn ${userScopeFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setUserScopeFilter('all')}
            >
              Todos do servidor ({users.length})
            </button>
          </div>
        </div>

        {loadingUsers ? (
          <div className="data-panel" style={{ padding: '1.25rem', display: 'grid', gap: '0.85rem' }}>
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="skeleton" style={{ height: '3.25rem', width: '100%' }} />
            ))}
          </div>
        ) : usersError ? (
          <div className="state-box state-box-error" role="alert">
            <span className="state-icon">
              <AlertIcon size={22} />
            </span>
            <h2 className="state-title">Não foi possível carregar os usuários</h2>
            <p className="state-desc">{usersError}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadUsers(selectedSchema, selectedDatabase)}
            >
              <RefreshIcon size={16} />
              Tentar novamente
            </button>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="state-box">
            <span className="state-icon">
              <UsersIcon size={22} />
            </span>
            <h2 className="state-title">Nenhum usuário encontrado</h2>
            <p className="state-desc">
              {userSearch
                ? 'Nenhum usuário corresponde à busca atual.'
                : 'Ainda não há usuários com permissões específicas neste banco.'}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowCreateUserModal(true)}
            >
              <PlusIcon size={16} />
              Criar primeiro usuário
            </button>
          </div>
        ) : (
          <>
            {/* Tabela Desktop */}
            <div className="data-panel desktop-only-table">
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Usuário</th>
                      <th>Status</th>
                      <th>Perfil &amp; Permissões em {selectedDatabase}</th>
                      <th style={{ textAlign: 'right' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((user) => {
                      const accountKey = `${user.username}@${user.host}`;
                      const isToggling = togglingUserKey === accountKey;
                      return (
                        <tr key={accountKey}>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <span className="mono" style={{ fontWeight: 600 }}>
                                {user.username}
                                {selectedSchema.engine === 'mysql' ? `@${user.host}` : ''}
                              </span>
                              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                {user.isSuperuser && <span className="badge badge-info">Superuser</span>}
                                {user.isProtected && <span className="badge badge-neutral">Protegido</span>}
                                {user.connectionLimit !== null && (
                                  <span className="field-hint tabular-nums">
                                    Máx. {user.connectionLimit} conexões
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className={`badge ${user.isActive ? 'badge-success' : 'badge-danger'}`}>
                              <span
                                className={`status-dot ${user.isActive ? 'status-dot-online' : 'status-dot-error'}`}
                              />
                              {user.isActive ? 'Ativo' : 'Inativo'}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                              <span style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                                {presetLabel(user.preset)}
                              </span>
                              <div className="priv-list">
                                {user.privileges.slice(0, 6).map((priv) => (
                                  <span key={priv} className="priv-chip">
                                    {priv}
                                  </span>
                                ))}
                                {user.privileges.length > 6 && (
                                  <span className="priv-chip">+{user.privileges.length - 6}</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className="row-actions">
                              {canManageSchemas ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    disabled={user.isProtected}
                                    onClick={() => setPrivEditingUser(user)}
                                    title={
                                      user.isProtected
                                        ? 'Conta de sistema/root protegida'
                                        : 'Gerenciar permissões'
                                    }
                                  >
                                    <ShieldIcon size={14} />
                                    Permissões
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => setEditingUser(user)}
                                  >
                                    <EditIcon size={14} />
                                    Editar
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    disabled={user.isProtected || isToggling}
                                    onClick={() => void handleToggleUserStatus(user)}
                                  >
                                    <PowerIcon size={14} />
                                    {isToggling
                                      ? '...'
                                      : user.isActive
                                        ? 'Inativar'
                                        : 'Reativar'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger-outline btn-sm"
                                    disabled={user.isProtected}
                                    onClick={() => setDeletingUser(user)}
                                    aria-label={`Excluir ${user.username}`}
                                  >
                                    <TrashIcon size={14} />
                                  </button>
                                </>
                              ) : (
                                <span className="field-hint">Somente leitura</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Cards Mobile */}
            <div className="mobile-card-list">
              {filteredUsers.map((user) => {
                const accountKey = `${user.username}@${user.host}`;
                const isToggling = togglingUserKey === accountKey;
                return (
                  <article key={accountKey} className="mobile-row-card">
                    <div className="schema-card-top">
                      <div>
                        <p className="mono" style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                          {user.username}
                          {selectedSchema.engine === 'mysql' ? `@${user.host}` : ''}
                        </p>
                        <p className="field-hint">{presetLabel(user.preset)}</p>
                      </div>
                      <span className={`badge ${user.isActive ? 'badge-success' : 'badge-danger'}`}>
                        {user.isActive ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>

                    <div className="priv-list">
                      {user.privileges.slice(0, 8).map((priv) => (
                        <span key={priv} className="priv-chip">
                          {priv}
                        </span>
                      ))}
                      {user.privileges.length > 8 && (
                        <span className="priv-chip">+{user.privileges.length - 8}</span>
                      )}
                    </div>

                    {canManageSchemas && (
                      <div className="schema-card-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={user.isProtected}
                          onClick={() => setPrivEditingUser(user)}
                        >
                          <ShieldIcon size={14} />
                          Permissões
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setEditingUser(user)}
                        >
                          <EditIcon size={14} />
                          Editar
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={user.isProtected || isToggling}
                          onClick={() => void handleToggleUserStatus(user)}
                        >
                          <PowerIcon size={14} />
                          {user.isActive ? 'Inativar' : 'Reativar'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          disabled={user.isProtected}
                          onClick={() => setDeletingUser(user)}
                        >
                          <TrashIcon size={14} />
                          Excluir
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}

        {showCreateUserModal && (
          <CreateDbUserModal
            schemaId={selectedSchema.id}
            databaseName={selectedDatabase}
            engine={selectedSchema.engine}
            allowedPrivileges={allowedPrivsForCurrentEngine}
            onClose={() => setShowCreateUserModal(false)}
            onNotify={onNotify}
            onSuccess={(createdName) => {
              setShowCreateUserModal(false);
              onNotify(`Usuário "${createdName}" criado com sucesso.`, 'success');
              void loadUsers(selectedSchema, selectedDatabase);
              void loadServerUsers(selectedSchema);
            }}
          />
        )}

        {showGrantExistingModal && (
          <GrantExistingUserModal
            schemaId={selectedSchema.id}
            databaseName={selectedDatabase}
            engine={selectedSchema.engine}
            availableUsers={users}
            allowedPrivileges={allowedPrivsForCurrentEngine}
            onClose={() => setShowGrantExistingModal(false)}
            onSuccess={(grantedUser) => {
              setShowGrantExistingModal(false);
              onNotify(
                `Acesso concedido para "${grantedUser}" no banco ${selectedDatabase}.`,
                'success',
              );
              void loadUsers(selectedSchema, selectedDatabase);
              void loadServerUsers(selectedSchema);
            }}
          />
        )}

        {editingUser && (
          <EditDbUserModal
            schemaId={selectedSchema.id}
            databaseName={selectedDatabase}
            engine={selectedSchema.engine}
            user={editingUser}
            onClose={() => setEditingUser(null)}
            onNotify={onNotify}
            onSuccess={() => {
              const name = editingUser.username;
              setEditingUser(null);
              onNotify(`Usuário "${name}" atualizado.`, 'success');
              void loadUsers(selectedSchema, selectedDatabase);
            }}
          />
        )}

        {privEditingUser && (
          <PrivilegesModal
            schemaId={selectedSchema.id}
            databaseName={selectedDatabase}
            engine={selectedSchema.engine}
            user={privEditingUser}
            allowedPrivileges={allowedPrivsForCurrentEngine}
            onClose={() => setPrivEditingUser(null)}
            onSuccess={() => {
              const name = privEditingUser.username;
              setPrivEditingUser(null);
              onNotify(`Permissões de "${name}" atualizadas em ${selectedDatabase}.`, 'success');
              void loadUsers(selectedSchema, selectedDatabase);
            }}
          />
        )}

        {deletingUser && (
          <DeleteDbUserModal
            schemaId={selectedSchema.id}
            databaseName={selectedDatabase}
            engine={selectedSchema.engine}
            user={deletingUser}
            onClose={() => setDeletingUser(null)}
            onSuccess={() => {
              const name = deletingUser.username;
              setDeletingUser(null);
              onNotify(`Usuário "${name}" excluído do servidor.`, 'success');
              void loadUsers(selectedSchema, selectedDatabase);
            }}
          />
        )}
      </div>
    );
  }

  /* ==================== NÍVEL 2: BANCOS DO SCHEMA ==================== */
  if (selectedSchema) {
    const env = envLabel(selectedSchema.environment);
    return (
      <div className="container">
        <nav className="breadcrumb" aria-label="Navegação hierárquica">
          <button
            type="button"
            className="breadcrumb-btn"
            onClick={() => setSelectedSchema(null)}
          >
            Schemas
          </button>
          <ChevronRightIcon size={14} />
          <span className="breadcrumb-current">{selectedSchema.name}</span>
        </nav>

        <header className="page-header">
          <div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
              <h1 className="page-title">{selectedSchema.name}</h1>
              <span className="badge badge-accent">
                {selectedSchema.engine === 'mysql' ? 'MySQL' : 'PostgreSQL'}
              </span>
              <span className={`badge ${env.cls}`}>{env.text}</span>
            </div>
            <p className="page-subtitle mono">
              {selectedSchema.rootUsername}@{selectedSchema.host}:{selectedSchema.port}
              {selectedSchema.lastVersion ? ` • ${selectedSchema.lastVersion}` : ''}
            </p>
          </div>
          <div className="page-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                void loadDatabases(selectedSchema);
                void loadServerUsers(selectedSchema);
              }}
              disabled={loadingDatabases || loadingServerUsers}
            >
              <RefreshIcon size={16} />
              Atualizar
            </button>
          </div>
        </header>

        <div className="filter-pills" role="tablist" aria-label="Visão do schema">
          <button
            type="button"
            role="tab"
            aria-selected={schemaTab === 'databases'}
            className={`pill-btn ${schemaTab === 'databases' ? 'is-active' : ''}`}
            onClick={() => setSchemaTab('databases')}
          >
            Bancos de dados ({databases.filter((d) => showSystemDbs || !d.isSystem).length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={schemaTab === 'users'}
            className={`pill-btn ${schemaTab === 'users' ? 'is-active' : ''}`}
            onClick={() => setSchemaTab('users')}
          >
            Usuários do servidor ({serverUsers.length})
          </button>
        </div>

        {schemaTab === 'users' ? (
          <>
            <div className="toolbar">
              <div className="search-wrap">
                <SearchIcon size={16} className="search-icon" />
                <input
                  type="search"
                  className="input search-input"
                  value={serverUserSearch}
                  onChange={(e) => setServerUserSearch(e.target.value)}
                  placeholder="Buscar usuário ou banco já vinculado..."
                  aria-label="Buscar usuários do servidor"
                />
              </div>
            </div>

            {loadingServerUsers ? (
              <div className="data-panel" style={{ padding: '1.25rem', display: 'grid', gap: '0.85rem' }}>
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="skeleton" style={{ height: '3.1rem', width: '100%' }} />
                ))}
              </div>
            ) : serverUsersError ? (
              <div className="state-box state-box-error" role="alert">
                <span className="state-icon">
                  <AlertIcon size={22} />
                </span>
                <h2 className="state-title">Erro ao listar usuários do servidor</h2>
                <p className="state-desc">{serverUsersError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadServerUsers(selectedSchema)}
                >
                  <RefreshIcon size={16} />
                  Tentar novamente
                </button>
              </div>
            ) : filteredServerUsers.length === 0 ? (
              <div className="state-box">
                <span className="state-icon">
                  <UsersIcon size={22} />
                </span>
                <h2 className="state-title">Nenhum usuário encontrado</h2>
                <p className="state-desc">
                  Nenhum usuário corresponde à busca informada neste servidor.
                </p>
              </div>
            ) : (
              <>
                <div className="data-panel desktop-only-table">
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Usuário</th>
                          <th>Status</th>
                          <th>Bancos com acesso</th>
                          <th style={{ textAlign: 'right' }}>Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredServerUsers.map((su) => {
                          const key = `${su.username}@${su.host}`;
                          return (
                            <tr key={key}>
                              <td>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                                  <span className="mono" style={{ fontWeight: 600 }}>
                                    {su.username}
                                    {selectedSchema.engine === 'mysql' ? `@${su.host}` : ''}
                                  </span>
                                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                    {su.isSuperuser && <span className="badge badge-info">Superuser</span>}
                                    {su.isProtected && <span className="badge badge-neutral">Protegido</span>}
                                  </div>
                                </div>
                              </td>
                              <td>
                                <span className={`badge ${su.isActive ? 'badge-success' : 'badge-danger'}`}>
                                  {su.isActive ? 'Ativo' : 'Inativo'}
                                </span>
                              </td>
                              <td>
                                {su.isSuperuser ? (
                                  <span className="field-hint">Acesso global (superuser)</span>
                                ) : su.databases.length === 0 ? (
                                  <span className="field-hint">Nenhum banco específico vinculado</span>
                                ) : (
                                  <div className="priv-list">
                                    {su.databases.map((dbName) => (
                                      <button
                                        key={dbName}
                                        type="button"
                                        className="priv-chip"
                                        style={{ border: '1px solid var(--border-subtle)' }}
                                        onClick={() => openDatabase(dbName)}
                                        title={`Abrir permissões no banco ${dbName}`}
                                      >
                                        {dbName}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                {canManageSchemas ? (
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    disabled={su.isProtected || databases.length === 0}
                                    onClick={() => setGrantDbTargetUser(su)}
                                  >
                                    <ShieldIcon size={14} />
                                    Dar acesso a banco
                                  </button>
                                ) : (
                                  <span className="field-hint">Somente leitura</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mobile-card-list">
                  {filteredServerUsers.map((su) => (
                    <article key={`${su.username}@${su.host}`} className="mobile-row-card">
                      <div className="schema-card-top">
                        <span className="mono" style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                          {su.username}
                          {selectedSchema.engine === 'mysql' ? `@${su.host}` : ''}
                        </span>
                        <span className={`badge ${su.isActive ? 'badge-success' : 'badge-danger'}`}>
                          {su.isActive ? 'Ativo' : 'Inativo'}
                        </span>
                      </div>
                      <div className="priv-list">
                        {su.databases.length === 0 ? (
                          <span className="field-hint">Nenhum banco vinculado</span>
                        ) : (
                          su.databases.map((dbName) => (
                            <span key={dbName} className="priv-chip">
                              {dbName}
                            </span>
                          ))
                        )}
                      </div>
                      {canManageSchemas && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={su.isProtected || databases.length === 0}
                          onClick={() => setGrantDbTargetUser(su)}
                        >
                          <ShieldIcon size={14} />
                          Dar acesso a banco
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              </>
            )}

            {grantDbTargetUser && (
              <GrantDatabaseToUserModal
                schemaId={selectedSchema.id}
                engine={selectedSchema.engine}
                user={grantDbTargetUser}
                databases={databases}
                allowedPrivileges={allowedPrivsForCurrentEngine}
                onClose={() => setGrantDbTargetUser(null)}
                onSuccess={(targetDb) => {
                  const grantedUser = grantDbTargetUser.username;
                  setGrantDbTargetUser(null);
                  onNotify(
                    `Usuário "${grantedUser}" agora tem acesso ao banco "${targetDb}".`,
                    'success',
                  );
                  void loadServerUsers(selectedSchema);
                }}
              />
            )}
          </>
        ) : (
          <>
            <div className="toolbar">
              <div className="search-wrap">
                <SearchIcon size={16} className="search-icon" />
                <input
                  type="search"
                  className="input search-input"
                  value={dbSearch}
                  onChange={(e) => setDbSearch(e.target.value)}
                  placeholder="Filtrar bancos de dados..."
                  aria-label="Filtrar bancos de dados"
                />
              </div>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={showSystemDbs}
                  onChange={(e) => setShowSystemDbs(e.target.checked)}
                />
                <span>Mostrar bancos de sistema</span>
              </label>
            </div>

            {loadingDatabases ? (
              <div className="data-panel" style={{ padding: '1.25rem', display: 'grid', gap: '0.85rem' }}>
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="skeleton" style={{ height: '3.1rem', width: '100%' }} />
                ))}
              </div>
            ) : databasesError ? (
              <div className="state-box state-box-error" role="alert">
                <span className="state-icon">
                  <AlertIcon size={22} />
                </span>
                <h2 className="state-title">Falha ao conectar no schema</h2>
                <p className="state-desc">{databasesError}</p>
                <div className="page-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void loadDatabases(selectedSchema)}
                  >
                    <RefreshIcon size={16} />
                    Tentar novamente
                  </button>
                  {canManageSchemas && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        setEditingSchema(selectedSchema);
                        setShowSchemaModal(true);
                      }}
                    >
                      <EditIcon size={16} />
                      Revisar credenciais
                    </button>
                  )}
                </div>
              </div>
            ) : filteredDatabases.length === 0 ? (
              <div className="state-box">
                <span className="state-icon">
                  <DatabaseIcon size={22} />
                </span>
                <h2 className="state-title">Nenhum banco de dados listado</h2>
                <p className="state-desc">
                  {dbSearch
                    ? 'Nenhum banco corresponde ao filtro informado.'
                    : 'Nenhum banco de usuário encontrado neste servidor. Ative "Mostrar bancos de sistema" se necessário.'}
                </p>
              </div>
            ) : (
              <>
                <div className="data-panel desktop-only-table">
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Banco de dados</th>
                          <th>Tipo</th>
                          <th>Tamanho</th>
                          <th>{selectedSchema.engine === 'mysql' ? 'Tabelas' : 'Owner'}</th>
                          <th style={{ textAlign: 'right' }}>Gerenciamento</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredDatabases.map((db) => (
                          <tr key={db.name}>
                            <td>
                              <span className="mono" style={{ fontWeight: 600 }}>
                                {db.name}
                              </span>
                            </td>
                            <td>
                              <span className={`badge ${db.isSystem ? 'badge-neutral' : 'badge-accent'}`}>
                                {db.isSystem ? 'Sistema' : 'Aplicação'}
                              </span>
                            </td>
                            <td className="tabular-nums">{formatBytes(db.sizeBytes)}</td>
                            <td className="tabular-nums mono">
                              {selectedSchema.engine === 'mysql'
                                ? db.tableCount ?? '—'
                                : db.owner ?? '—'}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => openDatabase(db.name)}
                              >
                                <UsersIcon size={14} />
                                Usuários e permissões
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mobile-card-list">
                  {filteredDatabases.map((db) => (
                    <article key={db.name} className="mobile-row-card">
                      <div className="schema-card-top">
                        <span className="mono" style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                          {db.name}
                        </span>
                        <span className={`badge ${db.isSystem ? 'badge-neutral' : 'badge-accent'}`}>
                          {db.isSystem ? 'Sistema' : 'Aplicação'}
                        </span>
                      </div>
                      <div className="schema-meta">
                        <div className="schema-meta-row">
                          <span className="schema-meta-label">Tamanho</span>
                          <span className="schema-meta-val tabular-nums">{formatBytes(db.sizeBytes)}</span>
                        </div>
                        <div className="schema-meta-row">
                          <span className="schema-meta-label">
                            {selectedSchema.engine === 'mysql' ? 'Tabelas' : 'Owner'}
                          </span>
                          <span className="schema-meta-val mono tabular-nums">
                            {selectedSchema.engine === 'mysql'
                              ? db.tableCount ?? '—'
                              : db.owner ?? '—'}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => openDatabase(db.name)}
                      >
                        <UsersIcon size={14} />
                        Usuários e permissões
                      </button>
                    </article>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {showSchemaModal && (
          <SchemaModal
            schemaToEdit={editingSchema}
            onClose={() => {
              setShowSchemaModal(false);
              setEditingSchema(null);
            }}
            onSaved={(saved, isEdit) => {
              setShowSchemaModal(false);
              setEditingSchema(null);
              if (isEdit && selectedSchema?.id === saved.id) {
                setSelectedSchema(saved);
                void loadDatabases(saved);
              }
              void loadSchemas();
              onNotify(
                isEdit ? `Schema "${saved.name}" atualizado.` : `Schema "${saved.name}" criado.`,
                'success',
              );
            }}
          />
        )}
      </div>
    );
  }

  /* ==================== NÍVEL 1: SCHEMAS (CONEXÕES) ==================== */
  return (
    <div className="container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Schemas de Banco de Dados</h1>
          <p className="page-subtitle">
            Cada schema representa um servidor MySQL ou PostgreSQL conectado via usuário root.
            Abra um schema para explorar todos os bancos e gerenciar usuários e permissões.
          </p>
        </div>
        {canManageSchemas && (
          <div className="page-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingSchema(null);
                setShowSchemaModal(true);
              }}
            >
              <PlusIcon size={16} />
              Novo schema
            </button>
          </div>
        )}
      </header>

      {!canManageSchemas && (
        <div className="alert alert-info" role="note">
          <ShieldIcon size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>Modo somente leitura: alterações em schemas e bancos de dados são restritas ao administrador responsável.</span>
        </div>
      )}

      <div className="toolbar">
        <div className="search-wrap">
          <SearchIcon size={16} className="search-icon" />
          <input
            type="search"
            className="input search-input"
            value={schemaSearch}
            onChange={(e) => setSchemaSearch(e.target.value)}
            placeholder="Buscar schema por nome ou host..."
            aria-label="Buscar schemas"
          />
        </div>

        <div className="filter-pills" role="group" aria-label="Filtrar por motor de banco">
          <button
            type="button"
            className={`pill-btn ${engineFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setEngineFilter('all')}
          >
            Todos ({schemas.length})
          </button>
          <button
            type="button"
            className={`pill-btn ${engineFilter === 'mysql' ? 'is-active' : ''}`}
            onClick={() => setEngineFilter('mysql')}
          >
            MySQL ({schemas.filter((s) => s.engine === 'mysql').length})
          </button>
          <button
            type="button"
            className={`pill-btn ${engineFilter === 'postgres' ? 'is-active' : ''}`}
            onClick={() => setEngineFilter('postgres')}
          >
            PostgreSQL ({schemas.filter((s) => s.engine === 'postgres').length})
          </button>
        </div>
      </div>

      {loadingSchemas ? (
        <div className="schema-grid">
          {[1, 2, 3].map((n) => (
            <div key={n} className="surface-card schema-card">
              <div className="skeleton" style={{ height: '1.5rem', width: '65%' }} />
              <div className="skeleton" style={{ height: '4.5rem', width: '100%' }} />
              <div className="skeleton" style={{ height: '2.4rem', width: '100%' }} />
            </div>
          ))}
        </div>
      ) : schemasError ? (
        <div className="state-box state-box-error" role="alert">
          <span className="state-icon">
            <AlertIcon size={22} />
          </span>
          <h2 className="state-title">Erro ao carregar schemas</h2>
          <p className="state-desc">{schemasError}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void loadSchemas()}>
            <RefreshIcon size={16} />
            Tentar novamente
          </button>
        </div>
      ) : filteredSchemas.length === 0 ? (
        <div className="state-box">
          <span className="state-icon">
            <ServerIcon size={22} />
          </span>
          <h2 className="state-title">
            {schemas.length === 0
              ? 'Nenhum schema cadastrado ainda'
              : 'Nenhum schema corresponde ao filtro'}
          </h2>
          <p className="state-desc">
            {schemas.length === 0
              ? 'Cadastre seu primeiro servidor MySQL ou PostgreSQL com credencial root criptografada para começar a gerenciar bancos e usuários.'
              : 'Limpe a busca ou altere o filtro de motor para visualizar outros schemas.'}
          </p>
          {schemas.length === 0 && canManageSchemas && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingSchema(null);
                setShowSchemaModal(true);
              }}
            >
              <PlusIcon size={16} />
              Cadastrar primeiro schema
            </button>
          )}
        </div>
      ) : (
        <div className="schema-grid">
          {filteredSchemas.map((schema) => {
            const env = envLabel(schema.environment);
            const isTesting = testingSchemaId === schema.id;
            return (
              <article key={schema.id} className="surface-card schema-card">
                <div className="schema-card-top">
                  <div style={{ minWidth: 0 }}>
                    <h2 className="schema-card-title">{schema.name}</h2>
                    {schema.description && (
                      <p className="schema-card-desc">{schema.description}</p>
                    )}
                  </div>
                  <span className="badge badge-accent">
                    {schema.engine === 'mysql' ? 'MySQL' : 'PostgreSQL'}
                  </span>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <span className={`badge ${env.cls}`}>{env.text}</span>
                  <span className="badge badge-neutral">
                    <span
                      className={`status-dot ${
                        schema.lastStatus === 'online'
                          ? 'status-dot-online'
                          : schema.lastStatus === 'error'
                            ? 'status-dot-error'
                            : 'status-dot-unknown'
                      }`}
                    />
                    {schema.lastStatus === 'online'
                      ? 'Online'
                      : schema.lastStatus === 'error'
                        ? 'Falha na conexão'
                        : 'Não testado'}
                  </span>
                </div>

                <div className="schema-meta">
                  <div className="schema-meta-row">
                    <span className="schema-meta-label">Servidor</span>
                    <span className="schema-meta-val mono tabular-nums">
                      {schema.host}:{schema.port}
                    </span>
                  </div>
                  <div className="schema-meta-row">
                    <span className="schema-meta-label">Usuário root</span>
                    <span className="schema-meta-val mono">{schema.rootUsername}</span>
                  </div>
                  {schema.lastVersion && (
                    <div className="schema-meta-row">
                      <span className="schema-meta-label">Versão</span>
                      <span className="schema-meta-val mono">{schema.lastVersion}</span>
                    </div>
                  )}
                </div>

                <div className="schema-card-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ flex: 1 }}
                    onClick={() => openSchema(schema)}
                  >
                    <DatabaseIcon size={14} />
                    Abrir bancos
                  </button>
                  {canManageSchemas && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={isTesting}
                        onClick={() => void handleTestConnection(schema)}
                      >
                        {isTesting ? 'Testando...' : 'Testar'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label={`Editar ${schema.name}`}
                        onClick={() => {
                          setEditingSchema(schema);
                          setShowSchemaModal(true);
                        }}
                      >
                        <EditIcon size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        aria-label={`Remover ${schema.name}`}
                        onClick={() => void handleDeleteSchema(schema)}
                      >
                        <TrashIcon size={14} />
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {showSchemaModal && (
        <SchemaModal
          schemaToEdit={editingSchema}
          onClose={() => {
            setShowSchemaModal(false);
            setEditingSchema(null);
          }}
          onSaved={(saved, isEdit) => {
            setShowSchemaModal(false);
            setEditingSchema(null);
            void loadSchemas();
            onNotify(
              isEdit ? `Schema "${saved.name}" atualizado.` : `Schema "${saved.name}" cadastrado.`,
              'success',
            );
          }}
        />
      )}
    </div>
  );
}
