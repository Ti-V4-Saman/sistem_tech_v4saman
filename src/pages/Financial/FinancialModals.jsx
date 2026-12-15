import { useEffect, useState } from "react";
import { api } from "../../services/api";
import { Icons } from "../../icons/Icons";
import { feedback } from "../../components/ui/FeedbackProvider";

export const CATEGORY_LABELS = {
  infra: "Infra / Cloud",
  ai_api: "IA / APIs",
  automation: "Automação",
  crm_marketing: "CRM / Marketing",
  email_domain: "E-mail / Domínio",
  dev_tools: "Dev / Ferramentas",
  communication: "Comunicação",
  other: "Outros",
};

export const PAYMENT_METHOD_LABELS = {
  credit_card: "Cartão de Crédito",
  boleto: "Boleto",
  pix: "PIX",
  debit: "Débito Automático",
};

export const BILLING_CYCLE_LABELS = {
  monthly: "Mensal",
  annual: "Anual",
  prepaid: "Recarga / Créditos (Pré-pago)",
  one_time: "Avulso",
};

export const TOOL_STATUS_LABELS = {
  active: "Ativa",
  trial: "Em teste (Trial)",
  paused: "Pausada",
  canceled: "Cancelada",
};

export function formatBrl(val) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(val || 0));
}

export function formatUsd(val) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(Number(val || 0));
}

