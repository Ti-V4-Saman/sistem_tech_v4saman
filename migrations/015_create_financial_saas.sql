-- 015_create_financial_saas.sql
-- Controle Financeiro de Ferramentas / SaaS (exclusivo super-admin)

CREATE TABLE IF NOT EXISTS fin_settings (
  id VARCHAR(32) NOT NULL PRIMARY KEY,
  usd_brl_rate DECIMAL(10, 4) NOT NULL DEFAULT 5.5000,
  usd_brl_auto TINYINT(1) NOT NULL DEFAULT 1,
  usd_brl_updated_at DATETIME NULL,
  card_iof_percent DECIMAL(5, 2) NOT NULL DEFAULT 4.38,
  alerts_enabled TINYINT(1) NOT NULL DEFAULT 0,
  alert_days_before INT NOT NULL DEFAULT 3,
  alert_hour_brt INT NOT NULL DEFAULT 8,
  alert_minute_brt INT NOT NULL DEFAULT 30,
  encrypted_gchat_webhook TEXT NULL,
  default_gchat_user_id VARCHAR(120) NULL,
  last_alert_date DATE NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT IGNORE INTO fin_settings (id) VALUES ('default');

CREATE TABLE IF NOT EXISTS fin_tools (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'other',
  cost_type VARCHAR(20) NOT NULL DEFAULT 'fixed',
  amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  currency VARCHAR(8) NOT NULL DEFAULT 'BRL',
  billing_cycle VARCHAR(20) NOT NULL DEFAULT 'monthly',
  plan_name VARCHAR(180) NULL,
  due_day INT NULL,
  renewal_date DATE NULL,
  payment_method VARCHAR(30) NOT NULL DEFAULT 'credit_card',
  card_last4 VARCHAR(8) NULL,
  card_label VARCHAR(80) NULL,
  responsible_name VARCHAR(120) NULL,
  responsible_gchat_id VARCHAR(120) NULL,
  billing_url VARCHAR(512) NULL,
  account_email VARCHAR(180) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  notes TEXT NULL,
  legacy_control_id INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_fin_tools_status (status),
  INDEX idx_fin_tools_category (category)
);

CREATE TABLE IF NOT EXISTS fin_monthly_payments (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  tool_id VARCHAR(36) NOT NULL,
  competence_month VARCHAR(7) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'paid',
  expected_amount DECIMAL(12, 2) NULL,
  paid_amount DECIMAL(12, 2) NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'BRL',
  exchange_rate DECIMAL(10, 4) NOT NULL DEFAULT 1.0000,
  paid_amount_brl DECIMAL(12, 2) NULL,
  due_date DATE NULL,
  paid_at DATETIME NULL,
  payment_method VARCHAR(30) NULL,
  card_last4 VARCHAR(8) NULL,
  invoice_url VARCHAR(512) NULL,
  invoice_received TINYINT(1) NOT NULL DEFAULT 0,
  notes TEXT NULL,
  confirmed_by VARCHAR(180) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fin_payment_tool_month (tool_id, competence_month),
  INDEX idx_fin_payment_month (competence_month),
  CONSTRAINT fk_fin_payment_tool FOREIGN KEY (tool_id) REFERENCES fin_tools(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fin_credit_recharges (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  tool_id VARCHAR(36) NOT NULL,
  competence_month VARCHAR(7) NOT NULL,
  recharged_at DATE NOT NULL,
  amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  currency VARCHAR(8) NOT NULL DEFAULT 'BRL',
  exchange_rate DECIMAL(10, 4) NOT NULL DEFAULT 1.0000,
  amount_brl DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  payment_method VARCHAR(30) NOT NULL DEFAULT 'credit_card',
  card_last4 VARCHAR(8) NULL,
  invoice_url VARCHAR(512) NULL,
  invoice_received TINYINT(1) NOT NULL DEFAULT 0,
  notes TEXT NULL,
  created_by VARCHAR(180) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_fin_recharges_month (competence_month),
  INDEX idx_fin_recharges_tool (tool_id),
  CONSTRAINT fk_fin_recharge_tool FOREIGN KEY (tool_id) REFERENCES fin_tools(id) ON DELETE CASCADE
);
