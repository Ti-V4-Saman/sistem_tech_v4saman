import { useCallback, useEffect, useState } from "react";
import { api } from "../../services/api";
import { Icons } from "../../icons/Icons";
import { TableSkeleton } from "../../components/ui/Skeleton";

const ACTION_LABELS = {
  "auth:login_google": "Acessou o sistema (Google)",
  "auth:login_development": "Acessou o sistema (Dev)",
  "auth:logout": "Saiu do sistema",
  "navigation:page_view": "Entrou na página",
  "client:create": "Cadastrou cliente",
  "client:update": "Atualizou cliente",
  "client:delete": "Removeu cliente",
  "document:create": "Criou documento",
  "document:update": "Editou documento",
  "document:archive": "Arquivou documento",
  "document:publish": "Publicou documento",
  "document_folder:create": "Criou pasta de documentos",
  "document_folder:update": "Atualizou pasta de documentos",
  "document_folder:delete": "Removeu pasta de documentos",
  "tag:create": "Criou tag de documento",
  "tag:delete": "Removeu tag de documento",
  "telephony:create": "Cadastrou linha de telefonia",
  "telephony:update": "Atualizou linha de telefonia",
  "telephony:delete": "Removeu linha de telefonia",
  "telephony:import": "Importou linhas via CSV",
  "alert:resolve": "Resolveu alerta",
  "alert_preference:update": "Atualizou preferência de alerta",
  "flow_template:create": "Criou modelo de fluxo",
  "flow_template:update": "Atualizou modelo de fluxo",
  "flow_template:execute": "Executou modelo de fluxo",
  "gt:preflight": "Validou pré-voo GT",
  "gt:job": "Disparou automação GT",
  "incident:create": "Registrou incidente",
  "notification:create": "Criou notificação",
  "notification:mark_read": "Marcou notificação como lida",
  "notification:mark_all_read": "Marcou todas notificações como lidas",
  "credential:create": "Cadastrou credencial de cliente",
  "credential:reveal_secret": "Revelou credencial de cliente",
  "user:create": "Cadastrou usuário",
  "user:update": "Atualizou usuário",
  "user:block": "Bloqueou usuário",
  "user:unblock": "Desbloqueou usuário",
  "settings:update": "Atualizou configurações",
};

const CATEGORIES = [
  { id: "all", label: "Todos" },
  { id: "navigation", label: "Navegação" },
  { id: "auth", label: "Acessos" },
  { id: "changes", label: "Alterações" },
];

function formatActionLabel(entityType, action) {
  const composite = `${entityType}:${action}`;
  if (ACTION_LABELS[composite]) return ACTION_LABELS[composite];
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  const cleanAction = String(action || "").replace(/_/g, " ");
  const cleanEntity = String(entityType || "").replace(/_/g, " ");
  return cleanEntity ? `${cleanAction} (${cleanEntity})` : cleanAction || "Ação registrada";
}

function formatDateTime(iso) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "medium",
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export default function PageAudit() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 260);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getAuditLogs({
        limit: 200,
        category,
        search: debouncedSearch,
      });
      setLogs(data);
    } catch (err) {
      setError(err?.message || "Não foi possível carregar a trilha de auditoria.");
    } finally {
      setLoading(false);
    }
  }, [category, debouncedSearch]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="audit-page">
      <header className="audit-page__header">
        <div>
          <span className="audit-page__eyebrow">Administração</span>
          <h1 className="audit-page__title">Trilha de Auditoria</h1>
          <p className="audit-page__subtitle">
            Registro de acessos, navegação de páginas e alterações realizadas no TechOps. Atividades do Cofre não são exibidas nesta visão.
          </p>
        </div>
        <div className="audit-page__actions">
          <button
            type="button"
            className="btn btn--outline"
            onClick={() => void loadLogs()}
            disabled={loading}
          >
            <Icons.Refresh />
            <span>Atualizar</span>
          </button>
        </div>
      </header>

      <div className="audit-toolbar">
        <label className="audit-search">
          <Icons.Search />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por operador, ação ou página..."
            aria-label="Buscar na auditoria"
          />
        </label>

        <div className="audit-filters" role="group" aria-label="Filtrar por tipo de evento">
          {CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`audit-pill ${category === item.id ? "is-active" : ""}`}
              onClick={() => setCategory(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={8} columns={5} />
      ) : error ? (
        <div className="audit-state audit-state--error" role="alert">
          <span className="audit-state__icon">
            <Icons.AlertTriangle />
          </span>
          <h2>Erro ao carregar auditoria</h2>
          <p>{error}</p>
          <button type="button" className="btn btn--outline" onClick={() => void loadLogs()}>
            Tentar novamente
          </button>
        </div>
      ) : logs.length === 0 ? (
        <div className="audit-state">
          <span className="audit-state__icon">
            <Icons.Activity />
          </span>
          <h2>Nenhuma atividade encontrada</h2>
          <p>
            {debouncedSearch || category !== "all"
              ? "Nenhum registro corresponde aos filtros aplicados."
              : "Assim que houver acessos, navegações ou alterações no TechOps, cada evento aparecerá aqui."}
          </p>
        </div>
      ) : (
        <>
          <div className="table-wrap audit-desktop-table">
            <table className="audit-table">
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
                    <td className="audit-cell-mono tabular-nums">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="audit-cell-action">
                      {formatActionLabel(log.entityType, log.action)}
                    </td>
                    <td className="audit-cell-mono">
                      {log.targetLabel}
                    </td>
                    <td className="audit-cell-actor">
                      <strong>{log.actorName}</strong>
                      <span>{log.actorEmail}</span>
                    </td>
                    <td>
                      <span className={`badge ${log.status === "success" ? "badge--success" : "badge--danger"}`}>
                        {log.status === "success" ? "Sucesso" : "Falha"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="audit-mobile-list">
            {logs.map((log) => (
              <article key={log.id} className="audit-mobile-card">
                <div className="audit-mobile-card__top">
                  <strong>{formatActionLabel(log.entityType, log.action)}</strong>
                  <span className={`badge ${log.status === "success" ? "badge--success" : "badge--danger"}`}>
                    {log.status === "success" ? "Sucesso" : "Falha"}
                  </span>
                </div>
                <p className="audit-cell-mono">{log.targetLabel}</p>
                <p className="audit-mobile-card__meta tabular-nums">
                  {formatDateTime(log.createdAt)} • {log.actorName} ({log.actorEmail})
                </p>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