export function ToolFormModal({ toolToEdit, usdBrlRate = 5.5, cardIofPercent = 4.38, onClose, onSaved }) {
  const isEdit = Boolean(toolToEdit);
  const [name, setName] = useState(toolToEdit?.name || "");
  const [category, setCategory] = useState(toolToEdit?.category || "infra");
  const [costType, setCostType] = useState(toolToEdit?.costType || "fixed");
  const [amount, setAmount] = useState(toolToEdit?.amount !== undefined ? String(toolToEdit.amount) : "");
  const [currency, setCurrency] = useState(toolToEdit?.currency || "BRL");
  const [billingCycle, setBillingCycle] = useState(toolToEdit?.billingCycle || "monthly");
  const [planName, setPlanName] = useState(toolToEdit?.planName || "");
  const [dueDay, setDueDay] = useState(toolToEdit?.dueDay ? String(toolToEdit.dueDay) : "10");
  const [renewalDate, setRenewalDate] = useState(toolToEdit?.renewalDate || "");
  const [paymentMethod, setPaymentMethod] = useState(toolToEdit?.paymentMethod || "credit_card");
  const [cardLast4, setCardLast4] = useState(toolToEdit?.cardLast4 || "");
  const [cardLabel, setCardLabel] = useState(toolToEdit?.cardLabel || "");
  const [responsibleName, setResponsibleName] = useState(toolToEdit?.responsibleName || "");
  const [responsibleGchatId, setResponsibleGchatId] = useState(toolToEdit?.responsibleGchatId || "");
  const [billingUrl, setBillingUrl] = useState(toolToEdit?.billingUrl || "");
  const [accountEmail, setAccountEmail] = useState(toolToEdit?.accountEmail || "");
  const [status, setStatus] = useState(toolToEdit?.status || "active");
  const [notes, setNotes] = useState(toolToEdit?.notes || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const numericAmount = Number(String(amount || "0").replace(",", ".")) || 0;
  const previewBrl =
    currency === "USD"
      ? numericAmount * usdBrlRate * (paymentMethod === "credit_card" ? 1 + cardIofPercent / 100 : 1)
      : numericAmount;

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        category,
        costType,
        amount: numericAmount,
        currency,
        billingCycle,
        planName: planName.trim(),
        dueDay: billingCycle === "monthly" ? Number(dueDay) || 10 : null,
        renewalDate: billingCycle !== "monthly" ? renewalDate || null : null,
        paymentMethod,
        cardLast4: paymentMethod === "credit_card" ? cardLast4.replace(/\D/g, "").slice(-4) : "",
        cardLabel: paymentMethod === "credit_card" ? cardLabel.trim() : "",
        responsibleName: responsibleName.trim(),
        responsibleGchatId: responsibleGchatId.trim(),
        billingUrl: billingUrl.trim(),
        accountEmail: accountEmail.trim(),
        status,
        notes: notes.trim(),
      };

      if (isEdit) {
        await api.updateFinancialTool(toolToEdit.id, payload);
        feedback.success(`Ferramenta "${payload.name}" atualizada.`);
      } else {
        await api.createFinancialTool(payload);
        feedback.success(`Ferramenta "${payload.name}" adicionada ao financeiro.`);
      }
      onSaved();
    } catch (err) {
      feedback.error(err?.message || "Erro ao salvar ferramenta.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="srv-modal-backdrop" onClick={onClose}>
      <div className="srv-modal fin-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="srv-modal__header">
          <div>
            <h2>{isEdit ? `Editar ${toolToEdit.name}` : "Nova ferramenta / assinatura"}</h2>
            <p>Cadastre custos em BRL ou USD com conversão automática, forma de pagamento e responsável.</p>
          </div>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Fechar">
            <Icons.X />
          </button>
        </div>

        <form className="srv-modal__body" onSubmit={handleSubmit}>
          <div className="srv-form-grid">
            <label className="srv-field">
              <span>Nome da ferramenta *</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: DigitalOcean, OpenAI API, Hostinger, n8n"
              />
            </label>
            <label className="srv-field">
              <span>Categoria</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="srv-form-grid fin-grid-3">
            <label className="srv-field">
              <span>Tipo de custo</span>
              <select value={costType} onChange={(e) => setCostType(e.target.value)}>
                <option value="fixed">Valor fixo</option>
                <option value="variable">Variável / Custo médio</option>
              </select>
            </label>
            <label className="srv-field">
              <span>Moeda</span>
              <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                <option value="BRL">Real (R$ BRL)</option>
                <option value="USD">Dólar ($ USD)</option>
              </select>
            </label>
            <label className="srv-field">
              <span>
                {billingCycle === "prepaid"
                  ? "Valor típico da recarga"
                  : costType === "variable"
                    ? "Custo médio *"
                    : "Valor *"}
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                required={billingCycle !== "prepaid"}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
              />
            </label>
          </div>

          {currency === "USD" && numericAmount > 0 && (
            <div className="fin-rate-preview">
              Estimativa convertida: <strong>{formatBrl(previewBrl)}</strong>{" "}
              <span>
                (USD {usdBrlRate.toFixed(2)}
                {paymentMethod === "credit_card" && cardIofPercent > 0 ? ` + ${cardIofPercent}% IOF/spread` : ""})
              </span>
            </div>
          )}

          <div className="srv-form-grid fin-grid-3">
            <label className="srv-field">
              <span>Periodicidade</span>
              <select value={billingCycle} onChange={(e) => setBillingCycle(e.target.value)}>
                <option value="monthly">Mensal</option>
                <option value="annual">Anual</option>
                <option value="prepaid">Recarga / Créditos (Pré-pago)</option>
                <option value="one_time">Avulso</option>
              </select>
            </label>
            <label className="srv-field">
              <span>Plano</span>
              <input
                type="text"
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                placeholder="Ex.: Pro, Team, Pré-pago"
              />
            </label>
            {billingCycle === "monthly" ? (
              <label className="srv-field">
                <span>Dia do vencimento (1–31)</span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={dueDay}
                  onChange={(e) => setDueDay(e.target.value)}
                />
              </label>
            ) : billingCycle === "prepaid" ? (
              <div className="fin-rate-preview" style={{ alignSelf: "end" }}>
                Sem vencimento fixo — lance cada recarga quando ocorrer.
              </div>
            ) : (
              <label className="srv-field">
                <span>Data de vencimento / renovação</span>
                <input
                  type="date"
                  value={renewalDate}
                  onChange={(e) => setRenewalDate(e.target.value)}
                />
              </label>
            )}
          </div>

          <div className="srv-form-grid fin-grid-3">
            <label className="srv-field">
              <span>Forma de pagamento</span>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
            {paymentMethod === "credit_card" ? (
              <>
                <label className="srv-field">
                  <span>Final do cartão (4 dígitos)</span>
                  <input
                    type="text"
                    maxLength={4}
                    inputMode="numeric"
                    value={cardLast4}
                    onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    placeholder="Ex.: 4821"
                  />
                </label>
                <label className="srv-field">
                  <span>Apelido / Banco do cartão</span>
                  <input
                    type="text"
                    value={cardLabel}
                    onChange={(e) => setCardLabel(e.target.value)}
                    placeholder="Ex.: Inter Corp, Nubank"
                  />
                </label>
              </>
            ) : (
              <label className="srv-field" style={{ gridColumn: "span 2" }}>
                <span>Status da assinatura</span>
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                  {Object.entries(TOOL_STATUS_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="srv-form-grid">
            <label className="srv-field">
              <span>Responsável</span>
              <input
                type="text"
                value={responsibleName}
                onChange={(e) => setResponsibleName(e.target.value)}
                placeholder="Ex.: Giovani Maia"
              />
            </label>
            <label className="srv-field">
              <span>ID Google Chat do responsável (para @menção)</span>
              <input
                type="text"
                value={responsibleGchatId}
                onChange={(e) => setResponsibleGchatId(e.target.value)}
                placeholder="Ex.: 10482930192837465 (com ou sem users/)"
              />
            </label>
          </div>

          <div className="srv-form-grid fin-grid-3">
            <label className="srv-field">
              <span>E-mail / conta vinculada</span>
              <input
                type="text"
                value={accountEmail}
                onChange={(e) => setAccountEmail(e.target.value)}
                placeholder="Ex.: ti@v4saman.com"
              />
            </label>
            <label className="srv-field">
              <span>Link de faturas / billing</span>
              <input
                type="text"
                value={billingUrl}
                onChange={(e) => setBillingUrl(e.target.value)}
                placeholder="https://..."
              />
            </label>
            {paymentMethod === "credit_card" && (
              <label className="srv-field">
                <span>Status da assinatura</span>
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                  {Object.entries(TOOL_STATUS_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <label className="srv-field">
            <span>Observações</span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Enviar NF para o financeiro todo dia 5"
            />
          </label>

          <div className="srv-modal__footer">
            <button type="button" className="btn btn--outline" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Salvando..." : isEdit ? "Salvar alterações" : "Cadastrar ferramenta"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ConfirmPaymentModal({ entry, month, usdBrlRate = 5.5, cardIofPercent = 4.38, onClose, onConfirmed }) {
  const [paidAmount, setPaidAmount] = useState(
    String(entry.paidAmount !== null && entry.paidAmount !== undefined ? entry.paidAmount : entry.expectedAmount)
  );
  const [exchangeRate, setExchangeRate] = useState(String(usdBrlRate.toFixed(4)));
  const [paidAt, setPaidAt] = useState(
    entry.paidAt ? new Date(entry.paidAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)
  );
  const [paymentMethod, setPaymentMethod] = useState(entry.paymentMethod || "credit_card");
  const [cardLast4, setCardLast4] = useState(entry.cardLast4 || "");
  const [invoiceUrl, setInvoiceUrl] = useState(entry.invoiceUrl || "");
  const [invoiceReceived, setInvoiceReceived] = useState(Boolean(entry.invoiceReceived));
  const [notes, setNotes] = useState(entry.notes || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const numAmount = Number(String(paidAmount || "0").replace(",", ".")) || 0;
  const numRate = Number(String(exchangeRate || "5.5").replace(",", ".")) || usdBrlRate;
  const computedBrl =
    entry.currency === "USD"
      ? numAmount * numRate * (paymentMethod === "credit_card" ? 1 + cardIofPercent / 100 : 1)
      : numAmount;

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.confirmFinancialPayment({
        toolId: entry.toolId,
        month,
        paidAmount: numAmount,
        currency: entry.currency,
        exchangeRate: entry.currency === "USD" ? numRate : 1,
        paidAmountBrl: Number(computedBrl.toFixed(2)),
        dueDate: entry.dueDate,
        paidAt,
        paymentMethod,
        cardLast4: paymentMethod === "credit_card" ? cardLast4 : "",
        invoiceUrl: invoiceUrl.trim(),
        invoiceReceived,
        notes: notes.trim(),
      });
      feedback.success(`Pagamento de "${entry.name}" confirmado!`);
      onConfirmed();
    } catch (err) {
      feedback.error(err?.message || "Erro ao confirmar pagamento.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="srv-modal-backdrop" onClick={onClose}>
      <div className="srv-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="srv-modal__header">
          <div>
            <h2>{entry.isPaid ? `Editar pagamento — ${entry.name}` : `Confirmar pagamento — ${entry.name}`}</h2>
            <p>Competência {month} • {entry.costType === "variable" ? "Custo variável (informe o valor real da fatura)" : "Assinatura fixa"}</p>
          </div>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Fechar">
            <Icons.X />
          </button>
        </div>

        <form className="srv-modal__body" onSubmit={handleSubmit}>
          <div className="srv-form-grid">
            <label className="srv-field">
              <span>Valor pago ({entry.currency}) *</span>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
              />
            </label>
            <label className="srv-field">
              <span>Data do pagamento</span>
              <input
                type="date"
                required
                value={paidAt}
                onChange={(e) => setPaidAt(e.target.value)}
              />
            </label>
          </div>

          {entry.currency === "USD" && (
            <div className="srv-form-grid">
              <label className="srv-field">
                <span>Cotação USD/BRL aplicada</span>
                <input
                  type="number"
                  step="0.0001"
                  min="1"
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                />
              </label>
              <div className="fin-rate-preview" style={{ alignSelf: "end" }}>
                Total em Real: <strong>{formatBrl(computedBrl)}</strong>
              </div>
            </div>
          )}

          <div className="srv-form-grid">
            <label className="srv-field">
              <span>Forma de pagamento</span>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
            {paymentMethod === "credit_card" && (
              <label className="srv-field">
                <span>Final do cartão</span>
                <input
                  type="text"
                  maxLength={4}
                  value={cardLast4}
                  onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="4821"
                />
              </label>
            )}
          </div>

          <label className="srv-field">
            <span>Link do comprovante / Nota Fiscal (opcional)</span>
            <input
              type="text"
              value={invoiceUrl}
              onChange={(e) => setInvoiceUrl(e.target.value)}
              placeholder="https://drive.google.com/..."
            />
          </label>

          <label className="srv-field">
            <span>Observações do pagamento</span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Pago via fatura corporativa"
            />
          </label>

          <div className="srv-checkbox-row">
            <label className="srv-checkbox">
              <input
                type="checkbox"
                checked={invoiceReceived}
                onChange={(e) => setInvoiceReceived(e.target.checked)}
              />
              <span>Nota Fiscal / Recibo recebido</span>
            </label>
          </div>

          <div className="srv-modal__footer">
            <button type="button" className="btn btn--outline" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Salvando..." : "Confirmar pagamento"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function RechargeModal({ tools, initialToolId = "", usdBrlRate = 5.5, cardIofPercent = 4.38, onClose, onSaved }) {
  const defaultTool =
    tools.find((t) => t.id === initialToolId) ||
    tools.find((t) => t.billingCycle === "prepaid") ||
    tools[0] ||
    null;

  const [toolId, setToolId] = useState(defaultTool?.id || "");
  const [rechargedAt, setRechargedAt] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState(defaultTool?.amount ? String(defaultTool.amount) : "");
  const [currency, setCurrency] = useState(defaultTool?.currency || "USD");
  const [exchangeRate, setExchangeRate] = useState(String(usdBrlRate.toFixed(4)));
  const [paymentMethod, setPaymentMethod] = useState(defaultTool?.paymentMethod || "credit_card");
  const [cardLast4, setCardLast4] = useState(defaultTool?.cardLast4 || "");
  const [invoiceUrl, setInvoiceUrl] = useState("");
  const [invoiceReceived, setInvoiceReceived] = useState(false);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function handleSelectTool(nextId) {
    setToolId(nextId);
    const t = tools.find((item) => item.id === nextId);
    if (t) {
      setCurrency(t.currency || "BRL");
      setPaymentMethod(t.paymentMethod || "credit_card");
      setCardLast4(t.cardLast4 || "");
      if (t.amount > 0) setAmount(String(t.amount));
    }
  }

  const numAmount = Number(String(amount || "0").replace(",", ".")) || 0;
  const numRate = Number(String(exchangeRate || "5.5").replace(",", ".")) || usdBrlRate;
  const computedBrl =
    currency === "USD"
      ? numAmount * numRate * (paymentMethod === "credit_card" ? 1 + cardIofPercent / 100 : 1)
      : numAmount;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!toolId) {
      feedback.error("Cadastre primeiro a ferramenta (ex.: Gupshup) antes de lançar recargas.");
      return;
    }
    setSaving(true);
    try {
      await api.createFinancialRecharge({
        toolId,
        rechargedAt,
        amount: numAmount,
        currency,
        exchangeRate: currency === "USD" ? numRate : 1,
        amountBrl: Number(computedBrl.toFixed(2)),
        paymentMethod,
        cardLast4: paymentMethod === "credit_card" ? cardLast4 : "",
        invoiceUrl: invoiceUrl.trim(),
        invoiceReceived,
        notes: notes.trim(),
      });
      feedback.success("Recarga de créditos lançada com sucesso!");
      onSaved();
    } catch (err) {
      feedback.error(err?.message || "Erro ao lançar recarga.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="srv-modal-backdrop" onClick={onClose}>
      <div className="srv-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="srv-modal__header">
          <div>
            <h2>Lançar recarga de créditos</h2>
            <p>Registre recargas pré-pagas (ex.: Gupshup, API WhatsApp, OpenAI). Você pode lançar várias no mesmo mês.</p>
          </div>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Fechar">
            <Icons.X />
          </button>
        </div>

        <form className="srv-modal__body" onSubmit={handleSubmit}>
          <div className="srv-form-grid">
            <label className="srv-field">
              <span>Ferramenta *</span>
              <select required value={toolId} onChange={(e) => handleSelectTool(e.target.value)}>
                {tools.length === 0 && <option value="">Nenhuma ferramenta cadastrada</option>}
                {tools.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} {t.billingCycle === "prepaid" ? "(Pré-pago)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="srv-field">
              <span>Data da recarga *</span>
              <input
                type="date"
                required
                value={rechargedAt}
                onChange={(e) => setRechargedAt(e.target.value)}
              />
            </label>
          </div>

          <div className="srv-form-grid fin-grid-3">
            <label className="srv-field">
              <span>Moeda</span>
              <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                <option value="USD">Dólar ($ USD)</option>
                <option value="BRL">Real (R$ BRL)</option>
              </select>
            </label>
            <label className="srv-field">
              <span>Valor da recarga *</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="100.00"
              />
            </label>
            {currency === "USD" ? (
              <label className="srv-field">
                <span>Cotação USD/BRL</span>
                <input
                  type="number"
                  step="0.0001"
                  min="1"
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                />
              </label>
            ) : (
              <div className="fin-rate-preview" style={{ alignSelf: "end" }}>
                Total: <strong>{formatBrl(computedBrl)}</strong>
              </div>
            )}
          </div>

          {currency === "USD" && numAmount > 0 && (
            <div className="fin-rate-preview">
              Total convertido em Real: <strong>{formatBrl(computedBrl)}</strong>{" "}
              <span>
                (USD {numRate.toFixed(2)}
                {paymentMethod === "credit_card" && cardIofPercent > 0 ? ` + ${cardIofPercent}% IOF/spread` : ""})
              </span>
            </div>
          )}

          <div className="srv-form-grid">
            <label className="srv-field">
              <span>Forma de pagamento</span>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
            {paymentMethod === "credit_card" && (
              <label className="srv-field">
                <span>Final do cartão</span>
                <input
                  type="text"
                  maxLength={4}
                  value={cardLast4}
                  onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="4821"
                />
              </label>
            )}
          </div>

          <label className="srv-field">
            <span>Observação / Cliente (opcional)</span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Recarga Gupshup — Disparo campanhas cliente X"
            />
          </label>

          <label className="srv-field">
            <span>Link do comprovante / NF (opcional)</span>
            <input
              type="text"
              value={invoiceUrl}
              onChange={(e) => setInvoiceUrl(e.target.value)}
              placeholder="https://..."
            />
          </label>

          <div className="srv-checkbox-row">
            <label className="srv-checkbox">
              <input
                type="checkbox"
                checked={invoiceReceived}
                onChange={(e) => setInvoiceReceived(e.target.checked)}
              />
              <span>Nota Fiscal / Recibo recebido</span>
            </label>
          </div>

          <div className="srv-modal__footer">
            <button type="button" className="btn btn--outline" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving || tools.length === 0}>
              {saving ? "Lançando..." : "Lançar recarga"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
