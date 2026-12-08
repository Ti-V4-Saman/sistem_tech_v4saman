import { useEffect, useState, type FormEvent } from 'react';
import { ApiClientError, apiClient } from '../services/api-client';
import type {
  ConnectionSslMode,
  DatabaseEngine,
  SchemaDto,
  SchemaEnvironment,
} from '../types/api.types';
import { AlertIcon, CloseIcon, EyeIcon, EyeOffIcon } from './Icons';

interface SchemaModalProps {
  schemaToEdit: SchemaDto | null;
  onClose: () => void;
  onSaved: (schema: SchemaDto, isEdit: boolean) => void;
}

export function SchemaModal({ schemaToEdit, onClose, onSaved }: SchemaModalProps) {
  const isEdit = Boolean(schemaToEdit);

  const [name, setName] = useState(schemaToEdit?.name ?? '');
  const [description, setDescription] = useState(schemaToEdit?.description ?? '');
  const [environment, setEnvironment] = useState<SchemaEnvironment>(
    schemaToEdit?.environment ?? 'production',
  );
  const [engine, setEngine] = useState<DatabaseEngine>(schemaToEdit?.engine ?? 'mysql');
  const [host, setHost] = useState(schemaToEdit?.host ?? '127.0.0.1');
  const [port, setPort] = useState(String(schemaToEdit?.port ?? 3306));
  const [rootUsername, setRootUsername] = useState(schemaToEdit?.rootUsername ?? 'root');
  const [rootPassword, setRootPassword] = useState('');
  const [sslMode, setSslMode] = useState<ConnectionSslMode>(schemaToEdit?.sslMode ?? 'prefer');
  const [defaultDatabase, setDefaultDatabase] = useState(schemaToEdit?.defaultDatabase ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  function handleEngineChange(nextEngine: DatabaseEngine) {
    setEngine(nextEngine);
    if (!isEdit) {
      setPort(nextEngine === 'mysql' ? '3306' : '5432');
      setRootUsername(nextEngine === 'mysql' ? 'root' : 'postgres');
      setDefaultDatabase(nextEngine === 'mysql' ? '' : 'postgres');
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    const parsedPort = Number(port);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setErrorMessage('Informe uma porta válida entre 1 e 65535.');
      setSubmitting(false);
      return;
    }

    try {
      if (isEdit && schemaToEdit) {
        const updated = await apiClient.updateSchema(schemaToEdit.id, {
          name,
          description,
          environment,
          host,
          port: parsedPort,
          rootUsername,
          ...(rootPassword.trim() ? { rootPassword } : {}),
          sslMode,
          defaultDatabase,
        });
        onSaved(updated, true);
      } else {
        const created = await apiClient.createSchema({
          name,
          description,
          environment,
          engine,
          host,
          port: parsedPort,
          rootUsername,
          rootPassword,
          sslMode,
          defaultDatabase,
        });
        onSaved(created, false);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Não foi possível salvar o schema. Tente novamente.');
      }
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
        role="dialog"
        aria-modal="true"
        aria-labelledby="schema-modal-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="schema-modal-title" style={{ fontSize: '1.15rem' }}>
              {isEdit ? `Editar schema: ${schemaToEdit?.name}` : 'Novo schema de banco de dados'}
            </h2>
            <p className="field-hint" style={{ marginTop: '0.2rem' }}>
              Conecte usando o usuário root/superuser para listar bancos e gerenciar usuários.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Fechar janela"
            onClick={onClose}
          >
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
                <label className="field-label" htmlFor="schema-name">
                  Nome do schema
                </label>
                <input
                  id="schema-name"
                  className="input"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Servidor ERP Produção"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="schema-env">
                  Ambiente
                </label>
                <select
                  id="schema-env"
                  className="select"
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value as SchemaEnvironment)}
                >
                  <option value="production">Produção</option>
                  <option value="staging">Homologação</option>
                  <option value="development">Desenvolvimento</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="schema-desc">
                Descrição <span className="field-hint">(opcional)</span>
              </label>
              <input
                id="schema-desc"
                className="input"
                type="text"
                maxLength={240}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex.: Cluster principal de clientes da unidade Sul"
              />
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="schema-engine">
                  Motor de banco
                </label>
                <select
                  id="schema-engine"
                  className="select"
                  value={engine}
                  disabled={isEdit}
                  onChange={(e) => handleEngineChange(e.target.value as DatabaseEngine)}
                >
                  <option value="mysql">MySQL / MariaDB</option>
                  <option value="postgres">PostgreSQL</option>
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="schema-ssl">
                  Conexão SSL/TLS
                </label>
                <select
                  id="schema-ssl"
                  className="select"
                  value={sslMode}
                  onChange={(e) => setSslMode(e.target.value as ConnectionSslMode)}
                >
                  <option value="disabled">Desativado</option>
                  <option value="prefer">Preferencial (auto)</option>
                  <option value="require">Obrigatório (verificar certificado)</option>
                </select>
              </div>
            </div>

            <div className="form-grid form-grid-host">
              <div className="field">
                <label className="field-label" htmlFor="schema-host">
                  Host / IP do servidor
                </label>
                <input
                  id="schema-host"
                  className="input mono"
                  type="text"
                  required
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="127.0.0.1 ou db.empresa.internal"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="schema-port">
                  Porta
                </label>
                <input
                  id="schema-port"
                  className="input mono tabular-nums"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={65535}
                  required
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="schema-root-user">
                  Usuário administrativo (root)
                </label>
                <input
                  id="schema-root-user"
                  className="input mono"
                  type="text"
                  required
                  value={rootUsername}
                  onChange={(e) => setRootUsername(e.target.value)}
                  placeholder={engine === 'mysql' ? 'root' : 'postgres'}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="schema-default-db">
                  Banco de manutenção <span className="field-hint">(opcional)</span>
                </label>
                <input
                  id="schema-default-db"
                  className="input mono"
                  type="text"
                  value={defaultDatabase}
                  onChange={(e) => setDefaultDatabase(e.target.value)}
                  placeholder={engine === 'postgres' ? 'postgres' : 'vazio'}
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="schema-root-pass">
                <span>Senha do usuário root</span>
                {isEdit && (
                  <span className="field-hint">Deixe em branco para manter a senha atual</span>
                )}
              </label>
              <div className="input-group">
                <input
                  id="schema-root-pass"
                  className="input mono"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required={!isEdit}
                  value={rootPassword}
                  onChange={(e) => setRootPassword(e.target.value)}
                  placeholder={isEdit ? '•••••••••••• (armazenada criptografada)' : 'Digite a senha root'}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-icon"
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
                </button>
              </div>
              <span className="field-hint">
                Criptografada no servidor com AES-256-GCM antes de gravar no disco.
              </span>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Salvando...' : isEdit ? 'Salvar alterações' : 'Cadastrar schema'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
