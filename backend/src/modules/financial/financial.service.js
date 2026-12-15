import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cron from 'node-cron';
import { query } from '../../db/pool.js';
import { decryptSecret, encryptSecret } from '../../utils/crypto.js';
import { createId } from '../../utils/id.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_PATH = path.resolve(__dirname, '../../../../migrations/015_create_financial_saas.sql');

const RATE_CACHE_MS = 6 * 60 * 60 * 1000; // 6 horas
let tablesReady = false;
let cronJob = null;
let lastRateFetchMs = 0;

export const VALID_CATEGORIES = new Set([
  'infra',
  'ai_api',
  'automation',
  'crm_marketing',
  'email_domain',
  'dev_tools',
  'communication',
  'other',
]);

export const VALID_COST_TYPES = new Set(['fixed', 'variable']);
export const VALID_CURRENCIES = new Set(['BRL', 'USD']);
export const VALID_BILLING_CYCLES = new Set(['monthly', 'annual', 'one_time', 'prepaid']);
export const VALID_PAYMENT_METHODS = new Set(['credit_card', 'boleto', 'pix', 'debit']);
export const VALID_TOOL_STATUS = new Set(['active', 'trial', 'paused', 'canceled']);

export function isValidGoogleChatWebhook(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    return parsed.protocol === 'https:' && parsed.hostname === 'chat.googleapis.com';
  } catch {
    return false;
  }
}

export function normalizeGchatUserId(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.startsWith('<users/') && clean.endsWith('>')) {
    return clean.slice(1, -1);
  }
  if (clean.startsWith('users/')) return clean;
  return `users/${clean}`;
}

export function formatGchatMention(raw) {
  const norm = normalizeGchatUserId(raw);
  return norm ? `<${norm}>` : '';
}

export function getCurrentMonthKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function isValidMonthKey(str) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(str || ''));
}

