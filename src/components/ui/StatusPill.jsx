const STATUS_LABELS = {
  success: "Sucesso",
  succeeded: "Sucesso",
  ok: "Sucesso",
  error: "Erro",
  failed: "Falha",
  failure: "Falha",
  running: "Executando",
  waiting: "Aguardando",
  active: "Ativa",
  inactive: "Inativa",
};

const STATUS_CHIP_VARIANTS = {
  success: "healthy",
  succeeded: "healthy",
  ok: "healthy",
  active: "healthy",
  error: "critical",
  failed: "critical",
  failure: "critical",
  waiting: "warning",
  running: "info",
  inactive: "neutral",
};

/**
 * @module StatusPill
 * @description Status Chip oficial V4 HOps com indicador colorido e alto contraste.
 */
export function StatusPill({ status, label }) {
  const key = String(status || "default").toLowerCase();
  const variant = STATUS_CHIP_VARIANTS[key] || "neutral";
  return (
    <span className={`status-chip status-chip--${variant}`}>
      {label || STATUS_LABELS[key] || status || "—"}
    </span>
  );
}

export default StatusPill;
