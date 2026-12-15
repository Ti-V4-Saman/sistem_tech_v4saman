import { Router } from 'express';
import { query } from '../../db/pool.js';
import { authenticate } from '../../middleware/auth.js';
import { audit } from '../../middleware/audit.js';
import { asyncHandler, created, HttpError, ok } from '../../utils/http.js';
import { createId } from '../../utils/id.js';
import {
  VALID_BILLING_CYCLES,
  VALID_CATEGORIES,
  VALID_COST_TYPES,
  VALID_CURRENCIES,
  VALID_PAYMENT_METHODS,
  VALID_TOOL_STATUS,
  buildFinancialOverview,
  computeDueDateForMonth,
  convertToBrl,
  decryptWebhook,
  encryptWebhook,
  ensureFinancialTables,
  formatGchatMention,
  getCurrentMonthKey,
  getFinancialSettingsRaw,
  isValidGoogleChatWebhook,
  isValidMonthKey,
  normalizeGchatUserId,
  refreshUsdBrlRate,
  rescheduleFinancialAlerts,
  runDueDateAlerts,
  sendGoogleChatMessage,
  toSettingsDto,
  toToolDto,
} from './financial.service.js';

function requireSuperAdmin(req, _res, next) {
  if (req.user?.access_role_slug === 'super-admin') return next();
  return next(new HttpError(403, 'Acesso restrito a super administradores.'));
}

function clampNum(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeSafeUrl(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  try {
    const parsed = new URL(str.startsWith('http://') || str.startsWith('https://') ? str : `https://${str}`);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString().slice(0, 512);
  } catch {
    return null;
  }
}

function sanitizeLast4(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return null;
  return digits.slice(-4);
}

function sanitizeDateIso(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  return str;
}

async function syncUserGchatId({ responsibleUserId, responsibleName, responsibleGchatId }) {
  const normGchat = normalizeGchatUserId(responsibleGchatId);
  let targetUser = null;

  if (responsibleUserId) {
    const { rows } = await query(
      `SELECT id, name, gchat_user_id FROM users WHERE id = ? LIMIT 1`,
      [String(responsibleUserId).trim()]
    ).catch(() => ({ rows: [] }));
    targetUser = rows[0] || null;
  } else if (responsibleName) {
    const { rows } = await query(
      `SELECT id, name, gchat_user_id FROM users WHERE LOWER(name) = LOWER(?) LIMIT 1`,
      [String(responsibleName).trim()]
    ).catch(() => ({ rows: [] }));
    targetUser = rows[0] || null;
  }

  if (!targetUser) return normGchat || null;

  if (normGchat) {
    if (targetUser.gchat_user_id !== normGchat) {
      await query(`UPDATE users SET gchat_user_id = ? WHERE id = ?`, [normGchat, targetUser.id]).catch(() => {});
    }
    // Preenche automaticamente outras ferramentas desse mesmo responsável que estavam sem ID
    await query(
      `UPDATE fin_tools SET responsible_gchat_id = ? WHERE LOWER(responsible_name) = LOWER(?) AND (responsible_gchat_id IS NULL OR responsible_gchat_id = '')`,
      [normGchat, targetUser.name]
    ).catch(() => {});
    return normGchat;
  }

  return targetUser.gchat_user_id || null;
}

export const financialRoutes = Router();
financialRoutes.use(authenticate, requireSuperAdmin);

// Visão geral do mês (KPIs, entradas do mês, ferramentas, categorias, cartões e série 6 meses)
financialRoutes.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const month = String(req.query?.month || getCurrentMonthKey()).trim();
    const overview = await buildFinancialOverview(month);
    return ok(res, overview);
  })
);

// Atualiza cotação USD/BRL sob demanda
financialRoutes.post(
  '/exchange-rate/refresh',
  asyncHandler(async (_req, res) => {
    const rate = await refreshUsdBrlRate({ force: true });
    const settings = await getFinancialSettingsRaw();
    return ok(res, {
      usdBrlRate: rate,
      settings: toSettingsDto(settings),
    });
  })
);