export function addMonths(monthKey, delta) {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getDaysInMonth(year, monthIndexZeroBased) {
  return new Date(Date.UTC(year, monthIndexZeroBased + 1, 0)).getUTCDate();
}

export function computeDueDateForMonth(tool, monthKey) {
  if (tool.billing_cycle === 'prepaid') return null;
  const [year, month] = monthKey.split('-').map(Number);
  const maxDay = getDaysInMonth(year, month - 1);

  if (tool.billing_cycle === 'annual' && tool.renewal_date) {
    const rd = new Date(tool.renewal_date);
    if (!Number.isNaN(rd.getTime())) {
      const renewalMonth = rd.getUTCMonth() + 1;
      if (renewalMonth !== month) return null;
      const day = Math.min(rd.getUTCDate(), maxDay);
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  if (tool.billing_cycle === 'one_time' && tool.renewal_date) {
    const rd = new Date(tool.renewal_date);
    if (!Number.isNaN(rd.getTime())) {
      const rKey = `${rd.getUTCFullYear()}-${String(rd.getUTCMonth() + 1).padStart(2, '0')}`;
      if (rKey !== monthKey) return null;
      const day = Math.min(rd.getUTCDate(), maxDay);
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const dueDay = Number(tool.due_day || 0);
  if (dueDay >= 1 && dueDay <= 31) {
    const clamped = Math.min(dueDay, maxDay);
    return `${year}-${String(month).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
  }

  if (tool.renewal_date) {
    const rd = new Date(tool.renewal_date);
    if (!Number.isNaN(rd.getTime())) {
      const day = Math.min(rd.getUTCDate(), maxDay);
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(10, maxDay)).padStart(2, '0')}`;
}

export function convertToBrl(amount, currency, usdBrlRate, paymentMethod, cardIofPercent) {
  const val = Number(amount || 0);
  if (!Number.isFinite(val)) return 0;
  if (String(currency || 'BRL').toUpperCase() !== 'USD') {
    return Number(val.toFixed(2));
  }
  const rate = Number(usdBrlRate || 5.5);
  const iofMultiplier =
    paymentMethod === 'credit_card' && Number(cardIofPercent) > 0
      ? 1 + Number(cardIofPercent) / 100
      : 1;
  return Number((val * rate * iofMultiplier).toFixed(2));
}

export async function ensureFinancialTables() {
  if (tablesReady) return;
  const sql = await fs.readFile(MIGRATION_PATH, 'utf8');
  const cleaned = sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  const statements = cleaned
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    await query(stmt);
  }

  // Garante coluna gchat_user_id na tabela users para autocomplete de responsáveis
  await query(`ALTER TABLE users ADD COLUMN gchat_user_id VARCHAR(120) NULL`).catch(() => {});

  // Importa automaticamente registros legados de sa_financial_control se fin_tools ainda estiver vazia
  try {
    const { rows: countRows } = await query(`SELECT COUNT(*) AS total FROM fin_tools`);
    if (Number(countRows[0]?.total || 0) === 0) {
      const { rows: legacyRows } = await query(
        `SELECT id, service_name, monthly_cost, plan_details, renewal_date, due_date, payment_method, invoice_info, user_access
           FROM sa_financial_control`
      ).catch(() => ({ rows: [] }));

      for (const leg of legacyRows) {
        const pmRaw = String(leg.payment_method || '').toLowerCase();
        const pm = pmRaw.includes('boleto')
          ? 'boleto'
          : pmRaw.includes('pix')
            ? 'pix'
            : pmRaw.includes('deb')
              ? 'debit'
              : 'credit_card';
        const last4Match = String(leg.payment_method || '').match(/(\d{4})/);
        await query(
          `INSERT INTO fin_tools
            (id, name, category, cost_type, amount, currency, billing_cycle, plan_name, due_day, renewal_date, payment_method, card_last4, card_label, account_email, notes, legacy_control_id)
           VALUES (?, ?, 'other', 'fixed', ?, 'BRL', 'monthly', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            createId(),
            leg.service_name || 'Ferramenta',
            Number(leg.monthly_cost || 0),
            leg.plan_details || null,
            leg.due_date ? Math.min(31, Math.max(1, Number(leg.due_date))) : null,
            leg.renewal_date || null,
            pm,
            last4Match ? last4Match[1] : null,
            pm === 'credit_card' && leg.payment_method ? String(leg.payment_method).slice(0, 80) : null,
            leg.user_access || null,
            leg.invoice_info || null,
            leg.id,
          ]
        );
      }
      if (legacyRows.length > 0) {
        console.log(`[financial] Importados ${legacyRows.length} registros de sa_financial_control para fin_tools.`);
      }
    }
  } catch (err) {
    console.warn('[financial] Aviso ao importar registros legados:', err.message);
  }

  tablesReady = true;
}

export async function getFinancialSettingsRaw() {
  await ensureFinancialTables();
  const { rows } = await query(`SELECT * FROM fin_settings WHERE id = 'default' LIMIT 1`);
  if (rows[0]) return rows[0];
  await query(`INSERT IGNORE INTO fin_settings (id) VALUES ('default')`);
  const again = await query(`SELECT * FROM fin_settings WHERE id = 'default' LIMIT 1`);
  return again.rows[0];
}

export function toSettingsDto(row) {
  return {
    usdBrlRate: Number(row.usd_brl_rate || 5.5),
    usdBrlAuto: Boolean(row.usd_brl_auto),
    usdBrlUpdatedAt: row.usd_brl_updated_at || null,
    cardIofPercent: Number(row.card_iof_percent ?? 4.38),
    alertsEnabled: Boolean(row.alerts_enabled),
    alertDaysBefore: Number(row.alert_days_before || 3),
    alertHourBrt: Number(row.alert_hour_brt ?? 8),
    alertMinuteBrt: Number(row.alert_minute_brt ?? 30),
    hasGchatWebhook: Boolean(row.encrypted_gchat_webhook),
    defaultGchatUserId: row.default_gchat_user_id || '',
    lastAlertDate: row.last_alert_date || null,
    updatedAt: row.updated_at || null,
  };
}

export function toToolDto(row, settings) {
  const amount = Number(row.amount || 0);
  const currency = row.currency || 'BRL';
  const brlAmount = convertToBrl(
    amount,
    currency,
    settings?.usd_brl_rate,
    row.payment_method,
    settings?.card_iof_percent
  );
  const monthlyEquivalentBrl =
    row.billing_cycle === 'annual' ? Number((brlAmount / 12).toFixed(2)) : brlAmount;

  return {
    id: row.id,
    name: row.name,
    category: row.category || 'other',
    costType: row.cost_type || 'fixed',
    amount,
    currency,
    amountBrl: brlAmount,
    monthlyEquivalentBrl,
    billingCycle: row.billing_cycle || 'monthly',
    planName: row.plan_name || '',
    dueDay: row.due_day !== null && row.due_day !== undefined ? Number(row.due_day) : null,
    renewalDate: row.renewal_date ? new Date(row.renewal_date).toISOString().slice(0, 10) : null,
    paymentMethod: row.payment_method || 'credit_card',
    cardLast4: row.card_last4 || '',
    cardLabel: row.card_label || '',
    responsibleName: row.responsible_name || '',
    responsibleGchatId: row.responsible_gchat_id || '',
    billingUrl: row.billing_url || '',
    accountEmail: row.account_email || '',
    status: row.status || 'active',
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function refreshUsdBrlRate({ force = false } = {}) {
  const settings = await getFinancialSettingsRaw();
  if (!settings.usd_brl_auto && !force) {
    return Number(settings.usd_brl_rate || 5.5);
  }
  const now = Date.now();
  if (!force && lastRateFetchMs > 0 && now - lastRateFetchMs < RATE_CACHE_MS) {
    return Number(settings.usd_brl_rate || 5.5);
  }

  let fetchedRate = null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL', {
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (res.ok) {
      const json = await res.json();
      const bid = Number(json?.USDBRL?.bid || json?.USDBRL?.ask);
      if (Number.isFinite(bid) && bid > 1 && bid < 20) fetchedRate = bid;
    }
  } catch {
    // fallback abaixo
  }

  if (!fetchedRate) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch('https://api.frankfurter.app/latest?from=USD&to=BRL', {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const json = await res.json();
        const rate = Number(json?.rates?.BRL);
        if (Number.isFinite(rate) && rate > 1 && rate < 20) fetchedRate = rate;
      }
    } catch {
      // mantém última cotação salva
    }
  }

  lastRateFetchMs = now;
  if (fetchedRate) {
    const rounded = Number(fetchedRate.toFixed(4));
    await query(
      `UPDATE fin_settings SET usd_brl_rate = ?, usd_brl_updated_at = UTC_TIMESTAMP() WHERE id = 'default'`,
      [rounded]
    );
    return rounded;
  }

  return Number(settings.usd_brl_rate || 5.5);
}

export async function sendGoogleChatMessage(webhookUrl, text) {
  if (!isValidGoogleChatWebhook(webhookUrl)) {
    throw new Error('URL de webhook inválida. Use um webhook HTTPS oficial do Google Chat (https://chat.googleapis.com/...).');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Google Chat retornou HTTP ${res.status}${body ? `: ${body.slice(0, 140)}` : ''}`);
    }
  } finally {
    clearTimeout(timeout);
  }
}

export function encryptWebhook(url) {
  return encryptSecret(String(url || '').trim());
}

export function decryptWebhook(cipher) {
  if (!cipher) return '';
  try {
    return decryptSecret(cipher);
  } catch {
    return '';
  }
}

function diffDaysFromToday(isoDate) {
  if (!isoDate) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = String(isoDate).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  const targetUtc = Date.UTC(y, m - 1, d);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

export async function buildFinancialOverview(monthKeyInput) {
  await ensureFinancialTables();
  await refreshUsdBrlRate({ force: false }).catch(() => {});
  const settings = await getFinancialSettingsRaw();
  const monthKey = isValidMonthKey(monthKeyInput) ? monthKeyInput : getCurrentMonthKey();

  const { rows: toolRows } = await query(
    `SELECT * FROM fin_tools ORDER BY CASE WHEN status IN ('active','trial') THEN 0 ELSE 1 END, name ASC`
  );

  const { rows: monthPaymentRows } = await query(
    `SELECT * FROM fin_monthly_payments WHERE competence_month = ?`,
    [monthKey]
  );
  const paymentByToolId = new Map(monthPaymentRows.map((p) => [p.tool_id, p]));

  const { rows: monthRechargeRows } = await query(
    `SELECT r.*, t.name AS tool_name, t.category AS tool_category, t.card_label AS tool_card_label, t.responsible_name AS tool_responsible
       FROM fin_credit_recharges r
       INNER JOIN fin_tools t ON t.id = r.tool_id
      WHERE r.competence_month = ?
      ORDER BY r.recharged_at DESC, r.created_at DESC`,
    [monthKey]
  );

  const recharges = monthRechargeRows.map((r) => ({
    id: r.id,
    toolId: r.tool_id,
    toolName: r.tool_name,
    category: r.tool_category || 'other',
    competenceMonth: r.competence_month,
    rechargedAt: r.recharged_at ? new Date(r.recharged_at).toISOString().slice(0, 10) : null,
    amount: Number(r.amount || 0),
    currency: r.currency || 'BRL',
    exchangeRate: Number(r.exchange_rate || 1),
    amountBrl: Number(r.amount_brl || 0),
    paymentMethod: r.payment_method || 'credit_card',
    cardLast4: r.card_last4 || '',
    cardLabel: r.tool_card_label || '',
    responsibleName: r.tool_responsible || '',
    invoiceUrl: r.invoice_url || '',
    invoiceReceived: Boolean(r.invoice_received),
    notes: r.notes || '',
    createdBy: r.created_by || null,
  }));

  const tools = toolRows.map((r) => toToolDto(r, settings));
  const alertDaysBefore = Number(settings.alert_days_before || 3);

  const entries = [];
  for (const row of toolRows) {
    const payment = paymentByToolId.get(row.id) || null;
    const isActive = row.status === 'active' || row.status === 'trial';
    const dueDate = computeDueDateForMonth(row, monthKey);

    // Ferramentas canceladas/pausadas só entram no mês se tiverem pagamento registrado naquele mês
    if (!isActive && !payment) continue;
    // Ferramentas anuais/avulsas só entram no mês do vencimento (ou se já houver pagamento lançado)
    if (!dueDate && !payment) continue;

    const expectedAmount = Number(row.amount || 0);
    const expectedBrl = convertToBrl(
      expectedAmount,
      row.currency,
      settings.usd_brl_rate,
      row.payment_method,
      settings.card_iof_percent
    );

    const isPaid = payment?.status === 'paid';
    const effectiveDueDate = payment?.due_date
      ? new Date(payment.due_date).toISOString().slice(0, 10)
      : dueDate;
    const daysUntilDue = diffDaysFromToday(effectiveDueDate);

    let computedStatus = 'pending';
    if (isPaid) {
      computedStatus = 'paid';
    } else if (daysUntilDue !== null && daysUntilDue < 0) {
      computedStatus = 'overdue';
    } else if (daysUntilDue !== null && daysUntilDue <= alertDaysBefore) {
      computedStatus = 'due_soon';
    }

    const paidAmount = payment?.paid_amount !== null && payment?.paid_amount !== undefined
      ? Number(payment.paid_amount)
      : null;
    const paidAmountBrl = payment?.paid_amount_brl !== null && payment?.paid_amount_brl !== undefined
      ? Number(payment.paid_amount_brl)
      : null;

    entries.push({
      toolId: row.id,
      paymentId: payment?.id || null,
      competenceMonth: monthKey,
      name: row.name,
      category: row.category || 'other',
      costType: row.cost_type || 'fixed',
      planName: row.plan_name || '',
      billingCycle: row.billing_cycle || 'monthly',
      currency: row.currency || 'BRL',
      expectedAmount,
      expectedAmountBrl: expectedBrl,
      paidAmount,
      paidAmountBrl,
      effectiveBrl: isPaid && paidAmountBrl !== null ? paidAmountBrl : expectedBrl,
      dueDate: effectiveDueDate,
      daysUntilDue,
      status: computedStatus,
      isPaid,
      paidAt: payment?.paid_at || null,
      paymentMethod: payment?.payment_method || row.payment_method || 'credit_card',
      cardLast4: payment?.card_last4 || row.card_last4 || '',
      cardLabel: row.card_label || '',
      responsibleName: row.responsible_name || '',
      responsibleGchatId: row.responsible_gchat_id || '',
      billingUrl: row.billing_url || '',
      invoiceUrl: payment?.invoice_url || '',
      invoiceReceived: Boolean(payment?.invoice_received),
      notes: payment?.notes || row.notes || '',
      confirmedBy: payment?.confirmed_by || null,
    });
  }

  // Ordenação inteligente: atrasados -> vencendo em breve -> pendentes (por dia) -> pagos
  const statusOrder = { overdue: 0, due_soon: 1, pending: 2, paid: 3 };
  entries.sort((a, b) => {
    const diff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
    if (diff !== 0) return diff;
    return String(a.dueDate || '9999-12-31').localeCompare(String(b.dueDate || '9999-12-31'));
  });

  // KPIs do mês
  let totalExpectedBrl = 0;
  let totalExpectedUsd = 0;
  let totalPaidBrl = 0;
  let totalPendingBrl = 0;
  let totalOverdueBrl = 0;
  let next7DaysBrl = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let overdueCount = 0;
  let dueSoonCount = 0;

  for (const e of entries) {
    totalExpectedBrl += e.effectiveBrl;
    if (e.currency === 'USD') totalExpectedUsd += e.expectedAmount;
    if (e.isPaid) {
      totalPaidBrl += e.effectiveBrl;
      paidCount += 1;
    } else {
      totalPendingBrl += e.effectiveBrl;
      pendingCount += 1;
      if (e.status === 'overdue') {
        totalOverdueBrl += e.effectiveBrl;
        overdueCount += 1;
      } else if (e.status === 'due_soon') {
        dueSoonCount += 1;
      }
      if (e.daysUntilDue !== null && e.daysUntilDue >= 0 && e.daysUntilDue <= 7) {
        next7DaysBrl += e.effectiveBrl;
      }
    }
  }

  let rechargesBrl = 0;
  let rechargesUsd = 0;
  for (const r of recharges) {
    rechargesBrl += r.amountBrl;
    totalExpectedBrl += r.amountBrl;
    totalPaidBrl += r.amountBrl;
    if (r.currency === 'USD') {
      rechargesUsd += r.amount;
      totalExpectedUsd += r.amount;
    }
  }

  // Projeção anual com base nas ferramentas ativas (exclui avulsas e pré-pagas sem valor fixo)
  const annualProjectionBrl = tools
    .filter((t) => t.status === 'active' || t.status === 'trial')
    .reduce((acc, t) => {
      if (t.billingCycle === 'annual') return acc + t.amountBrl;
      if (t.billingCycle === 'one_time' || t.billingCycle === 'prepaid') return acc;
      return acc + t.amountBrl * 12;
    }, 0);

  // Breakdown por Categoria (assinaturas + recargas)
  const byCategoryMap = new Map();
  for (const e of entries) {
    const cur = byCategoryMap.get(e.category) || { category: e.category, totalBrl: 0, count: 0 };
    cur.totalBrl = Number((cur.totalBrl + e.effectiveBrl).toFixed(2));
    cur.count += 1;
    byCategoryMap.set(e.category, cur);
  }
  for (const r of recharges) {
    const cur = byCategoryMap.get(r.category) || { category: r.category, totalBrl: 0, count: 0 };
    cur.totalBrl = Number((cur.totalBrl + r.amountBrl).toFixed(2));
    cur.count += 1;
    byCategoryMap.set(r.category, cur);
  }
  const byCategory = Array.from(byCategoryMap.values()).sort((a, b) => b.totalBrl - a.totalBrl);

  // Breakdown por Cartão / Forma de Pagamento (conferência de fatura — assinaturas + recargas!)
  const byMethodMap = new Map();
  const addMethodBucket = ({ paymentMethod, cardLast4, cardLabel, amountBrl, isPaid }) => {
    const key =
      paymentMethod === 'credit_card'
        ? `credit_card:${cardLast4 || 'sem-final'}`
        : paymentMethod;
    const label =
      paymentMethod === 'credit_card'
        ? cardLast4
          ? `Cartão •••• ${cardLast4}${cardLabel ? ` (${cardLabel})` : ''}`
          : cardLabel || 'Cartão de Crédito'
        : paymentMethod === 'boleto'
          ? 'Boleto'
          : paymentMethod === 'pix'
            ? 'PIX'
            : 'Débito Automático';
    const cur = byMethodMap.get(key) || {
      key,
      paymentMethod,
      cardLast4: cardLast4 || '',
      label,
      totalBrl: 0,
      paidBrl: 0,
      pendingBrl: 0,
      count: 0,
    };
    cur.totalBrl = Number((cur.totalBrl + amountBrl).toFixed(2));
    if (isPaid) cur.paidBrl = Number((cur.paidBrl + amountBrl).toFixed(2));
    else cur.pendingBrl = Number((cur.pendingBrl + amountBrl).toFixed(2));
    cur.count += 1;
    byMethodMap.set(key, cur);
  };
  for (const e of entries) {
    addMethodBucket({
      paymentMethod: e.paymentMethod,
      cardLast4: e.cardLast4,
      cardLabel: e.cardLabel,
      amountBrl: e.effectiveBrl,
      isPaid: e.isPaid,
    });
  }
  for (const r of recharges) {
    addMethodBucket({
      paymentMethod: r.paymentMethod,
      cardLast4: r.cardLast4,
      cardLabel: r.cardLabel,
      amountBrl: r.amountBrl,
      isPaid: true,
    });
  }
  const byPaymentMethod = Array.from(byMethodMap.values()).sort((a, b) => b.totalBrl - a.totalBrl);

  // Série dos últimos 6 meses (pagos reais + recargas vs previsto do mês atual)
  const historyMonths = [];
  for (let i = 5; i >= 0; i -= 1) {
    historyMonths.push(addMonths(monthKey, -i));
  }
  const { rows: histRows } = await query(
    `SELECT competence_month,
            SUM(CASE WHEN status = 'paid' THEN COALESCE(paid_amount_brl, 0) ELSE 0 END) AS paid_brl,
            COUNT(CASE WHEN status = 'paid' THEN 1 END) AS paid_count
       FROM fin_monthly_payments
      WHERE competence_month IN (?, ?, ?, ?, ?, ?)
      GROUP BY competence_month`,
    historyMonths
  );
  const { rows: histRechargeRows } = await query(
    `SELECT competence_month,
            SUM(COALESCE(amount_brl, 0)) AS recharge_brl,
            COUNT(*) AS recharge_count
       FROM fin_credit_recharges
      WHERE competence_month IN (?, ?, ?, ?, ?, ?)
      GROUP BY competence_month`,
    historyMonths
  );
  const histMap = new Map(histRows.map((r) => [r.competence_month, r]));
  const histRechMap = new Map(histRechargeRows.map((r) => [r.competence_month, r]));

  const monthlySeries = historyMonths.map((mk) => {
    const h = histMap.get(mk);
    const hr = histRechMap.get(mk);
    const paid = Number(h?.paid_brl || 0) + Number(hr?.recharge_brl || 0);
    const expected = mk === monthKey ? Number(totalExpectedBrl.toFixed(2)) : Number(paid.toFixed(2));
    return {
      month: mk,
      paidBrl: Number(paid.toFixed(2)),
      expectedBrl: expected,
      paidCount: Number(h?.paid_count || 0) + Number(hr?.recharge_count || 0),
    };
  });

  const { rows: userRows } = await query(
    `SELECT id, name, email, gchat_user_id
       FROM users
      WHERE status = 'active'
      ORDER BY name ASC`
  ).catch(() => ({ rows: [] }));

  const responsibles = userRows.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    gchatUserId: u.gchat_user_id || '',
  }));

  return {
    month: monthKey,
    settings: toSettingsDto(settings),
    responsibles,
    summary: {
      totalExpectedBrl: Number(totalExpectedBrl.toFixed(2)),
      totalExpectedUsd: Number(totalExpectedUsd.toFixed(2)),
      totalPaidBrl: Number(totalPaidBrl.toFixed(2)),
      totalPendingBrl: Number(totalPendingBrl.toFixed(2)),
      totalOverdueBrl: Number(totalOverdueBrl.toFixed(2)),
      next7DaysBrl: Number(next7DaysBrl.toFixed(2)),
      annualProjectionBrl: Number(annualProjectionBrl.toFixed(2)),
      rechargesBrl: Number(rechargesBrl.toFixed(2)),
      rechargesUsd: Number(rechargesUsd.toFixed(2)),
      rechargesCount: recharges.length,
      totalCount: entries.length,
      paidCount,
      pendingCount,
      overdueCount,
      dueSoonCount,
      paidPercent: totalExpectedBrl > 0 ? Number(((totalPaidBrl / totalExpectedBrl) * 100).toFixed(1)) : 0,
    },
    entries,
    recharges,
    tools,
    byCategory,
    byPaymentMethod,
    monthlySeries,
  };
}

function formatBrl(v) {
  return `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDateBr(isoDate) {
  if (!isoDate) return '—';
  const [y, m, d] = String(isoDate).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export async function runDueDateAlerts({ force = false } = {}) {
  await ensureFinancialTables();
  const settings = await getFinancialSettingsRaw();

  if (!force && !settings.alerts_enabled) {
    return { sent: false, reason: 'disabled' };
  }

  const webhook = decryptWebhook(settings.encrypted_gchat_webhook);
  if (!webhook) {
    if (force) throw new Error('Webhook do Google Chat não configurado nas configurações do Financeiro.');
    return { sent: false, reason: 'no_webhook' };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  if (!force && settings.last_alert_date && new Date(settings.last_alert_date).toISOString().slice(0, 10) === todayIso) {
    return { sent: false, reason: 'already_sent_today' };
  }

  const overview = await buildFinancialOverview(getCurrentMonthKey());
  const alertEntries = overview.entries.filter((e) => !e.isPaid && (e.status === 'overdue' || e.status === 'due_soon'));

  if (alertEntries.length === 0) {
    return { sent: false, reason: 'no_due_items', count: 0 };
  }

  const defaultMention = formatGchatMention(settings.default_gchat_user_id);
  const overdue = alertEntries.filter((e) => e.status === 'overdue');
  const dueSoon = alertEntries.filter((e) => e.status === 'due_soon');

  const lines = [
    `💰 *TechOps Financeiro — Alerta de Vencimentos*`,
    `Competência: *${overview.month}* | Cotação USD: *R$ ${overview.settings.usdBrlRate.toFixed(2)}*`,
    '',
  ];

  const formatEntryLine = (e) => {
    const mention = formatGchatMention(e.responsibleGchatId) || defaultMention;
    const respLabel = e.responsibleName ? ` • Resp: ${e.responsibleName}` : '';
    const mentionStr = mention ? ` ${mention}` : '';
    const pmStr =
      e.paymentMethod === 'credit_card'
        ? `Cartão${e.cardLast4 ? ` •••• ${e.cardLast4}` : ''}`
        : e.paymentMethod === 'boleto'
          ? 'Boleto'
          : e.paymentMethod === 'pix'
            ? 'PIX'
            : 'Débito';
    const usdNote = e.currency === 'USD' ? ` (US$ ${e.expectedAmount.toFixed(2)})` : '';
    const when =
      e.daysUntilDue === 0
        ? 'Vence HOJE'
        : e.daysUntilDue < 0
          ? `Atrasado há ${Math.abs(e.daysUntilDue)}d (${formatDateBr(e.dueDate)})`
          : `Vence em ${e.daysUntilDue}d (${formatDateBr(e.dueDate)})`;
    return `• *${e.name}* — ${formatBrl(e.expectedAmountBrl)}${usdNote} | ${pmStr} | ${when}${respLabel}${mentionStr}`;
  };

  if (overdue.length > 0) {
    lines.push(`🔴 *Em atraso (${overdue.length}):*`);
    for (const e of overdue) lines.push(formatEntryLine(e));
    lines.push('');
  }

  if (dueSoon.length > 0) {
    lines.push(`🟡 *Vencendo nos próximos ${overview.settings.alertDaysBefore} dias (${dueSoon.length}):*`);
    for (const e of dueSoon) lines.push(formatEntryLine(e));
    lines.push('');
  }

  const totalAlertBrl = alertEntries.reduce((s, e) => s + e.effectiveBrl, 0);
  lines.push(`*Total pendente em alerta:* ${formatBrl(totalAlertBrl)}`);
  lines.push(`Acesse *TechOps → Administração → Financeiro* para confirmar o pagamento.`);

  await sendGoogleChatMessage(webhook, lines.join('\n'));
  await query(`UPDATE fin_settings SET last_alert_date = CURDATE() WHERE id = 'default'`);

  return { sent: true, count: alertEntries.length };
}

export async function rescheduleFinancialAlerts() {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
  }
  try {
    const settings = await getFinancialSettingsRaw();
    const hour = Math.max(0, Math.min(23, Number(settings.alert_hour_brt ?? 8)));
    const minute = Math.max(0, Math.min(59, Number(settings.alert_minute_brt ?? 30)));
    const expr = `${minute} ${hour} * * *`;
    cronJob = cron.schedule(
      expr,
      () => {
        void runDueDateAlerts({ force: false }).catch((err) => {
          console.error('[financial] Erro no alerta diário do Google Chat:', err.message);
        });
      },
      { timezone: 'America/Sao_Paulo' }
    );
    console.log(
      `[financial] Alerta diário de vencimentos agendado para ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} BRT (habilitado: ${Boolean(settings.alerts_enabled)}).`
    );
  } catch (err) {
    console.error('[financial] Erro ao agendar alertas financeiros:', err.message);
  }
}
