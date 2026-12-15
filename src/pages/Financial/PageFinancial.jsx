import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../../services/api";
import { Icons } from "../../icons/Icons";
import { feedback } from "../../components/ui/FeedbackProvider";
import { CardGridSkeleton } from "../../components/ui/Skeleton";
import {
  BILLING_CYCLE_LABELS,
  CATEGORY_LABELS,
  ConfirmPaymentModal,
  PAYMENT_METHOD_LABELS,
  RechargeModal,
  TOOL_STATUS_LABELS,
  ToolFormModal,
  formatBrl,
  formatUsd,
} from "./FinancialModals";

function getCurrentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(monthKey, delta) {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(monthKey) {
  const [y, m] = String(monthKey || "").split("-").map(Number);
  if (!y || !m) return monthKey;
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1))
  );
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatShortMonth(monthKey) {
  const [y, m] = String(monthKey || "").split("-").map(Number);
  if (!y || !m) return monthKey;
  return new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1))
  );
}

function formatDateBr(iso) {
  if (!iso) return "—";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

function getDueBadge(entry) {
  if (entry.isPaid) return { label: "Pago", cls: "badge--success" };
  if (entry.status === "overdue") {
    const days = Math.abs(entry.daysUntilDue || 0);
    return { label: days > 0 ? `Atrasado ${days}d` : "Atrasado", cls: "badge--danger" };
  }
  if (entry.status === "due_soon") {
    if (entry.daysUntilDue === 0) return { label: "Vence hoje", cls: "badge--warning" };
    return { label: `Vence em ${entry.daysUntilDue}d`, cls: "badge--warning" };
  }
  return { label: "Pendente", cls: "badge--default" };
}

function exportMonthCsv(entries, recharges, month) {
  const headers = [
    "Competencia",
    "Origem",
    "Ferramenta",
    "Categoria",
    "Plano / Obs",
    "Moeda",
    "Valor Original",
    "Valor BRL",
    "Data / Vencimento",
    "Forma Pagamento",
    "Final Cartao",
    "Responsavel",
    "Status",
    "NF Recebida",
  ];
  const entryRows = entries.map((e) => [
    month,
    e.costType === "variable" ? "Assinatura (Variavel)" : "Assinatura",
    e.name,
    CATEGORY_LABELS[e.category] || e.category,
    e.planName || "",
    e.currency,
    e.isPaid && e.paidAmount !== null ? e.paidAmount : e.expectedAmount,
    e.effectiveBrl,
    e.dueDate || "",
    PAYMENT_METHOD_LABELS[e.paymentMethod] || e.paymentMethod,
    e.cardLast4 || "",
    e.responsibleName || "",
    e.isPaid ? "Pago" : e.status === "overdue" ? "Atrasado" : "Pendente",
    e.invoiceReceived ? "Sim" : "Nao",
  ]);
  const rechargeRows = (recharges || []).map((r) => [
    month,
    "Recarga / Creditos",
    r.toolName,
    CATEGORY_LABELS[r.category] || r.category,
    r.notes || "",
    r.currency,
    r.amount,
    r.amountBrl,
    r.rechargedAt || "",
    PAYMENT_METHOD_LABELS[r.paymentMethod] || r.paymentMethod,
    r.cardLast4 || "",
    r.responsibleName || "",
    "Pago",
    r.invoiceReceived ? "Sim" : "Nao",
  ]);
  const csv = [headers, ...entryRows, ...rechargeRows]
    .map((line) => line.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(";"))
    .join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `techops-financeiro-${month}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function PageFinancial() {
  const [tab, setTab] = useState("payments");
  const [month, setMonth] = useState(getCurrentMonthKey);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filtros
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");

  // Modais
  const [toolModalOpen, setToolModalOpen] = useState(false);
  const [editingTool, setEditingTool] = useState(null);
  const [confirmEntry, setConfirmEntry] = useState(null);
  const [rechargeModalOpen, setRechargeModalOpen] = useState(false);
  const [rechargeInitialToolId, setRechargeInitialToolId] = useState("");

  // Configurações
  const [cfgForm, setCfgForm] = useState(null);
  const [webhookInput, setWebhookInput] = useState("");
  const [savingCfg, setSavingCfg] = useState(false);
  const [refreshingRate, setRefreshingRate] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);

  const loadOverview = useCallback(async ({ silent = false, targetMonth = month } = {}) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await api.getFinancialOverview(targetMonth);
      setData(res);
      setCfgForm(res.settings);
    } catch (err) {
      setError(err?.message || "Não foi possível carregar o controle financeiro.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void loadOverview({ silent: Boolean(data), targetMonth: month });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const entries = useMemo(() => data?.entries || [], [data]);
  const recharges = useMemo(() => data?.recharges || [], [data]);
  const tools = useMemo(() => data?.tools || [], [data]);
  const summary = data?.summary || {
    totalExpectedBrl: 0,
    totalExpectedUsd: 0,
    totalPaidBrl: 0,
    totalPendingBrl: 0,
    totalOverdueBrl: 0,
    next7DaysBrl: 0,
    annualProjectionBrl: 0,
    totalCount: 0,
    paidCount: 0,
    pendingCount: 0,
    overdueCount: 0,
    dueSoonCount: 0,
    paidPercent: 0,
  };
  const settings = data?.settings;

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (statusFilter === "pending" && e.isPaid) return false;
      if (statusFilter === "paid" && !e.isPaid) return false;
      if (statusFilter === "overdue" && e.status !== "overdue" && e.status !== "due_soon") return false;
      if (methodFilter === "boleto" && e.paymentMethod !== "boleto") return false;
      if (methodFilter === "credit_card" && e.paymentMethod !== "credit_card") return false;
      if (methodFilter.startsWith("card:") && e.cardLast4 !== methodFilter.slice(5)) return false;
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        (e.planName || "").toLowerCase().includes(q) ||
        (e.responsibleName || "").toLowerCase().includes(q) ||
        (e.cardLast4 || "").includes(q) ||
        (CATEGORY_LABELS[e.category] || "").toLowerCase().includes(q)
      );
    });
  }, [entries, search, statusFilter, methodFilter]);

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tools;
    return tools.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.planName || "").toLowerCase().includes(q) ||
        (t.responsibleName || "").toLowerCase().includes(q) ||
        (t.cardLast4 || "").includes(q) ||
        (CATEGORY_LABELS[t.category] || "").toLowerCase().includes(q)
    );
  }, [tools, search]);

  async function handleUnconfirmPayment(entry) {
    const ok = await feedback.confirm({
      title: "Estornar confirmação",
      message: `Voltar "${entry.name}" (${month}) para Pendente?`,
      confirmLabel: "Estornar",
    });
    if (!ok) return;
    try {
      await api.unconfirmFinancialPayment({ toolId: entry.toolId, month });
      feedback.success(`Pagamento de "${entry.name}" voltou para pendente.`);
      await loadOverview({ silent: true });
    } catch (err) {
      feedback.error(err?.message || "Erro ao estornar pagamento.");
    }
  }

  async function handleDeleteTool(tool) {
    const ok = await feedback.confirm({
      title: "Excluir ferramenta",
      message: `Remover "${tool.name}" e todo o histórico mensal de pagamentos e recargas dela?`,
      confirmLabel: "Excluir",
    });
    if (!ok) return;
    try {
      await api.deleteFinancialTool(tool.id);
      feedback.success(`Ferramenta "${tool.name}" excluída.`);
      await loadOverview({ silent: true });
    } catch (err) {
      feedback.error(err?.message || "Erro ao excluir ferramenta.");
    }
  }

  async function handleDeleteRecharge(rec) {
    const ok = await feedback.confirm({
      title: "Excluir recarga",
      message: `Remover a recarga de ${formatBrl(rec.amountBrl)} em "${rec.toolName}" (${formatDateBr(rec.rechargedAt)})?`,
      confirmLabel: "Excluir",
    });
    if (!ok) return;
    try {
      await api.deleteFinancialRecharge(rec.id);
      feedback.success("Recarga removida.");
      await loadOverview({ silent: true });
    } catch (err) {
      feedback.error(err?.message || "Erro ao excluir recarga.");
    }
  }

  async function handleRefreshRate() {
    setRefreshingRate(true);
    try {
      const res = await api.refreshFinancialExchangeRate();
      feedback.success(`Cotação atualizada: US$ 1 = R$ ${Number(res.usdBrlRate).toFixed(4)}`);
      await loadOverview({ silent: true });
    } catch (err) {
      feedback.error(err?.message || "Falha ao atualizar cotação.");
    } finally {
      setRefreshingRate(false);
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    if (!cfgForm) return;
    setSavingCfg(true);
    try {
      const payload = { ...cfgForm };
      if (webhookInput.trim()) payload.gchatWebhook = webhookInput.trim();
      const updated = await api.updateFinancialSettings(payload);
      setCfgForm(updated);
      setWebhookInput("");
      feedback.success("Configurações financeiras salvas.");
      await loadOverview({ silent: true });
    } catch (err) {
      feedback.error(err?.message || "Erro ao salvar configurações.");
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleTestWebhook() {
    setTestingWebhook(true);
    try {
      await api.testFinancialWebhook();
      feedback.success("Mensagem de teste enviada ao Google Chat.");
    } catch (err) {
      feedback.error(err?.message || "Falha ao testar o webhook.");
    } finally {
      setTestingWebhook(false);
    }
  }

  async function handleSendAlertsNow() {
    setSendingAlert(true);
    try {
      const res = await api.sendFinancialAlertsNow();
      if (res?.sent) {
        feedback.success(`Alerta enviado ao Google Chat (${res.count} conta(s) em atenção).`);
      } else {
        feedback.info("Nenhuma conta vencendo ou atrasada no mês atual para alertar.");
      }
    } catch (err) {
      feedback.error(err?.message || "Erro ao disparar alerta.");
    } finally {
      setSendingAlert(false);
    }
  }

  const chartData = useMemo(
    () =>
      (data?.monthlySeries || []).map((row) => ({
        month: formatShortMonth(row.month),
        Pago: row.paidBrl,
        Previsto: row.expectedBrl,
      })),
    [data]
  );

  return (
    <div className="srv-page fin-page">
      <header className="srv-header">
        <div>
          <span className="srv-header__eyebrow">Administração</span>
          <h1 className="srv-header__title">Controle Financeiro</h1>
          <p className="srv-header__subtitle">
            Gestão de ferramentas e assinaturas em BRL/USD, baixa mensal de pagamentos, conferência por cartão e alertas no Google Chat.
          </p>
        </div>

        <div className="srv-header__actions">
          <button
            type="button"
            className="btn btn--outline"
            onClick={() => exportMonthCsv(entries, recharges, month)}
            disabled={entries.length === 0 && recharges.length === 0}
            title="Exportar fechamento do mês em CSV"
          >
            Exportar CSV
          </button>

          <button
            type="button"
            className="btn btn--outline"
            onClick={() => {
              setRechargeInitialToolId("");
              setRechargeModalOpen(true);
            }}
            disabled={tools.length === 0}
            title="Lançar recarga de créditos (ex.: Gupshup, OpenAI)"
          >
            <Icons.Plus />
            <span>Lançar recarga</span>
          </button>

          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setEditingTool(null);
              setToolModalOpen(true);
            }}
          >
            <Icons.Plus />
            <span>Nova ferramenta</span>
          </button>
        </div>
      </header>

      <div className="fin-tabs-row">
        <div className="srv-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "payments"}
            className={`srv-tab ${tab === "payments" ? "is-active" : ""}`}
            onClick={() => setTab("payments")}
          >
            <Icons.DollarSign />
            <span>Pagamentos do Mês</span>
            {summary.overdueCount + summary.dueSoonCount > 0 && (
              <span className="srv-tab-badge">{summary.overdueCount + summary.dueSoonCount}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "dashboard"}
            className={`srv-tab ${tab === "dashboard" ? "is-active" : ""}`}
            onClick={() => setTab("dashboard")}
          >
            <Icons.TrendingUp />
            <span>Dashboard</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "tools"}
            className={`srv-tab ${tab === "tools" ? "is-active" : ""}`}
            onClick={() => setTab("tools")}
          >
            <Icons.CreditCard />
            <span>Ferramentas ({tools.length})</span>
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

        {(tab === "payments" || tab === "dashboard") && (
          <div className="fin-month-nav" role="group" aria-label="Competência mensal">
            <button
              type="button"
              className="fin-month-nav__btn"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              title="Mês anterior"
              aria-label="Mês anterior"
            >
              ‹
            </button>
            <button
              type="button"
              className="fin-month-nav__label"
              onClick={() => setMonth(getCurrentMonthKey())}
              title="Voltar para o mês atual"
            >
              {formatMonthLabel(month)}
            </button>
            <button
              type="button"
              className="fin-month-nav__btn"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              title="Próximo mês"
              aria-label="Próximo mês"
            >
              ›
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <CardGridSkeleton count={5} />
      ) : error ? (
        <div className="audit-state audit-state--error" role="alert">
          <span className="audit-state__icon"><Icons.AlertTriangle /></span>
          <h2>Erro ao carregar financeiro</h2>
          <p>{error}</p>
          <button type="button" className="btn btn--outline" onClick={() => void loadOverview()}>
            Tentar novamente
          </button>
        </div>
      ) : (
        <>
          {/* FAIXA INTEGRADA DE KPIs (SEMPRE VISÍVEL EM PAGAMENTOS E DASHBOARD) */}
          {(tab === "payments" || tab === "dashboard") && (
            <section className="srv-strip fin-strip" aria-label="Resumo financeiro do mês">
              <div className="srv-strip__item">
                <span>Previsto no mês</span>
                <strong className="tabular-nums">{formatBrl(summary.totalExpectedBrl)}</strong>
                <small className="fin-strip__sub tabular-nums">
                  {summary.totalExpectedUsd > 0
                    ? `Inclui ${formatUsd(summary.totalExpectedUsd)} • USD ${Number(settings?.usdBrlRate || 5.5).toFixed(2)}`
                    : `${summary.totalCount} ${summary.totalCount === 1 ? "conta" : "contas"}`}
                </small>
              </div>
              <div className="srv-strip__item srv-strip__item--online">
                <span>Pago ({summary.paidCount}/{summary.totalCount})</span>
                <strong className="tabular-nums">{formatBrl(summary.totalPaidBrl)}</strong>
                <div className="fin-progress-track" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, summary.paidPercent)}%` }} />
                </div>
              </div>
              <div className={`srv-strip__item ${summary.overdueCount > 0 ? "srv-strip__item--danger" : "srv-strip__item--warning"}`}>
                <span>Pendente</span>
                <strong className="tabular-nums">{formatBrl(summary.totalPendingBrl)}</strong>
                <small className="fin-strip__sub tabular-nums">
                  {summary.overdueCount > 0
                    ? `${summary.overdueCount} atrasada(s) (${formatBrl(summary.totalOverdueBrl)})`
                    : `${summary.pendingCount} a vencer`}
                </small>
              </div>
              <div className="srv-strip__item">
                <span>Próximos 7 dias</span>
                <strong className="tabular-nums">{formatBrl(summary.next7DaysBrl)}</strong>
                <small className="fin-strip__sub">A pagar esta semana</small>
              </div>
              <div className="srv-strip__item">
                <span>Projeção anual</span>
                <strong className="tabular-nums">{formatBrl(summary.annualProjectionBrl)}</strong>
                <small className="fin-strip__sub">Base ferramentas ativas</small>
              </div>
            </section>
          )}

          {/* ABA 1: PAGAMENTOS DO MÊS */}
          {tab === "payments" && (
            <>
              {(summary.overdueCount > 0 || summary.dueSoonCount > 0) && (
                <div className={`fin-alert-banner ${summary.overdueCount > 0 ? "is-danger" : "is-warning"}`}>
                  <div className="fin-alert-banner__text">
                    <Icons.AlertTriangle />
                    <span>
                      {summary.overdueCount > 0 && (
                        <><strong>{summary.overdueCount} conta(s) atrasada(s)</strong> ({formatBrl(summary.totalOverdueBrl)})</>
                      )}
                      {summary.overdueCount > 0 && summary.dueSoonCount > 0 ? " e " : ""}
                      {summary.dueSoonCount > 0 && (
                        <><strong>{summary.dueSoonCount} conta(s) vencendo</strong> nos próximos {settings?.alertDaysBefore || 3} dias</>
                      )}
                      {" — confirme os pagamentos ou revise os boletos."}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    onClick={() => setStatusFilter(statusFilter === "overdue" ? "all" : "overdue")}
                  >
                    {statusFilter === "overdue" ? "Mostrar todas" : "Ver em atenção"}
                  </button>
                </div>
              )}

              <div className="srv-toolbar">
                <label className="audit-search">
                  <Icons.Search />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar ferramenta, plano, responsável ou final do cartão..."
                  />
                </label>

                <div className="srv-toolbar__right">
                  <div className="audit-filters">
                    <button
                      type="button"
                      className={`audit-pill ${statusFilter === "all" ? "is-active" : ""}`}
                      onClick={() => setStatusFilter("all")}
                    >
                      Todos ({entries.length})
                    </button>
                    <button
                      type="button"
                      className={`audit-pill ${statusFilter === "pending" ? "is-active" : ""}`}
                      onClick={() => setStatusFilter("pending")}
                    >
                      Pendentes ({summary.pendingCount})
                    </button>
                    <button
                      type="button"
                      className={`audit-pill ${statusFilter === "overdue" ? "is-active" : ""}`}
                      onClick={() => setStatusFilter("overdue")}
                    >
                      Em alerta ({summary.overdueCount + summary.dueSoonCount})
                    </button>
                    <button
                      type="button"
                      className={`audit-pill ${statusFilter === "paid" ? "is-active" : ""}`}
                      onClick={() => setStatusFilter("paid")}
                    >
                      Pagos ({summary.paidCount})
                    </button>
                  </div>

                  <select
                    className="fin-select-sm"
                    value={methodFilter}
                    onChange={(e) => setMethodFilter(e.target.value)}
                    aria-label="Filtrar por forma de pagamento"
                  >
                    <option value="all">Todas formas</option>
                    <option value="credit_card">Todos cartões</option>
                    <option value="boleto">Boleto</option>
                    {(data?.byPaymentMethod || [])
                      .filter((m) => m.paymentMethod === "credit_card" && m.cardLast4)
                      .map((m) => (
                        <option key={m.key} value={`card:${m.cardLast4}`}>
                          {m.label}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {filteredEntries.length === 0 ? (
                <div className="audit-state">
                  <span className="audit-state__icon"><Icons.DollarSign /></span>
                  <h2>{entries.length === 0 ? "Nenhuma ferramenta cadastrada" : "Nenhuma conta encontrada"}</h2>
                  <p>
                    {entries.length === 0
                      ? "Cadastre suas ferramentas e assinaturas para acompanhar vencimentos, conversão do dólar e baixa mensal."
                      : "Ajuste a busca ou os filtros para ver as contas deste mês."}
                  </p>
                  {entries.length === 0 && (
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => {
                        setEditingTool(null);
                        setToolModalOpen(true);
                      }}
                    >
                      <Icons.Plus />
                      <span>Cadastrar primeira ferramenta</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="audit-table fin-table">
                    <thead>
                      <tr>
                        <th>Ferramenta / Plano</th>
                        <th>Vencimento</th>
                        <th>Pagamento</th>
                        <th>Responsável</th>
                        <th>Valor</th>
                        <th>Status</th>
                        <th style={{ textAlign: "right" }}>Ação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEntries.map((entry) => {
                        const badge = getDueBadge(entry);
                        const toolObj = tools.find((t) => t.id === entry.toolId);
                        return (
                          <tr key={entry.toolId}>
                            <td>
                              <div className="fin-cell-tool">
                                <strong>{entry.name}</strong>
                                <span className="fin-cell-sub">
                                  {CATEGORY_LABELS[entry.category] || entry.category}
                                  {entry.planName ? ` • ${entry.planName}` : ""}
                                  {entry.costType === "variable" ? " • Variável" : ""}
                                </span>
                              </div>
                            </td>
                            <td className="tabular-nums">
                              <div className="fin-cell-tool">
                                <strong>{formatDateBr(entry.dueDate)}</strong>
                                {entry.isPaid && entry.paidAt && (
                                  <span className="fin-cell-sub">Pago em {formatDateBr(entry.paidAt)}</span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div className="fin-cell-tool">
                                <span>
                                  {entry.paymentMethod === "credit_card"
                                    ? `Cartão${entry.cardLast4 ? ` •••• ${entry.cardLast4}` : ""}`
                                    : PAYMENT_METHOD_LABELS[entry.paymentMethod] || entry.paymentMethod}
                                </span>
                                {entry.cardLabel && <span className="fin-cell-sub">{entry.cardLabel}</span>}
                              </div>
                            </td>
                            <td>
                              <div className="fin-cell-tool">
                                <span>{entry.responsibleName || "—"}</span>
                                {entry.responsibleGchatId && (
                                  <span className="fin-cell-sub">GChat vinculado</span>
                                )}
                              </div>
                            </td>
                            <td className="tabular-nums">
                              <div className="fin-cell-tool">
                                <strong>{formatBrl(entry.effectiveBrl)}</strong>
                                {entry.currency === "USD" && (
                                  <span className="fin-cell-sub">
                                    {formatUsd(entry.isPaid && entry.paidAmount !== null ? entry.paidAmount : entry.expectedAmount)}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div className="fin-status-col">
                                <span className={`badge ${badge.cls}`}>{badge.label}</span>
                                {entry.invoiceReceived && (
                                  <span className="fin-nf-tag" title="Nota Fiscal recebida">NF ok</span>
                                )}
                              </div>
                            </td>
                            <td style={{ textAlign: "right" }}>
                              <div className="fin-row-actions">
                                {entry.isPaid ? (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn--outline btn--sm"
                                      onClick={() => setConfirmEntry(entry)}
                                      title="Editar valor pago ou NF"
                                    >
                                      Editar
                                    </button>
                                    <button
                                      type="button"
                                      className="srv-icon-btn srv-icon-btn--danger"
                                      onClick={() => void handleUnconfirmPayment(entry)}
                                      title="Estornar para pendente"
                                      aria-label={`Estornar ${entry.name}`}
                                    >
                                      <Icons.X />
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn--primary btn--sm"
                                    onClick={() => setConfirmEntry(entry)}
                                  >
                                    Confirmar
                                  </button>
                                )}
                                {toolObj && (
                                  <button
                                    type="button"
                                    className="srv-icon-btn"
                                    onClick={() => {
                                      setEditingTool(toolObj);
                                      setToolModalOpen(true);
                                    }}
                                    title="Editar cadastro da ferramenta"
                                    aria-label={`Editar ${entry.name}`}
                                  >
                                    <Icons.Edit />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* SEÇÃO DE RECARGAS & CRÉDITOS DO MÊS (GUPSHUP, APIs PRÉ-PAGAS) */}
              {(recharges.length > 0 || tools.some((t) => t.billingCycle === "prepaid")) && (
                <section className="fin-panel" style={{ marginTop: 4 }}>
                  <div className="fin-tabs-row">
                    <div className="fin-panel__head">
                      <h3>Recargas &amp; Créditos em {formatMonthLabel(month)}</h3>
                      <p>
                        Lançamentos avulsos de crédito pré-pago (ex.: Gupshup, APIs) — somados automaticamente no total pago e na conferência de cartão.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => {
                        setRechargeInitialToolId("");
                        setRechargeModalOpen(true);
                      }}
                    >
                      <Icons.Plus />
                      <span>Nova recarga</span>
                    </button>
                  </div>

                  {recharges.length === 0 ? (
                    <p className="fin-empty-muted">
                      Nenhuma recarga lançada em {formatMonthLabel(month)}. Clique em &ldquo;Nova recarga&rdquo; quando adicionar créditos.
                    </p>
                  ) : (
                    <div className="table-wrap">
                      <table className="audit-table fin-table">
                        <thead>
                          <tr>
                            <th>Data</th>
                            <th>Ferramenta</th>
                            <th>Forma / Cartão</th>
                            <th>Observação</th>
                            <th>Valor</th>
                            <th style={{ textAlign: "right" }}>Ação</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recharges.map((rec) => (
                            <tr key={rec.id}>
                              <td className="tabular-nums">{formatDateBr(rec.rechargedAt)}</td>
                              <td>
                                <div className="fin-cell-tool">
                                  <strong>{rec.toolName}</strong>
                                  <span className="fin-cell-sub">{CATEGORY_LABELS[rec.category] || rec.category}</span>
                                </div>
                              </td>
                              <td>
                                {rec.paymentMethod === "credit_card"
                                  ? `Cartão${rec.cardLast4 ? ` •••• ${rec.cardLast4}` : ""}`
                                  : PAYMENT_METHOD_LABELS[rec.paymentMethod] || rec.paymentMethod}
                              </td>
                              <td>
                                <span className="fin-cell-sub">{rec.notes || "—"}</span>
                              </td>
                              <td className="tabular-nums">
                                <div className="fin-cell-tool">
                                  <strong>{formatBrl(rec.amountBrl)}</strong>
                                  {rec.currency === "USD" && <span className="fin-cell-sub">{formatUsd(rec.amount)}</span>}
                                </div>
                              </td>
                              <td style={{ textAlign: "right" }}>
                                <div className="fin-row-actions">
                                  {rec.invoiceReceived && <span className="fin-nf-tag">NF ok</span>}
                                  <button
                                    type="button"
                                    className="srv-icon-btn srv-icon-btn--danger"
                                    onClick={() => void handleDeleteRecharge(rec)}
                                    title="Excluir recarga"
                                    aria-label={`Excluir recarga ${rec.toolName}`}
                                  >
                                    <Icons.Trash />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </>
          )}

          {/* ABA 2: DASHBOARD FINANCEIRO */}
          {tab === "dashboard" && (
            <div className="fin-dash-grid">
              <article className="fin-panel fin-panel--wide">
                <div className="fin-panel__head">
                  <div>
                    <h3>Evolução mensal (últimos 6 meses)</h3>
                    <p>Comparativo entre total efetivamente pago por mês e previsão da competência atual.</p>
                  </div>
                </div>
                <div className="fin-chart-box">
                  <ResponsiveContainer width="100%" height={250}>
                    <BarChart data={chartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 12, fill: "var(--text-muted)" }} axisLine={false} tickLine={false} />
                      <YAxis
                        tick={{ fontSize: 12, fill: "var(--text-muted)" }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `R$${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`}
                      />
                      <Tooltip
                        formatter={(val) => formatBrl(val)}
                        contentStyle={{
                          background: "var(--bg-card)",
                          border: "1px solid var(--border)",
                          borderRadius: "10px",
                          fontSize: "12.5px",
                        }}
                      />
                      <Bar dataKey="Previsto" fill="var(--border-strong)" radius={[6, 6, 0, 0]} maxBarSize={36} />
                      <Bar dataKey="Pago" fill="var(--color-primary)" radius={[6, 6, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </article>

              <article className="fin-panel">
                <div className="fin-panel__head">
                  <div>
                    <h3>Conferência por Cartão / Forma</h3>
                    <p>Total previsto na fatura de cada cartão e boletos em {formatMonthLabel(month)}.</p>
                  </div>
                </div>
                {(data?.byPaymentMethod || []).length === 0 ? (
                  <p className="fin-empty-muted">Sem lançamentos neste mês.</p>
                ) : (
                  <div className="fin-breakdown-list">
                    {(data?.byPaymentMethod || []).map((pm) => {
                      const pct = summary.totalExpectedBrl > 0 ? (pm.totalBrl / summary.totalExpectedBrl) * 100 : 0;
                      return (
                        <div key={pm.key} className="fin-breakdown-item">
                          <div className="fin-breakdown-item__top">
                            <strong>{pm.label}</strong>
                            <span className="tabular-nums">{formatBrl(pm.totalBrl)}</span>
                          </div>
                          <div className="fin-breakdown-item__sub tabular-nums">
                            <span>{pm.count} {pm.count === 1 ? "conta" : "contas"} • Pago {formatBrl(pm.paidBrl)}</span>
                            <span>{pct.toFixed(0)}%</span>
                          </div>
                          <div className="fin-progress-track">
                            <span style={{ width: `${Math.min(100, pct)}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>

              <article className="fin-panel">
                <div className="fin-panel__head">
                  <div>
                    <h3>Gastos por Categoria</h3>
                    <p>Distribuição do investimento mensal por área técnica.</p>
                  </div>
                </div>
                {(data?.byCategory || []).length === 0 ? (
                  <p className="fin-empty-muted">Sem lançamentos neste mês.</p>
                ) : (
                  <div className="fin-breakdown-list">
                    {(data?.byCategory || []).map((cat) => {
                      const pct = summary.totalExpectedBrl > 0 ? (cat.totalBrl / summary.totalExpectedBrl) * 100 : 0;
                      return (
                        <div key={cat.category} className="fin-breakdown-item">
                          <div className="fin-breakdown-item__top">
                            <strong>{CATEGORY_LABELS[cat.category] || cat.category}</strong>
                            <span className="tabular-nums">{formatBrl(cat.totalBrl)}</span>
                          </div>
                          <div className="fin-breakdown-item__sub tabular-nums">
                            <span>{cat.count} {cat.count === 1 ? "ferramenta" : "ferramentas"}</span>
                            <span>{pct.toFixed(0)}%</span>
                          </div>
                          <div className="fin-progress-track">
                            <span style={{ width: `${Math.min(100, pct)}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            </div>
          )}

          {/* ABA 3: CATÁLOGO DE FERRAMENTAS */}
          {tab === "tools" && (
            <>
              <div className="srv-toolbar">
                <label className="audit-search">
                  <Icons.Search />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar no catálogo de ferramentas..."
                  />
                </label>
              </div>

              {filteredTools.length === 0 ? (
                <div className="audit-state">
                  <span className="audit-state__icon"><Icons.CreditCard /></span>
                  <h2>Nenhuma ferramenta cadastrada</h2>
                  <p>Clique em &ldquo;Nova ferramenta&rdquo; para começar a organizar suas assinaturas.</p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="audit-table fin-table">
                    <thead>
                      <tr>
                        <th>Ferramenta</th>
                        <th>Periodicidade / Venc.</th>
                        <th>Valor</th>
                        <th>Pagamento</th>
                        <th>Responsável</th>
                        <th>Status</th>
                        <th style={{ textAlign: "right" }}>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTools.map((t) => (
                        <tr key={t.id}>
                          <td>
                            <div className="fin-cell-tool">
                              <strong>{t.name}</strong>
                              <span className="fin-cell-sub">
                                {CATEGORY_LABELS[t.category] || t.category}
                                {t.planName ? ` • ${t.planName}` : ""}
                              </span>
                            </div>
                          </td>
                          <td className="tabular-nums">
                            <div className="fin-cell-tool">
                              <span>{BILLING_CYCLE_LABELS[t.billingCycle] || t.billingCycle}</span>
                              <span className="fin-cell-sub">
                                {t.billingCycle === "monthly"
                                  ? `Todo dia ${t.dueDay || 10}`
                                  : t.billingCycle === "prepaid"
                                    ? "Sob demanda (recargas)"
                                    : t.renewalDate
                                      ? `Em ${formatDateBr(t.renewalDate)}`
                                      : "—"}
                              </span>
                            </div>
                          </td>
                          <td className="tabular-nums">
                            <div className="fin-cell-tool">
                              <strong>{formatBrl(t.amountBrl)}</strong>
                              {t.currency === "USD" && <span className="fin-cell-sub">{formatUsd(t.amount)}</span>}
                            </div>
                          </td>
                          <td>
                            {t.paymentMethod === "credit_card"
                              ? `Cartão${t.cardLast4 ? ` •••• ${t.cardLast4}` : ""}`
                              : PAYMENT_METHOD_LABELS[t.paymentMethod] || t.paymentMethod}
                          </td>
                          <td>
                            <div className="fin-cell-tool">
                              <span>{t.responsibleName || "—"}</span>
                              {t.responsibleGchatId && <span className="fin-cell-sub">{t.responsibleGchatId}</span>}
                            </div>
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                t.status === "active"
                                  ? "badge--success"
                                  : t.status === "trial"
                                    ? "badge--warning"
                                    : "badge--default"
                              }`}
                            >
                              {TOOL_STATUS_LABELS[t.status] || t.status}
                            </span>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <div className="fin-row-actions">
                              {t.billingCycle === "prepaid" && (
                                <button
                                  type="button"
                                  className="btn btn--outline btn--sm"
                                  onClick={() => {
                                    setRechargeInitialToolId(t.id);
                                    setRechargeModalOpen(true);
                                  }}
                                >
                                  + Recarga
                                </button>
                              )}
                              {t.billingUrl && (
                                <a
                                  href={t.billingUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="srv-icon-btn"
                                  title="Abrir portal de faturamento"
                                  aria-label={`Abrir billing ${t.name}`}
                                >
                                  <Icons.ExternalLink />
                                </a>
                              )}
                              <button
                                type="button"
                                className="srv-icon-btn"
                                onClick={() => {
                                  setEditingTool(t);
                                  setToolModalOpen(true);
                                }}
                                title="Editar ferramenta"
                                aria-label={`Editar ${t.name}`}
                              >
                                <Icons.Edit />
                              </button>
                              <button
                                type="button"
                                className="srv-icon-btn srv-icon-btn--danger"
                                onClick={() => void handleDeleteTool(t)}
                                title="Excluir ferramenta"
                                aria-label={`Excluir ${t.name}`}
                              >
                                <Icons.Trash />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* SEÇÃO DE RECARGAS & CRÉDITOS DO MÊS (GUPSHUP, APIs PRÉ-PAGAS) */}
              {(recharges.length > 0 || tools.some((t) => t.billingCycle === "prepaid")) && (
                <section className="fin-panel" style={{ marginTop: 4 }}>
                  <div className="fin-tabs-row">
                    <div className="fin-panel__head">
                      <h3>Recargas &amp; Créditos em {formatMonthLabel(month)}</h3>
                      <p>
                        Lançamentos avulsos de crédito pré-pago (ex.: Gupshup, APIs) — somados automaticamente no total pago e na conferência de cartão.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => {
                        setRechargeInitialToolId("");
                        setRechargeModalOpen(true);
                      }}
                    >
                      <Icons.Plus />
                      <span>Nova recarga</span>
                    </button>
                  </div>

                  {recharges.length === 0 ? (
                    <p className="fin-empty-muted">
                      Nenhuma recarga lançada em {formatMonthLabel(month)}. Clique em &ldquo;Nova recarga&rdquo; quando adicionar créditos.
                    </p>
                  ) : (
                    <div className="table-wrap">
                      <table className="audit-table fin-table">
                        <thead>
                          <tr>
                            <th>Data</th>
                            <th>Ferramenta</th>
                            <th>Forma / Cartão</th>
                            <th>Observação</th>
                            <th>Valor</th>
                            <th style={{ textAlign: "right" }}>Ação</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recharges.map((rec) => (
                            <tr key={rec.id}>
                              <td className="tabular-nums">{formatDateBr(rec.rechargedAt)}</td>
                              <td>
                                <div className="fin-cell-tool">
                                  <strong>{rec.toolName}</strong>
                                  <span className="fin-cell-sub">{CATEGORY_LABELS[rec.category] || rec.category}</span>
                                </div>
                              </td>
                              <td>
                                {rec.paymentMethod === "credit_card"
                                  ? `Cartão${rec.cardLast4 ? ` •••• ${rec.cardLast4}` : ""}`
                                  : PAYMENT_METHOD_LABELS[rec.paymentMethod] || rec.paymentMethod}
                              </td>
                              <td>
                                <span className="fin-cell-sub">{rec.notes || "—"}</span>
                              </td>
                              <td className="tabular-nums">
                                <div className="fin-cell-tool">
                                  <strong>{formatBrl(rec.amountBrl)}</strong>
                                  {rec.currency === "USD" && <span className="fin-cell-sub">{formatUsd(rec.amount)}</span>}
                                </div>
                              </td>
                              <td style={{ textAlign: "right" }}>
                                <div className="fin-row-actions">
                                  {rec.invoiceReceived && <span className="fin-nf-tag">NF ok</span>}
                                  <button
                                    type="button"
                                    className="srv-icon-btn srv-icon-btn--danger"
                                    onClick={() => void handleDeleteRecharge(rec)}
                                    title="Excluir recarga"
                                    aria-label={`Excluir recarga ${rec.toolName}`}
                                  >
                                    <Icons.Trash />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </>
          )}

          {/* ABA 4: CONFIGURAÇÕES (CÂMBIO + GOOGLE CHAT) */}
          {tab === "settings" && cfgForm && (
            <form className="srv-settings-card" onSubmit={handleSaveSettings}>
              <div className="srv-settings-section">
                <h3>Conversão de Moeda (USD → BRL)</h3>
                <p>Converta automaticamente ferramentas cobradas em dólar para ter o custo real em reais no dashboard.</p>
                <div className="srv-checkbox-row" style={{ marginBottom: 12 }}>
                  <label className="srv-checkbox">
                    <input
                      type="checkbox"
                      checked={Boolean(cfgForm.usdBrlAuto)}
                      onChange={(e) => setCfgForm({ ...cfgForm, usdBrlAuto: e.target.checked })}
                    />
                    <span>Buscar cotação comercial do dólar automaticamente</span>
                  </label>
                </div>

                <div className="srv-form-grid fin-grid-3">
                  <label className="srv-field">
                    <span>Cotação atual (1 USD em BRL)</span>
                    <input
                      type="number"
                      step="0.0001"
                      min="1"
                      max="20"
                      value={cfgForm.usdBrlRate}
                      onChange={(e) => setCfgForm({ ...cfgForm, usdBrlRate: Number(e.target.value) })}
                    />
                  </label>
                  <label className="srv-field">
                    <span>IOF + Spread em cartão USD (%)</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="20"
                      value={cfgForm.cardIofPercent}
                      onChange={(e) => setCfgForm({ ...cfgForm, cardIofPercent: Number(e.target.value) })}
                    />
                  </label>
                  <div style={{ display: "flex", alignItems: "end" }}>
                    <button
                      type="button"
                      className="btn btn--outline"
                      onClick={() => void handleRefreshRate()}
                      disabled={refreshingRate}
                    >
                      <Icons.Refresh />
                      <span>{refreshingRate ? "Atualizando..." : "Atualizar cotação agora"}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="srv-settings-section">
                <h3>Alertas de Vencimento no Google Chat</h3>
                <p>
                  Envia 1 resumo diário avisando contas vencendo em breve ou atrasadas, marcando o responsável de cada ferramenta com <code>@menção</code>.
                </p>

                <div className="srv-checkbox-row" style={{ marginBottom: 12 }}>
                  <label className="srv-checkbox">
                    <input
                      type="checkbox"
                      checked={Boolean(cfgForm.alertsEnabled)}
                      onChange={(e) => setCfgForm({ ...cfgForm, alertsEnabled: e.target.checked })}
                    />
                    <span>Ativar alertas diários de vencimento no Google Chat</span>
                  </label>
                </div>

                <div className="srv-form-grid fin-grid-3">
                  <label className="srv-field">
                    <span>Avisar com antecedência (dias)</span>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      value={cfgForm.alertDaysBefore}
                      onChange={(e) => setCfgForm({ ...cfgForm, alertDaysBefore: Number(e.target.value) })}
                    />
                  </label>
                  <label className="srv-field">
                    <span>Horário de envio (BRT — Hora)</span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={cfgForm.alertHourBrt}
                      onChange={(e) => setCfgForm({ ...cfgForm, alertHourBrt: Number(e.target.value) })}
                    />
                  </label>
                  <label className="srv-field">
                    <span>Minuto</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={cfgForm.alertMinuteBrt}
                      onChange={(e) => setCfgForm({ ...cfgForm, alertMinuteBrt: Number(e.target.value) })}
                    />
                  </label>
                </div>

                <div className="srv-form-grid" style={{ marginTop: 12 }}>
                  <label className="srv-field">
                    <span>
                      Webhook do Google Chat {cfgForm.hasGchatWebhook ? "(salvo criptografado)" : ""}
                    </span>
                    <input
                      type="password"
                      value={webhookInput}
                      onChange={(e) => setWebhookInput(e.target.value)}
                      placeholder={
                        cfgForm.hasGchatWebhook
                          ? "•••••••• (deixe vazio para manter o atual)"
                          : "https://chat.googleapis.com/v1/spaces/..."
                      }
                      autoComplete="off"
                    />
                  </label>
                  <label className="srv-field">
                    <span>ID Google Chat padrão (fallback quando ferramenta não tem responsável)</span>
                    <input
                      type="text"
                      value={cfgForm.defaultGchatUserId || ""}
                      onChange={(e) => setCfgForm({ ...cfgForm, defaultGchatUserId: e.target.value })}
                      placeholder="Ex.: 10482930192837465 (com ou sem users/)"
                    />
                  </label>
                </div>
              </div>

              <div className="srv-settings-actions">
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => void handleTestWebhook()}
                  disabled={testingWebhook || !cfgForm.hasGchatWebhook}
                >
                  {testingWebhook ? "Enviando..." : "Testar webhook"}
                </button>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => void handleSendAlertsNow()}
                  disabled={sendingAlert || !cfgForm.hasGchatWebhook}
                >
                  {sendingAlert ? "Verificando..." : "Disparar alerta agora"}
                </button>
                <button type="submit" className="btn btn--primary" disabled={savingCfg}>
                  {savingCfg ? "Salvando..." : "Salvar configurações"}
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {toolModalOpen && (
        <ToolFormModal
          toolToEdit={editingTool}
          usdBrlRate={settings?.usdBrlRate || 5.5}
          cardIofPercent={settings?.cardIofPercent ?? 4.38}
          onClose={() => {
            setToolModalOpen(false);
            setEditingTool(null);
          }}
          onSaved={() => {
            setToolModalOpen(false);
            setEditingTool(null);
            void loadOverview({ silent: true });
          }}
        />
      )}

      {confirmEntry && (
        <ConfirmPaymentModal
          entry={confirmEntry}
          month={month}
          usdBrlRate={settings?.usdBrlRate || 5.5}
          cardIofPercent={settings?.cardIofPercent ?? 4.38}
          onClose={() => setConfirmEntry(null)}
          onConfirmed={() => {
            setConfirmEntry(null);
            void loadOverview({ silent: true });
          }}
        />
      )}

      {rechargeModalOpen && (
        <RechargeModal
          tools={tools}
          initialToolId={rechargeInitialToolId}
          usdBrlRate={settings?.usdBrlRate || 5.5}
          cardIofPercent={settings?.cardIofPercent ?? 4.38}
          onClose={() => setRechargeModalOpen(false)}
          onSaved={() => {
            setRechargeModalOpen(false);
            void loadOverview({ silent: true });
          }}
        />
      )}
    </div>
  );
}