// Cadastrar nova ferramenta / assinatura
financialRoutes.post(
  '/tools',
  asyncHandler(async (req, res) => {
    await ensureFinancialTables();
    const body = req.body || {};

    const name = String(body.name || '').trim().slice(0, 180);
    if (!name) throw new HttpError(400, 'Informe o nome da ferramenta.');

    const category = VALID_CATEGORIES.has(body.category) ? body.category : 'other';
    const costType = VALID_COST_TYPES.has(body.costType) ? body.costType : 'fixed';
    const amount = Number(clampNum(body.amount, 0, 9_999_999, 0).toFixed(2));
    const currency = VALID_CURRENCIES.has(String(body.currency || '').toUpperCase())
      ? String(body.currency).toUpperCase()
      : 'BRL';
    const billingCycle = VALID_BILLING_CYCLES.has(body.billingCycle) ? body.billingCycle : 'monthly';
    const planName = String(body.planName || '').trim().slice(0, 180) || null;
    const dueDay =
      body.dueDay !== undefined && body.dueDay !== null && body.dueDay !== ''
        ? Math.floor(clampNum(body.dueDay, 1, 31, 10))
        : null;
    const renewalDate = sanitizeDateIso(body.renewalDate);
    const paymentMethod = VALID_PAYMENT_METHODS.has(body.paymentMethod) ? body.paymentMethod : 'credit_card';
    const cardLast4 = paymentMethod === 'credit_card' ? sanitizeLast4(body.cardLast4) : null;
    const cardLabel =
      paymentMethod === 'credit_card' ? String(body.cardLabel || '').trim().slice(0, 80) || null : null;
    const responsibleName = String(body.responsibleName || '').trim().slice(0, 120) || null;
    const responsibleGchatId = await syncUserGchatId({
      responsibleUserId: body.responsibleUserId,
      responsibleName,
      responsibleGchatId: body.responsibleGchatId,
    });
    const billingUrl = sanitizeSafeUrl(body.billingUrl);
    const accountEmail = String(body.accountEmail || '').trim().slice(0, 180) || null;
    const status = VALID_TOOL_STATUS.has(body.status) ? body.status : 'active';
    const notes = String(body.notes || '').trim().slice(0, 2000) || null;

    const id = createId();
    await query(
      `INSERT INTO fin_tools
        (id, name, category, cost_type, amount, currency, billing_cycle, plan_name, due_day, renewal_date, payment_method, card_last4, card_label, responsible_name, responsible_gchat_id, billing_url, account_email, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        name,
        category,
        costType,
        amount,
        currency,
        billingCycle,
        planName,
        dueDay,
        renewalDate,
        paymentMethod,
        cardLast4,
        cardLabel,
        responsibleName,
        responsibleGchatId,
        billingUrl,
        accountEmail,
        status,
        notes,
      ]
    );

    const settings = await getFinancialSettingsRaw();
    const { rows } = await query(`SELECT * FROM fin_tools WHERE id = ? LIMIT 1`, [id]);
    await audit(req, 'financial.tool.create', 'fin_tools', id, { name, currency, amount });
    return created(res, toToolDto(rows[0], settings));
  })
);

// Editar ferramenta / assinatura
financialRoutes.patch(
  '/tools/:id',
  asyncHandler(async (req, res) => {
    await ensureFinancialTables();
    const { id } = req.params;
    const { rows: existingRows } = await query(`SELECT * FROM fin_tools WHERE id = ? LIMIT 1`, [id]);
    if (!existingRows[0]) throw new HttpError(404, 'Ferramenta não encontrada.');

    const cur = existingRows[0];
    const body = req.body || {};

    const name = body.name !== undefined ? String(body.name || '').trim().slice(0, 180) : cur.name;
    if (!name) throw new HttpError(400, 'Nome da ferramenta não pode ser vazio.');

    const category = body.category !== undefined && VALID_CATEGORIES.has(body.category) ? body.category : cur.category;
    const costType = body.costType !== undefined && VALID_COST_TYPES.has(body.costType) ? body.costType : cur.cost_type;
    const amount =
      body.amount !== undefined
        ? Number(clampNum(body.amount, 0, 9_999_999, Number(cur.amount)).toFixed(2))
        : Number(cur.amount);
    const currency =
      body.currency !== undefined && VALID_CURRENCIES.has(String(body.currency).toUpperCase())
        ? String(body.currency).toUpperCase()
        : cur.currency;
    const billingCycle =
      body.billingCycle !== undefined && VALID_BILLING_CYCLES.has(body.billingCycle)
        ? body.billingCycle
        : cur.billing_cycle;
    const planName =
      body.planName !== undefined ? String(body.planName || '').trim().slice(0, 180) || null : cur.plan_name;
    const dueDay =
      body.dueDay !== undefined
        ? body.dueDay === '' || body.dueDay === null
          ? null
          : Math.floor(clampNum(body.dueDay, 1, 31, 10))
        : cur.due_day;
    const renewalDate =
      body.renewalDate !== undefined ? sanitizeDateIso(body.renewalDate) : cur.renewal_date;
    const paymentMethod =
      body.paymentMethod !== undefined && VALID_PAYMENT_METHODS.has(body.paymentMethod)
        ? body.paymentMethod
        : cur.payment_method;
    const cardLast4 =
      paymentMethod === 'credit_card'
        ? body.cardLast4 !== undefined
          ? sanitizeLast4(body.cardLast4)
          : cur.card_last4
        : null;
    const cardLabel =
      paymentMethod === 'credit_card'
        ? body.cardLabel !== undefined
          ? String(body.cardLabel || '').trim().slice(0, 80) || null
          : cur.card_label
        : null;
    const responsibleName =
      body.responsibleName !== undefined
        ? String(body.responsibleName || '').trim().slice(0, 120) || null
        : cur.responsible_name;
    const responsibleGchatId =
      body.responsibleGchatId !== undefined || body.responsibleUserId !== undefined
        ? await syncUserGchatId({
            responsibleUserId: body.responsibleUserId,
            responsibleName,
            responsibleGchatId: body.responsibleGchatId,
          })
        : cur.responsible_gchat_id;
    const billingUrl =
      body.billingUrl !== undefined ? sanitizeSafeUrl(body.billingUrl) : cur.billing_url;
    const accountEmail =
      body.accountEmail !== undefined
        ? String(body.accountEmail || '').trim().slice(0, 180) || null
        : cur.account_email;
    const status =
      body.status !== undefined && VALID_TOOL_STATUS.has(body.status) ? body.status : cur.status;
    const notes =
      body.notes !== undefined ? String(body.notes || '').trim().slice(0, 2000) || null : cur.notes;

    await query(
      `UPDATE fin_tools
          SET name = ?, category = ?, cost_type = ?, amount = ?, currency = ?, billing_cycle = ?,
              plan_name = ?, due_day = ?, renewal_date = ?, payment_method = ?, card_last4 = ?,
              card_label = ?, responsible_name = ?, responsible_gchat_id = ?, billing_url = ?,
              account_email = ?, status = ?, notes = ?
        WHERE id = ?`,
      [
        name,
        category,
        costType,
        amount,
        currency,
        billingCycle,
        planName,
        dueDay,
        renewalDate,
        paymentMethod,
        cardLast4,
        cardLabel,
        responsibleName,
        responsibleGchatId,
        billingUrl,
        accountEmail,
        status,
        notes,
        id,
      ]
    );

    const settings = await getFinancialSettingsRaw();
    const { rows } = await query(`SELECT * FROM fin_tools WHERE id = ? LIMIT 1`, [id]);
    await audit(req, 'financial.tool.update', 'fin_tools', id, { name, status });
    return ok(res, toToolDto(rows[0], settings));
  })
);

// Excluir ferramenta
financialRoutes.delete(
  '/tools/:id',
  asyncHandler(async (req, res) => {
    await ensureFinancialTables();
    const { id } = req.params;
    const { rows } = await query(`SELECT name FROM fin_tools WHERE id = ? LIMIT 1`, [id]);
    if (!rows[0]) throw new HttpError(404, 'Ferramenta não encontrada.');
    await query(`DELETE FROM fin_tools WHERE id = ?`, [id]);
    await audit(req, 'financial.tool.delete', 'fin_tools', id, { name: rows[0].name });
    return ok(res, { deleted: true });
  })
);

// Confirmar pagamento (ou estornar para pendente) de uma ferramenta em um mês específico
financialRoutes.post(
  '/payments/confirm',
  asyncHandler(async (req, res) => {
    await ensureFinancialTables();
    const body = req.body || {};
    const toolId = String(body.toolId || '').trim();
    const month = String(body.month || getCurrentMonthKey()).trim();
    if (!toolId) throw new HttpError(400, 'Informe a ferramenta.');
    if (!isValidMonthKey(month)) throw new HttpError(400, 'Competência inválida (use YYYY-MM).');

    const { rows: toolRows } = await query(`SELECT * FROM fin_tools WHERE id = ? LIMIT 1`, [toolId]);
    if (!toolRows[0]) throw new HttpError(404, 'Ferramenta não encontrada.');
    const tool = toolRows[0];
    const settings = await getFinancialSettingsRaw();

    const paidAmount =
      body.paidAmount !== undefined && body.paidAmount !== null && body.paidAmount !== ''
        ? Number(clampNum(body.paidAmount, 0, 9_999_999, Number(tool.amount)).toFixed(2))
        : Number(tool.amount || 0);

    const currency = VALID_CURRENCIES.has(String(body.currency || '').toUpperCase())
      ? String(body.currency).toUpperCase()
      : tool.currency || 'BRL';

    const paymentMethod = VALID_PAYMENT_METHODS.has(body.paymentMethod)
      ? body.paymentMethod
      : tool.payment_method || 'credit_card';

    const cardLast4 =
      paymentMethod === 'credit_card'
        ? sanitizeLast4(body.cardLast4 !== undefined ? body.cardLast4 : tool.card_last4)
        : null;

    const exchangeRate =
      currency === 'USD'
        ? Number(clampNum(body.exchangeRate, 1, 20, Number(settings.usd_brl_rate || 5.5)).toFixed(4))
        : 1.0;

    const paidAmountBrl =
      body.paidAmountBrl !== undefined && body.paidAmountBrl !== null && body.paidAmountBrl !== ''
        ? Number(clampNum(body.paidAmountBrl, 0, 99_999_999, 0).toFixed(2))
        : convertToBrl(paidAmount, currency, exchangeRate, paymentMethod, settings.card_iof_percent);

    const dueDate = sanitizeDateIso(body.dueDate) || computeDueDateForMonth(tool, month);
    const paidAtIso = sanitizeDateIso(body.paidAt);
    const invoiceUrl = sanitizeSafeUrl(body.invoiceUrl);
    const invoiceReceived = Boolean(body.invoiceReceived);
    const notes = String(body.notes || '').trim().slice(0, 1000) || null;
    const confirmedBy = req.user?.email || req.user?.name || 'super-admin';

    const { rows: existing } = await query(
      `SELECT id FROM fin_monthly_payments WHERE tool_id = ? AND competence_month = ? LIMIT 1`,
      [toolId, month]
    );

    if (existing[0]) {
      await query(
        `UPDATE fin_monthly_payments
            SET status = 'paid', expected_amount = ?, paid_amount = ?, currency = ?,
                exchange_rate = ?, paid_amount_brl = ?, due_date = ?,
                paid_at = COALESCE(?, UTC_TIMESTAMP()), payment_method = ?, card_last4 = ?,
                invoice_url = ?, invoice_received = ?, notes = ?, confirmed_by = ?
          WHERE id = ?`,
        [
          Number(tool.amount || 0),
          paidAmount,
          currency,
          exchangeRate,
          paidAmountBrl,
          dueDate,
          paidAtIso ? `${paidAtIso} 12:00:00` : null,
          paymentMethod,
          cardLast4,
          invoiceUrl,
          invoiceReceived ? 1 : 0,
          notes,
          confirmedBy,
          existing[0].id,
        ]
      );
    } else {
      await query(
        `INSERT INTO fin_monthly_payments
          (id, tool_id, competence_month, status, expected_amount, paid_amount, currency, exchange_rate, paid_amount_brl, due_date, paid_at, payment_method, card_last4, invoice_url, invoice_received, notes, confirmed_by)
         VALUES (?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?, COALESCE(?, UTC_TIMESTAMP()), ?, ?, ?, ?, ?, ?)`,
        [
          createId(),
          toolId,
          month,
          Number(tool.amount || 0),
          paidAmount,
          currency,
          exchangeRate,
          paidAmountBrl,
          dueDate,
          paidAtIso ? `${paidAtIso} 12:00:00` : null,
          paymentMethod,
          cardLast4,
          invoiceUrl,
          invoiceReceived ? 1 : 0,
          notes,
          confirmedBy,
        ]
      );
    }

    await audit(req, 'financial.payment.confirm', 'fin_monthly_payments', `${toolId}:${month}`, {
      toolName: tool.name,
      month,
      paidAmountBrl,
    });
    return ok(res, { confirmed: true, toolId, month, paidAmountBrl });
  })
);

// Estornar / desmarcar pagamento de um mês
financialRoutes.post(
  '/payments/unconfirm',
  asyncHandler(async (req, res) => {
    await ensureFinancialTables();
    const toolId = String(req.body?.toolId || '').trim();
    const month = String(req.body?.month || getCurrentMonthKey()).trim();
    if (!toolId || !isValidMonthKey(month)) {
      throw new HttpError(400, 'Informe ferramenta e competência válidas.');
    }
    await query(
      `DELETE FROM fin_monthly_payments WHERE tool_id = ? AND competence_month = ?`,
      [toolId, month]
    );
    await audit(req, 'financial.payment.unconfirm', 'fin_monthly_payments', `${toolId}:${month}`, { month });
    return ok(res, { unconfirmed: true });
  })
);

// Atualizar configurações do Financeiro (Cotação, IOF, Google Chat)
financialRoutes.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const cur = await getFinancialSettingsRaw();
    const body = req.body || {};

    const usdBrlAuto = body.usdBrlAuto !== undefined ? Boolean(body.usdBrlAuto) : Boolean(cur.usd_brl_auto);
    const usdBrlRate =
      body.usdBrlRate !== undefined
        ? Number(clampNum(body.usdBrlRate, 1, 20, Number(cur.usd_brl_rate)).toFixed(4))
        : Number(cur.usd_brl_rate);
    const cardIofPercent =
      body.cardIofPercent !== undefined
        ? Number(clampNum(body.cardIofPercent, 0, 20, Number(cur.card_iof_percent)).toFixed(2))
        : Number(cur.card_iof_percent);
    const alertsEnabled = body.alertsEnabled !== undefined ? Boolean(body.alertsEnabled) : Boolean(cur.alerts_enabled);
    const alertDaysBefore =
      body.alertDaysBefore !== undefined
        ? Math.floor(clampNum(body.alertDaysBefore, 0, 15, Number(cur.alert_days_before)))
        : Number(cur.alert_days_before);
    const alertHourBrt =
      body.alertHourBrt !== undefined
        ? Math.floor(clampNum(body.alertHourBrt, 0, 23, Number(cur.alert_hour_brt)))
        : Number(cur.alert_hour_brt);
    const alertMinuteBrt =
      body.alertMinuteBrt !== undefined
        ? Math.floor(clampNum(body.alertMinuteBrt, 0, 59, Number(cur.alert_minute_brt)))
        : Number(cur.alert_minute_brt);
    const defaultGchatUserId =
      body.defaultGchatUserId !== undefined
        ? normalizeGchatUserId(body.defaultGchatUserId) || null
        : cur.default_gchat_user_id;

    let encryptedWebhook = cur.encrypted_gchat_webhook;
    if (body.clearGchatWebhook) {
      encryptedWebhook = null;
    } else if (body.gchatWebhook !== undefined && String(body.gchatWebhook).trim() !== '') {
      const cleanUrl = String(body.gchatWebhook).trim();
      if (!isValidGoogleChatWebhook(cleanUrl)) {
        throw new HttpError(400, 'URL de webhook inválida. Use um webhook oficial https://chat.googleapis.com/...');
      }
      encryptedWebhook = encryptWebhook(cleanUrl);
    }

    await query(
      `UPDATE fin_settings
          SET usd_brl_rate = ?, usd_brl_auto = ?, card_iof_percent = ?,
              alerts_enabled = ?, alert_days_before = ?, alert_hour_brt = ?, alert_minute_brt = ?,
              encrypted_gchat_webhook = ?, default_gchat_user_id = ?
        WHERE id = 'default'`,
      [
        usdBrlRate,
        usdBrlAuto ? 1 : 0,
        cardIofPercent,
        alertsEnabled ? 1 : 0,
        alertDaysBefore,
        alertHourBrt,
        alertMinuteBrt,
        encryptedWebhook,
        defaultGchatUserId,
      ]
    );

    await rescheduleFinancialAlerts();
    const updated = await getFinancialSettingsRaw();
    await audit(req, 'financial.settings.update', 'fin_settings', 'default', {
      alertsEnabled,
      alertDaysBefore,
      usdBrlAuto,
    });
    return ok(res, toSettingsDto(updated));
  })
);

// Testar envio no Google Chat
financialRoutes.post(
  '/settings/test-webhook',
  asyncHandler(async (_req, res) => {
    const settings = await getFinancialSettingsRaw();
    const webhook = decryptWebhook(settings.encrypted_gchat_webhook);
    if (!webhook) {
      throw new HttpError(400, 'Salve a URL do webhook do Google Chat antes de testar.');
    }
    const mention = formatGchatMention(settings.default_gchat_user_id);
    const text = `✅ *TechOps Financeiro* — Teste de integração com Google Chat concluído com sucesso!${mention ? `\nResponsável padrão: ${mention}` : ''}`;
    await sendGoogleChatMessage(webhook, text);
    return ok(res, { sent: true });
  })
);

// Disparar alerta de vencimentos manualmente agora
financialRoutes.post(
  '/alerts/send-now',
  asyncHandler(async (_req, res) => {
    const result = await runDueDateAlerts({ force: true });
    return ok(res, result);
  })
);

// Lançar recarga de créditos (ex.: Gupshup, OpenAI, Anthropic — múltiplas no mesmo mês)
financialRoutes.post(
  '/recharges',
  asyncHandler(async (req, res) => {
    await ensureFinancialTables();
    const body = req.body || {};
    const toolId = String(body.toolId || '').trim();
    if (!toolId) throw new HttpError(400, 'Selecione a ferramenta para lançar a recarga.');

    const { rows: toolRows } = await query(`SELECT * FROM fin_tools WHERE id = ? LIMIT 1`, [toolId]);
    if (!toolRows[0]) throw new HttpError(404, 'Ferramenta não encontrada.');
    const tool = toolRows[0];
    const settings = await getFinancialSettingsRaw();

    const rechargedAt = sanitizeDateIso(body.rechargedAt) || new Date().toISOString().slice(0, 10);
    const competenceMonth = rechargedAt.slice(0, 7);
    const amount = Number(clampNum(body.amount, 0.01, 9_999_999, 0).toFixed(2));
    if (amount <= 0) throw new HttpError(400, 'Informe um valor maior que zero para a recarga.');

    const currency = VALID_CURRENCIES.has(String(body.currency || '').toUpperCase())
      ? String(body.currency).toUpperCase()
      : tool.currency || 'BRL';

    const paymentMethod = VALID_PAYMENT_METHODS.has(body.paymentMethod)
      ? body.paymentMethod
      : tool.payment_method || 'credit_card';

    const cardLast4 =
      paymentMethod === 'credit_card'
        ? sanitizeLast4(body.cardLast4 !== undefined ? body.cardLast4 : tool.card_last4)
        : null;

    const exchangeRate =
      currency === 'USD'
        ? Number(clampNum(body.exchangeRate, 1, 20, Number(settings.usd_brl_rate || 5.5)).toFixed(4))
        : 1.0;

    const amountBrl =
      body.amountBrl !== undefined && body.amountBrl !== null && body.amountBrl !== ''
        ? Number(clampNum(body.amountBrl, 0, 99_999_999, 0).toFixed(2))
        : convertToBrl(amount, currency, exchangeRate, paymentMethod, settings.card_iof_percent);

    const invoiceUrl = sanitizeSafeUrl(body.invoiceUrl);
    const invoiceReceived = Boolean(body.invoiceReceived);
    const notes = String(body.notes || '').trim().slice(0, 1000) || null;
    const createdBy = req.user?.email || req.user?.name || 'super-admin';

    const id = createId();
    await query(
      `INSERT INTO fin_credit_recharges
        (id, tool_id, competence_month, recharged_at, amount, currency, exchange_rate, amount_brl, payment_method, card_last4, invoice_url, invoice_received, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        toolId,
        competenceMonth,
        rechargedAt,
        amount,
        currency,
        exchangeRate,
        amountBrl,
        paymentMethod,
        cardLast4,
        invoiceUrl,
        invoiceReceived ? 1 : 0,
        notes,
        createdBy,
      ]
    );

    await audit(req, 'financial.recharge.create', 'fin_credit_recharges', id, {
      toolName: tool.name,
      rechargedAt,
      amount,
      currency,
      amountBrl,
    });
    return created(res, { id, toolId, competenceMonth, rechargedAt, amount, currency, amountBrl });
  })
);

// Excluir uma recarga de créditos
financialRoutes.delete(
  '/recharges/:id',
  asyncHandler(async (req, res) => {
    await ensureFinancialTables();
    const { id } = req.params;
    const { rows } = await query(`SELECT id, tool_id, amount_brl FROM fin_credit_recharges WHERE id = ? LIMIT 1`, [id]);
    if (!rows[0]) throw new HttpError(404, 'Recarga não encontrada.');
    await query(`DELETE FROM fin_credit_recharges WHERE id = ?`, [id]);
    await audit(req, 'financial.recharge.delete', 'fin_credit_recharges', id, { amountBrl: rows[0].amount_brl });
    return ok(res, { deleted: true });
  })
);
