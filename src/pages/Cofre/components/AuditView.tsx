import { useCallback, useEffect, useState } from 'react';
import { ApiClientError, apiClient } from '../services/api-client';
import type { AuditLogDto } from '../types/api.types';
import { AlertIcon, ClockIcon, RefreshIcon } from './Icons';

const ACTION_LABELS: Record<string, string> = {
  'schema.create': 'Schema cadastrado',
  'schema.update': 'Schema atualizado',
  'schema.delete': 'Schema removido',
  'schema.test_connection': 'Teste de conexão',
  'db_user.create': 'Usuário de banco criado',
  'db_user.update': 'Usuário de banco alterado',
  'db_user.activate': 'Usuário reativado',
  'db_user.deactivate': 'Usuário inativado',
  'db_user.delete': 'Usuário excluído',
  'db_user.update_privileges': 'Permissões atualizadas',
  'vault_app.create': 'Aplicativo cadastrado',
  'vault_app.update': 'Aplicativo atualizado',
  'vault_app.delete': 'Aplicativo excluído',
  'vault_credential.create': 'Senha cadastrada no cofre',
  'vault_credential.update': 'Senha atualizada no cofre',
  'vault_credential.delete': 'Senha excluída do cofre',
  'vault_credential.reveal': 'Senha revelada/copiada',
  'api_key.create': 'Chave de API cadastrada',
  'api_key.update': 'Chave de API atualizada',
  'api_key.delete': 'Chave de API excluída',
  'api_key.reveal': 'Chave de API revelada/copiada',
};

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AuditView() {
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.listAuditLogs(100);
      setLogs(data);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Não foi possível carregar o histórico.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Trilha de Auditoria</h1>
          <p className="page-subtitle">
            Registro imutável das ações executadas nos schemas, usuários e permissões. Senhas e
            segredos nunca são registrados nos logs.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void loadLogs()}
            disabled={loading}
          >
            <RefreshIcon size={16} />
            Atualizar
          </button>
        </div>
      </header>

      {loading ? (
        <div className="data-panel" style={{ padding: '1.25rem', display: 'grid', gap: '0.75rem' }}>
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="skeleton" style={{ height: '2.9rem', width: '100%' }} />
          ))}
        </div>
      ) : error ? (
        <div className="state-box state-box-error" role="alert">
          <span className="state-icon">
            <AlertIcon size={22} />
          </span>
          <h2 className="state-title">Erro ao carregar auditoria</h2>
          <p className="state-desc">{error}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void loadLogs()}>
            Tentar novamente
          </button>
        </div>
      ) : logs.length === 0 ? (
        <div className="state-box">
          <span className="state-icon">
            <ClockIcon size={22} />
          </span>
          <h2 className="state-title">Nenhuma atividade registrada</h2>
          <p className="state-desc">
            Assim que você cadastrar schemas, testar conexões ou gerenciar usuários de banco, cada
            ação aparecerá aqui.
          </p>
        </div>
      ) : (
        <>
          <div className="data-panel desktop-only-table">
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Data / Hora</th>
                    <th>Ação</th>
                    <th>Alvo</th>
                    <th>Operador</th>
                    <th>Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td className="tabular-nums mono" style={{ fontSize: 'var(--text-xs)' }}>
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td style={{ fontWeight: 500 }}>
                        {ACTION_LABELS[log.action] ?? log.action}
                      </td>
                      <td className="mono" style={{ fontSize: 'var(--text-xs)' }}>
                        {log.targetLabel}
                      </td>
                      <td style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-secondary)' }}>
                        {log.actorEmail}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            log.status === 'success' ? 'badge-success' : 'badge-danger'
                          }`}
                        >
                          {log.status === 'success' ? 'Sucesso' : 'Falha'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mobile-card-list">
            {logs.map((log) => (
              <article key={log.id} className="mobile-row-card">
                <div className="schema-card-top">
                  <strong style={{ fontSize: 'var(--text-sm)' }}>
                    {ACTION_LABELS[log.action] ?? log.action}
                  </strong>
                  <span
                    className={`badge ${
                      log.status === 'success' ? 'badge-success' : 'badge-danger'
                    }`}
                  >
                    {log.status === 'success' ? 'Sucesso' : 'Falha'}
                  </span>
                </div>
                <p className="mono" style={{ fontSize: 'var(--text-xs)', overflowWrap: 'anywhere' }}>
                  {log.targetLabel}
                </p>
                <p className="field-hint tabular-nums">
                  {formatDateTime(log.createdAt)} • {log.actorEmail}
                </p>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
