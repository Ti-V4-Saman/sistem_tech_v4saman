import { useCallback, useEffect, useState } from "react";
import { api } from "../../services/api";
import { Icons } from "../../icons/Icons";
import { feedback } from "../../components/ui/FeedbackProvider";
import { CardGridSkeleton } from "../../components/ui/Skeleton";

const TOTAL_SLOTS = 36;

const STATUS_META = {
  online: { label: "Online", cls: "badge--success", dot: "srv-dot--online" },
  warning: { label: "Atenção", cls: "badge--warning", dot: "srv-dot--warning" },
  critical: { label: "Crítico", cls: "badge--danger", dot: "srv-dot--critical" },
  offline: { label: "Offline / Sem dados", cls: "badge--danger", dot: "srv-dot--offline" },
  paused: { label: "Pausado", cls: "badge--default", dot: "srv-dot--paused" },
  unknown: { label: "Aguardando coleta", cls: "badge--default", dot: "srv-dot--paused" },
};

const INCIDENT_TYPE_LABELS = {
  offline: "Servidor Offline / Sem dados",
  disk: "Disco Crítico",
  cpu: "CPU Saturada",
  memory: "Memória Crítica",
  docker: "Containers Docker em falha",
};

function formatDateTime(iso) {
  if (!iso) return "Nunca verificado";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

function formatUptime(seconds) {
  if (seconds === null || seconds === undefined) return "—";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  if (days > 0) return `${days}d ${hours}h`;
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${mins}m`;
}

function buildSquareTooltip(item) {
  if (!item) return "Sem coleta neste intervalo";
  const when = formatDateTime(item.checkedAt);
  const label = STATUS_META[item.status]?.label || item.status;
  if (item.status === "offline") {
    return `${when} — ${label}${item.error ? ` (${item.error})` : ""}`;
  }
  const parts = [`${when} — ${label}`];
  if (item.cpu !== null) parts.push(`CPU ${item.cpu.toFixed(1)}%`);
  if (item.memory !== null) parts.push(`RAM ${item.memory.toFixed(1)}%`);
  if (item.disk !== null) parts.push(`Disco ${item.disk.toFixed(1)}%`);
  if (item.latencyMs !== null) parts.push(`${item.latencyMs}ms`);
  return parts.join(" | ");
}

function metricTone(value, warnAt = 80, critAt = 92) {
  if (value === null || value === undefined) return "neutral";
  if (value >= critAt) return "critical";
  if (value >= warnAt) return "warning";
  return "ok";
}

function computeServerUptime(history = []) {
  if (!history.length) return null;
  const healthy = history.filter((item) => item.status === "online" || item.status === "warning").length;
  return Number(((healthy / history.length) * 100).toFixed(1));
}

function ResourceBar({ label, value, sublabel, warnAt = 80, critAt = 92, compact = false }) {
  const tone = metricTone(value, warnAt, critAt);
  const pct = value !== null && value !== undefined ? Math.max(0, Math.min(100, value)) : 0;
  return (
    <div className={`srv-res ${compact ? "srv-res--compact" : ""}`}>
      <div className="srv-res__head">
        <span className="srv-res__label">{label}</span>
        <span className={`srv-res__val srv-res__val--${tone} tabular-nums`}>
          {value !== null && value !== undefined ? `${value.toFixed(1)}%` : "N/D"}
          {sublabel && <small>{sublabel}</small>}
        </span>
      </div>
      <div className="srv-res__track" aria-hidden="true">
        <span className={`srv-res__fill srv-res__fill--${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function ServerFormModal({ serverToEdit, onClose, onSaved }) {
  const isEdit = Boolean(serverToEdit);
  const [name, setName] = useState(serverToEdit?.name || "");
  const [dropletId, setDropletId] = useState(serverToEdit?.dropletId || "");
  const [host, setHost] = useState(serverToEdit?.host || "");
  const [sshPort, setSshPort] = useState(String(serverToEdit?.sshPort || 22));
  const [sshUser, setSshUser] = useState(serverToEdit?.sshUser || "root");
  const [authType, setAuthType] = useState(serverToEdit?.authType || "password");
  const [secret, setSecret] = useState("");
  const [isEnabled, setIsEnabled] = useState(serverToEdit ? serverToEdit.isEnabled : true);
  const [checkDocker, setCheckDocker] = useState(serverToEdit ? serverToEdit.checkDocker : true);
  const [notes, setNotes] = useState(serverToEdit?.notes || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        dropletId: dropletId.trim(),
        host: host.trim(),
        sshPort: Number(sshPort) || 22,
        sshUser: sshUser.trim() || "root",
        authType,
        isEnabled,
        checkDocker,
        notes: notes.trim(),
      };
      if (secret.trim()) payload.secret = secret;

      if (isEdit) {
        await api.updateMonitoredServer(serverToEdit.id, payload);
        feedback.success(`Servidor "${payload.name}" atualizado.`);
      } else {
        await api.createMonitoredServer(payload);
        feedback.success(`Servidor "${payload.name}" adicionado ao monitoramento.`);
      }
      onSaved();
    } catch (err) {
      feedback.error(err?.message || "Não foi possível salvar o servidor.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="srv-modal-overlay" onMouseDown={onClose}>
      <div
        className="srv-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="srv-modal-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="srv-modal__header">
          <div>
            <h2 id="srv-modal-title">{isEdit ? "Editar servidor" : "Adicionar servidor / Droplet"}</h2>
            <p>Credenciais SSH são criptografadas com AES-256-GCM antes de serem salvas.</p>
          </div>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Fechar">
            <Icons.X />
          </button>
        </div>

        <form className="srv-modal__body" onSubmit={handleSubmit}>
          <div className="srv-form-grid">
            <label className="srv-field">
              <span>Nome do servidor *</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: n8noperacao, Mysql, v4chat"
              />
            </label>
            <label className="srv-field">
              <span>Droplet ID (opcional)</span>
              <input
                type="text"
                value={dropletId}
                onChange={(e) => setDropletId(e.target.value)}
                placeholder="Ex.: 486850801"
              />
            </label>
          </div>

          <div className="srv-form-grid srv-form-grid--host">
            <label className="srv-field">
              <span>IP ou Hostname *</span>
              <input
                type="text"
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="Ex.: 143.244.145.29"
              />
            </label>
            <label className="srv-field">
              <span>Porta SSH</span>
              <input
                type="number"
                min={1}
                max={65535}
                value={sshPort}
                onChange={(e) => setSshPort(e.target.value)}
              />
            </label>
          </div>

          <div className="srv-form-grid">
            <label className="srv-field">
              <span>Usuário SSH *</span>
              <input
                type="text"
                required
                value={sshUser}
                onChange={(e) => setSshUser(e.target.value)}
                placeholder="root"
              />
            </label>
            <label className="srv-field">
              <span>Autenticação SSH</span>
              <select value={authType} onChange={(e) => setAuthType(e.target.value)}>
                <option value="password">Senha SSH</option>
                <option value="private_key">Chave privada SSH (PEM / OpenSSH)</option>
              </select>
            </label>
          </div>

          <label className="srv-field">
            <span>
              {authType === "private_key" ? "Chave privada SSH" : "Senha SSH"}{" "}
              {isEdit ? "(deixe em branco para manter a atual)" : "*"}
            </span>
            {authType === "private_key" ? (
              <textarea
                rows={4}
                required={!isEdit}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
              />
            ) : (
              <input
                type="password"
                required={!isEdit}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder={isEdit ? "•••••••• (salva criptografada)" : "Informe a senha SSH"}
                autoComplete="new-password"
              />
            )}
          </label>

          <label className="srv-field">
            <span>Observações (opcional)</span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Produção n8n operação / cliente principal"
            />
          </label>

          <div className="srv-checkbox-row">
            <label className="srv-checkbox">
              <input type="checkbox" checked={isEnabled} onChange={(e) => setIsEnabled(e.target.checked)} />
              <span>Monitoramento ativo</span>
            </label>
            <label className="srv-checkbox">
              <input type="checkbox" checked={checkDocker} onChange={(e) => setCheckDocker(e.target.checked)} />
              <span>Verificar saúde de containers Docker</span>
            </label>
          </div>

          <div className="srv-modal__footer">
            <button type="button" className="btn btn--outline" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Salvando..." : isEdit ? "Salvar alterações" : "Adicionar servidor"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function PageServerMonitor() {
  const [tab, setTab] = useState("status");
  const [viewMode, setViewMode] = useState(() => localStorage.getItem("techhub.serverView") || "list");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkingServerId, setCheckingServerId] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingServer, setEditingServer] = useState(null);

  // Estado da aba Configurações
  const [cfgForm, setCfgForm] = useState(null);
  const [webhookInput, setWebhookInput] = useState("");
  const [savingCfg, setSavingCfg] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);

  const loadOverview = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await api.getServerMonitorOverview();
      setData(res);
      setCfgForm(res.settings);
    } catch (err) {
      setError(err?.message || "Não foi possível carregar o monitoramento de servidores.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    const timer = window.setInterval(() => void loadOverview({ silent: true }), 45_000);
    return () => window.clearInterval(timer);
  }, [loadOverview]);

  async function handleToggleGlobalMonitoring() {
    if (!data?.settings) return;
    const next = !data.settings.monitoringEnabled;
    try {
      const updated = await api.updateServerMonitorSettings({ monitoringEnabled: next });
      setData((prev) => (prev ? { ...prev, settings: updated } : prev));
      setCfgForm(updated);
      feedback.success(next ? "Monitoramento global ativado." : "Monitoramento global pausado.");
    } catch (err) {
      feedback.error(err?.message || "Erro ao alterar o monitoramento global.");
    }
  }

  async function handleCheckNow(serverId = null) {
    if (serverId) setCheckingServerId(serverId);
    else setCheckingAll(true);
    try {
      const res = await api.checkServersNow(serverId);
      if (res?.skipped) {
        feedback.warning("Já existe uma verificação em andamento. Aguarde alguns segundos.");
      } else if (res?.background) {
        feedback.info("Verificação de todos os servidores iniciada em segundo plano. A tela será atualizada automaticamente.");
        window.setTimeout(() => void loadOverview({ silent: true }), 4000);
        window.setTimeout(() => void loadOverview({ silent: true }), 11000);
      } else {
        feedback.success("Servidor verificado agora.");
      }
      if (!res?.background) {
        await loadOverview({ silent: true });
      }
    } catch (err) {
      feedback.error(err?.message || "Falha ao executar verificação.");
    } finally {
      setCheckingAll(false);
      setCheckingServerId(null);
    }
  }

  async function handleToggleServer(server) {
    try {
      await api.updateMonitoredServer(server.id, { isEnabled: !server.isEnabled });
      feedback.success(
        !server.isEnabled
          ? `Monitoramento de "${server.name}" ativado.`
          : `Monitoramento de "${server.name}" pausado.`
      );
      await loadOverview({ silent: true });
    } catch (err) {
      feedback.error(err?.message || "Erro ao alterar status do servidor.");
    }
  }

  async function handleDeleteServer(server) {
    const ok = await feedback.confirm({
      title: "Remover servidor",
      message: `Remover "${server.name}" (${server.host}) e todo o histórico de checagens dele?`,
      confirmLabel: "Remover",
    });
    if (!ok) return;
    try {
      await api.deleteMonitoredServer(server.id);
      feedback.success(`Servidor "${server.name}" removido.`);
      await loadOverview({ silent: true });
    } catch (err) {
      feedback.error(err?.message || "Erro ao remover servidor.");
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    if (!cfgForm) return;
    setSavingCfg(true);
    try {
      const payload = { ...cfgForm };
      if (webhookInput.trim()) payload.gchatWebhook = webhookInput.trim();
      const updated = await api.updateServerMonitorSettings(payload);
      setData((prev) => (prev ? { ...prev, settings: updated } : prev));
      setCfgForm(updated);
      setWebhookInput("");
      feedback.success("Configurações de monitoramento salvas.");
    } catch (err) {
      feedback.error(err?.message || "Erro ao salvar configurações.");
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleTestWebhook() {
    setTestingWebhook(true);
    try {
      await api.testServerMonitorWebhook();
      feedback.success("Mensagem de teste enviada para o Google Chat.");
    } catch (err) {
      feedback.error(err?.message || "Falha ao testar o webhook do Google Chat.");
    } finally {
      setTestingWebhook(false);
    }
  }

  async function handleResolveIncident(incident) {
    try {
      await api.resolveServerIncident(incident.id);
      feedback.success("Incidente marcado como resolvido.");
      await loadOverview({ silent: true });
    } catch (err) {
      feedback.error(err?.message || "Erro ao resolver incidente.");
    }
  }

  const servers = data?.servers || [];
  const summary = data?.summary || { total: 0, active: 0, online: 0, warning: 0, critical: 0, openIncidents: 0, uptime24h: null };
  const incidents = data?.incidents || [];
  const settings = data?.settings;

  const filteredServers = servers.filter((srv) => {
    if (statusFilter === "online" && srv.status !== "online") return false;
    if (statusFilter === "problem" && !["warning", "critical", "offline"].includes(srv.status)) return false;
    if (statusFilter === "paused" && srv.isEnabled) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        srv.name.toLowerCase().includes(q) ||
        srv.host.toLowerCase().includes(q) ||
        (srv.notes || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="srv-page">
      <header className="srv-header">
        <div>
          <span className="srv-header__eyebrow">Administração</span>
          <h1 className="srv-header__title">Monitoramento de Servidores</h1>
          <p className="srv-header__subtitle">
            Saúde em tempo real dos droplets via SSH com histórico visual, detecção de offline/sem dados e alertas anti-pico no Google Chat.
          </p>
        </div>

        <div className="srv-header__actions">
          {settings && (
            <button
              type="button"
              className={`srv-global-toggle ${settings.monitoringEnabled ? "is-on" : "is-off"}`}
              onClick={() => void handleToggleGlobalMonitoring()}
              title="Ativar ou pausar o monitoramento automático global"
            >
              <span className="srv-global-toggle__dot" />
              <span>{settings.monitoringEnabled ? "Monitoramento ativo" : "Monitoramento pausado"}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn--outline"
            onClick={() => void handleCheckNow(null)}
            disabled={checkingAll || loading}
          >
            <Icons.Refresh />
            <span>{checkingAll ? "Verificando..." : "Verificar agora"}</span>
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setEditingServer(null);
              setModalOpen(true);
            }}
          >
            <Icons.Plus />
            <span>Novo servidor</span>
          </button>
        </div>
      </header>

      <div className="srv-tabs" role="tablist" aria-label="Seções de monitoramento">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "status"}
          className={`srv-tab ${tab === "status" ? "is-active" : ""}`}
          onClick={() => setTab("status")}
        >
          <Icons.Activity />
          <span>Status dos Servidores</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "incidents"}
          className={`srv-tab ${tab === "incidents" ? "is-active" : ""}`}
          onClick={() => setTab("incidents")}
        >
          <Icons.AlertTriangle />
          <span>Incidentes</span>
          {summary.openIncidents > 0 && <span className="srv-tab__badge">{summary.openIncidents}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "settings"}
          className={`srv-tab ${tab === "settings" ? "is-active" : ""}`}
          onClick={() => setTab("settings")}
        >
          <Icons.Settings />
          <span>Configurações</span>
        </button>
      </div>

      {loading ? (
        <CardGridSkeleton count={6} />
      ) : error ? (
        <div className="audit-state audit-state--error" role="alert">
          <span className="audit-state__icon"><Icons.AlertTriangle /></span>
          <h2>Erro ao carregar monitoramento</h2>
          <p>{error}</p>
          <button type="button" className="btn btn--outline" onClick={() => void loadOverview()}>
            Tentar novamente
          </button>
        </div>
      ) : tab === "status" ? (
        <>
          <section className="srv-strip" aria-label="Resumo operacional dos servidores">
            <div className="srv-strip__item">
              <span>Servidores ativos</span>
              <strong className="tabular-nums">{summary.active} / {summary.total}</strong>
            </div>
            <div className="srv-strip__item srv-strip__item--online">
              <span>Online</span>
              <strong className="tabular-nums">{summary.online}</strong>
            </div>
            <div className="srv-strip__item srv-strip__item--warning">
              <span>Em atenção</span>
              <strong className="tabular-nums">{summary.warning}</strong>
            </div>
            <div className="srv-strip__item srv-strip__item--danger">
              <span>Crítico / Offline</span>
              <strong className="tabular-nums">{summary.critical}</strong>
            </div>
            <div className="srv-strip__item">
              <span>Uptime recente</span>
              <strong className="tabular-nums">
                {summary.uptime24h !== null ? `${summary.uptime24h.toFixed(1)}%` : "—"}
              </strong>
            </div>
          </section>

          <div className="srv-toolbar">
            <label className="audit-search">
              <Icons.Search />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar servidor por nome, IP ou observação..."
              />
            </label>

            <div className="srv-toolbar__right">
              <div className="audit-filters">
                <button
                  type="button"
                  className={`audit-pill ${statusFilter === "all" ? "is-active" : ""}`}
                  onClick={() => setStatusFilter("all")}
                >
                  Todos ({servers.length})
                </button>
                <button
                  type="button"
                  className={`audit-pill ${statusFilter === "online" ? "is-active" : ""}`}
                  onClick={() => setStatusFilter("online")}
                >
                  Online ({summary.online})
                </button>
                <button
                  type="button"
                  className={`audit-pill ${statusFilter === "problem" ? "is-active" : ""}`}
                  onClick={() => setStatusFilter("problem")}
                >
                  Com alerta ({summary.warning + summary.critical})
                </button>
                <button
                  type="button"
                  className={`audit-pill ${statusFilter === "paused" ? "is-active" : ""}`}
                  onClick={() => setStatusFilter("paused")}
                >
                  Pausados ({summary.paused || 0})
                </button>
              </div>

              <div className="srv-view-switch" role="group" aria-label="Formato de visualização">
                <button
                  type="button"
                  className={`srv-view-btn ${viewMode === "list" ? "is-active" : ""}`}
                  onClick={() => {
                    setViewMode("list");
                    localStorage.setItem("techhub.serverView", "list");
                  }}
                  title="Visualização em lista (Status Page)"
                >
                  Lista
                </button>
                <button
                  type="button"
                  className={`srv-view-btn ${viewMode === "cards" ? "is-active" : ""}`}
                  onClick={() => {
                    setViewMode("cards");
                    localStorage.setItem("techhub.serverView", "cards");
                  }}
                  title="Visualização em cards"
                >
                  Cards
                </button>
              </div>
            </div>
          </div>

          {filteredServers.length === 0 ? (
            <div className="audit-state">
              <span className="audit-state__icon"><Icons.Database /></span>
              <h2>{servers.length === 0 ? "Nenhum servidor cadastrado" : "Nenhum servidor encontrado"}</h2>
              <p>
                {servers.length === 0
                  ? "Adicione seus droplets para acompanhar a disponibilidade em tempo real com histórico em quadradinhos e alertas no Google Chat."
                  : "Ajuste a busca ou o filtro para visualizar os servidores."}
              </p>
              {servers.length === 0 && (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => {
                    setEditingServer(null);
                    setModalOpen(true);
                  }}
                >
                  <Icons.Plus />
                  <span>Adicionar primeiro servidor</span>
                </button>
              )}
            </div>
          ) : viewMode === "list" ? (
            <div className="srv-list">
              {filteredServers.map((srv) => {
                const meta = STATUS_META[srv.status] || STATUS_META.unknown;
                const paddedHistory = [
                  ...Array.from({ length: Math.max(0, TOTAL_SLOTS - srv.history.length) }, () => null),
                  ...srv.history.slice(-TOTAL_SLOTS),
                ];
                const isCheckingThis = checkingServerId === srv.id;
                const uptimePct = computeServerUptime(srv.history);

                return (
                  <article key={srv.id} className={`srv-row srv-row--${srv.status}`}>
                    <div className="srv-row__ident">
                      <span className={`srv-dot ${meta.dot}`} />
                      <div className="srv-row__names">
                        <div className="srv-row__title-line">
                          <h3>{srv.name}</h3>
                          <span className={`badge ${meta.cls}`}>{meta.label}</span>
                          {srv.checkDocker && srv.metrics.dockerRunning !== null && (
                            <span className={`srv-docker-tag ${srv.metrics.dockerUnhealthy > 0 ? "is-bad" : ""}`}>
                              Docker {srv.metrics.dockerRunning}
                              {srv.metrics.dockerUnhealthy > 0 ? ` (${srv.metrics.dockerUnhealthy} falha)` : ""}
                            </span>
                          )}
                        </div>
                        <div className="srv-row__meta">
                          <span className="srv-card__host">{srv.host}</span>
                          <span>•</span>
                          <span className="tabular-nums">Uptime {formatUptime(srv.metrics.uptimeSeconds)}</span>
                          {srv.metrics.latencyMs !== null && (
                            <>
                              <span>•</span>
                              <span className="tabular-nums">{srv.metrics.latencyMs} ms</span>
                            </>
                          )}
                        </div>
                        {srv.lastError && srv.isEnabled && (
                          <div className="srv-row__error" role="alert">
                            <Icons.AlertTriangle />
                            <span>{srv.lastError}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="srv-row__history">
                      <div className="srv-squares srv-squares--clean" role="img" aria-label={`Histórico de ${srv.name}`}>
                        {paddedHistory.map((item, idx) => (
                          <span
                            key={idx}
                            className={`srv-sq srv-sq--${item ? item.status : "empty"}`}
                            title={buildSquareTooltip(item)}
                          />
                        ))}
                      </div>
                      <div className="srv-row__history-foot">
                        <span className="tabular-nums">
                          {uptimePct !== null ? `${uptimePct.toFixed(1)}% uptime` : "Sem histórico"}
                        </span>
                        <span className="tabular-nums">{formatDateTime(srv.lastCheckedAt)}</span>
                      </div>
                    </div>

                    <div className="srv-row__metrics">
                      <ResourceBar
                        label="CPU"
                        value={srv.metrics.cpu}
                        warnAt={80}
                        critAt={settings?.cpuCriticalPercent || 95}
                        compact
                      />
                      <ResourceBar
                        label="RAM"
                        value={srv.metrics.memory}
                        sublabel={srv.metrics.memoryTotalGb !== null ? `${srv.metrics.memoryUsedGb?.toFixed(1)}/${srv.metrics.memoryTotalGb?.toFixed(1)}G` : null}
                        warnAt={80}
                        critAt={settings?.memoryCriticalPercent || 95}
                        compact
                      />
                      <ResourceBar
                        label="Disco"
                        value={srv.metrics.disk}
                        warnAt={85}
                        critAt={settings?.diskCriticalPercent || 92}
                        compact
                      />
                    </div>

                    <div className="srv-row__actions">
                      <button
                        type="button"
                        className="srv-icon-btn"
                        onClick={() => void handleCheckNow(srv.id)}
                        disabled={isCheckingThis || checkingAll}
                        title={isCheckingThis ? "Verificando..." : "Verificar agora"}
                        aria-label={`Verificar ${srv.name}`}
                      >
                        <Icons.Refresh />
                      </button>
                      <button
                        type="button"
                        className="srv-icon-btn"
                        onClick={() => void handleToggleServer(srv)}
                        title={srv.isEnabled ? "Pausar monitoramento" : "Ativar monitoramento"}
                        aria-label={srv.isEnabled ? `Pausar ${srv.name}` : `Ativar ${srv.name}`}
                      >
                        <Icons.Power />
                      </button>
                      <button
                        type="button"
                        className="srv-icon-btn"
                        onClick={() => {
                          setEditingServer(srv);
                          setModalOpen(true);
                        }}
                        title="Editar servidor"
                        aria-label={`Editar ${srv.name}`}
                      >
                        <Icons.Edit />
                      </button>
                      <button
                        type="button"
                        className="srv-icon-btn srv-icon-btn--danger"
                        onClick={() => void handleDeleteServer(srv)}
                        title="Remover servidor"
                        aria-label={`Remover ${srv.name}`}
                      >
                        <Icons.Trash />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="srv-grid">
              {filteredServers.map((srv) => {
                const meta = STATUS_META[srv.status] || STATUS_META.unknown;
                const paddedHistory = [
                  ...Array.from({ length: Math.max(0, TOTAL_SLOTS - srv.history.length) }, () => null),
                  ...srv.history.slice(-TOTAL_SLOTS),
                ];
                const isCheckingThis = checkingServerId === srv.id;
                const uptimePct = computeServerUptime(srv.history);

                return (
                  <article key={srv.id} className={`srv-card srv-card--clean srv-card--${srv.status}`}>
                    <div className="srv-card__top">
                      <div className="srv-card__ident">
                        <div className="srv-card__title-row">
                          <span className={`srv-dot ${meta.dot}`} />
                          <h3>{srv.name}</h3>
                        </div>
                        <span className="srv-card__host">{srv.host}</span>
                      </div>
                      <span className={`badge ${meta.cls}`}>{meta.label}</span>
                    </div>

                    {srv.lastError && srv.isEnabled && (
                      <div className="srv-card__error" role="alert">
                        <Icons.AlertTriangle />
                        <span>{srv.lastError}</span>
                      </div>
                    )}

                    <div className="srv-history">
                      <div className="srv-squares srv-squares--clean" role="img" aria-label={`Histórico de ${srv.name}`}>
                        {paddedHistory.map((item, idx) => (
                          <span
                            key={idx}
                            className={`srv-sq srv-sq--${item ? item.status : "empty"}`}
                            title={buildSquareTooltip(item)}
                          />
                        ))}
                      </div>
                      <div className="srv-history__head">
                        <span className="tabular-nums">
                          {uptimePct !== null ? `${uptimePct.toFixed(1)}% uptime` : "Sem histórico"}
                        </span>
                        <span className="tabular-nums">{formatDateTime(srv.lastCheckedAt)}</span>
                      </div>
                    </div>

                    <div className="srv-bars-stack">
                      <ResourceBar
                        label="CPU"
                        value={srv.metrics.cpu}
                        warnAt={80}
                        critAt={settings?.cpuCriticalPercent || 95}
                      />
                      <ResourceBar
                        label="Memória"
                        value={srv.metrics.memory}
                        sublabel={srv.metrics.memoryTotalGb !== null ? `${srv.metrics.memoryUsedGb?.toFixed(1)} / ${srv.metrics.memoryTotalGb?.toFixed(1)} GB` : null}
                        warnAt={80}
                        critAt={settings?.memoryCriticalPercent || 95}
                      />
                      <ResourceBar
                        label="Disco"
                        value={srv.metrics.disk}
                        warnAt={85}
                        critAt={settings?.diskCriticalPercent || 92}
                      />
                    </div>

                    <div className="srv-card__foot">
                      <div className="srv-card__foot-meta tabular-nums">
                        <span>{formatUptime(srv.metrics.uptimeSeconds)}</span>
                        {srv.metrics.latencyMs !== null && <span>• {srv.metrics.latencyMs}ms</span>}
                        {srv.checkDocker && srv.metrics.dockerRunning !== null && (
                          <span>• Docker {srv.metrics.dockerRunning}</span>
                        )}
                      </div>
                      <div className="srv-row__actions">
                        <button
                          type="button"
                          className="srv-icon-btn"
                          onClick={() => void handleCheckNow(srv.id)}
                          disabled={isCheckingThis || checkingAll}
                          title={isCheckingThis ? "Verificando..." : "Verificar agora"}
                          aria-label={`Verificar ${srv.name}`}
                        >
                          <Icons.Refresh />
                        </button>
                        <button
                          type="button"
                          className="srv-icon-btn"
                          onClick={() => void handleToggleServer(srv)}
                          title={srv.isEnabled ? "Pausar monitoramento" : "Ativar monitoramento"}
                          aria-label={srv.isEnabled ? `Pausar ${srv.name}` : `Ativar ${srv.name}`}
                        >
                          <Icons.Power />
                        </button>
                        <button
                          type="button"
                          className="srv-icon-btn"
                          onClick={() => {
                            setEditingServer(srv);
                            setModalOpen(true);
                          }}
                          title="Editar servidor"
                          aria-label={`Editar ${srv.name}`}
                        >
                          <Icons.Edit />
                        </button>
                        <button
                          type="button"
                          className="srv-icon-btn srv-icon-btn--danger"
                          onClick={() => void handleDeleteServer(srv)}
                          title="Remover servidor"
                          aria-label={`Remover ${srv.name}`}
                        >
                          <Icons.Trash />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : tab === "incidents" ? (
        incidents.length === 0 ? (
          <div className="audit-state">
            <span className="audit-state__icon"><Icons.CheckCircle /></span>
            <h2>Nenhum incidente registrado</h2>
            <p>Apenas falhas persistentes (offline/sem dados, disco crítico, saturação sustentada ou Docker em falha) geram incidentes aqui.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Aberto em</th>
                  <th>Servidor</th>
                  <th>Tipo</th>
                  <th>Detalhes</th>
                  <th>Google Chat</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Ação</th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((inc) => (
                  <tr key={inc.id}>
                    <td className="audit-cell-mono tabular-nums">{formatDateTime(inc.openedAt)}</td>
                    <td className="audit-cell-action">{inc.serverName}</td>
                    <td>{INCIDENT_TYPE_LABELS[inc.type] || inc.type}</td>
                    <td style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{inc.summary}</td>
                    <td>
                      <span className={`badge ${inc.notified ? "badge--success" : "badge--default"}`}>
                        {inc.notified ? "Notificado" : "Interno"}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${inc.status === "open" ? "badge--danger" : "badge--success"}`}>
                        {inc.status === "open" ? "Aberto" : "Resolvido"}
                      </span>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {inc.status === "open" ? (
                        <button
                          type="button"
                          className="btn btn--outline btn--sm"
                          onClick={() => void handleResolveIncident(inc)}
                        >
                          Resolver
                        </button>
                      ) : (
                        <span className="audit-cell-mono">{formatDateTime(inc.resolvedAt)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        cfgForm && (
          <form className="srv-settings-card" onSubmit={handleSaveSettings}>
            <div className="srv-settings-section">
              <h3>Agendamento e Regra Anti-Pico</h3>
              <p>O monitoramento só abre incidente e notifica no Google Chat quando o problema persiste por múltiplos ciclos seguidos (nunca por picos isolados).</p>

              <div className="srv-checkbox-row">
                <label className="srv-checkbox">
                  <input
                    type="checkbox"
                    checked={cfgForm.monitoringEnabled}
                    onChange={(e) => setCfgForm({ ...cfgForm, monitoringEnabled: e.target.checked })}
                  />
                  <span>Monitoramento automático ativado</span>
                </label>
                <label className="srv-checkbox">
                  <input
                    type="checkbox"
                    checked={cfgForm.notifyEnabled}
                    onChange={(e) => setCfgForm({ ...cfgForm, notifyEnabled: e.target.checked })}
                  />
                  <span>Enviar alertas de incidentes reais no Google Chat</span>
                </label>
              </div>

              <div className="srv-form-grid srv-form-grid--3">
                <label className="srv-field">
                  <span>Intervalo de coleta (minutos)</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={cfgForm.intervalMinutes}
                    onChange={(e) => setCfgForm({ ...cfgForm, intervalMinutes: Number(e.target.value) })}
                  />
                </label>
                <label className="srv-field">
                  <span>Ciclos p/ confirmar Offline / Disco</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={cfgForm.offlineThresholdCycles}
                    onChange={(e) => setCfgForm({ ...cfgForm, offlineThresholdCycles: Number(e.target.value) })}
                  />
                </label>
                <label className="srv-field">
                  <span>Ciclos p/ CPU/RAM sustentada</span>
                  <input
                    type="number"
                    min={2}
                    max={12}
                    value={cfgForm.sustainedResourceCycles}
                    onChange={(e) => setCfgForm({ ...cfgForm, sustainedResourceCycles: Number(e.target.value) })}
                  />
                </label>
              </div>

              <div className="srv-form-grid srv-form-grid--3">
                <label className="srv-field">
                  <span>Disco crítico (%)</span>
                  <input
                    type="number"
                    min={70}
                    max={99}
                    value={cfgForm.diskCriticalPercent}
                    onChange={(e) => setCfgForm({ ...cfgForm, diskCriticalPercent: Number(e.target.value) })}
                  />
                </label>
                <label className="srv-field">
                  <span>CPU saturada (%)</span>
                  <input
                    type="number"
                    min={70}
                    max={99}
                    value={cfgForm.cpuCriticalPercent}
                    onChange={(e) => setCfgForm({ ...cfgForm, cpuCriticalPercent: Number(e.target.value) })}
                  />
                </label>
                <label className="srv-field">
                  <span>Memória crítica (%)</span>
                  <input
                    type="number"
                    min={70}
                    max={99}
                    value={cfgForm.memoryCriticalPercent}
                    onChange={(e) => setCfgForm({ ...cfgForm, memoryCriticalPercent: Number(e.target.value) })}
                  />
                </label>
              </div>
            </div>

            <div className="srv-settings-section">
              <h3>Notificação no Google Chat</h3>
              <p>
                A URL do webhook é armazenada criptografada (AES-256-GCM).{" "}
                {cfgForm.hasGchatWebhook ? (
                  <strong style={{ color: "var(--success-text)" }}>Webhook configurado.</strong>
                ) : (
                  <strong style={{ color: "var(--warning-text)" }}>Nenhum webhook configurado.</strong>
                )}
              </p>

              <div className="srv-form-grid srv-form-grid--host">
                <label className="srv-field">
                  <span>URL do Webhook do Google Chat {cfgForm.hasGchatWebhook ? "(preencha para substituir)" : ""}</span>
                  <input
                    type="password"
                    value={webhookInput}
                    onChange={(e) => setWebhookInput(e.target.value)}
                    placeholder="https://chat.googleapis.com/v1/spaces/..."
                    autoComplete="off"
                  />
                </label>
                <label className="srv-field">
                  <span>ID do usuário para menção (opcional)</span>
                  <input
                    type="text"
                    value={cfgForm.gchatMentionUserId || ""}
                    onChange={(e) => setCfgForm({ ...cfgForm, gchatMentionUserId: e.target.value })}
                    placeholder="Ex.: 108350735539634849972"
                  />
                </label>
              </div>

              <div className="srv-settings-actions">
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => void handleTestWebhook()}
                  disabled={!cfgForm.hasGchatWebhook || testingWebhook}
                >
                  {testingWebhook ? "Enviando teste..." : "Testar Google Chat"}
                </button>
                <button type="submit" className="btn btn--primary" disabled={savingCfg}>
                  {savingCfg ? "Salvando..." : "Salvar configurações"}
                </button>
              </div>
            </div>
          </form>
        )
      )}

      {modalOpen && (
        <ServerFormModal
          serverToEdit={editingServer}
          onClose={() => {
            setModalOpen(false);
            setEditingServer(null);
          }}
          onSaved={() => {
            setModalOpen(false);
            setEditingServer(null);
            void loadOverview({ silent: true });
          }}
        />
      )}
    </div>
  );
}
