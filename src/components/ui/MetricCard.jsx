import { Icons } from "../../icons/Icons";

/**
 * @module MetricCard
 * @description Card de indicador para dashboards executivos no padrão V4 Design System v2.0.
 */
export function MetricCard({ label, value, helper, icon, tone = "neutral", trend, onClick, adminOnly = false, isAdmin = true }) {
  const isRestricted = adminOnly && !isAdmin;
  const isInteractive = Boolean(onClick && !isRestricted);

  const handleKeyDown = (event) => {
    if (!isInteractive) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick(event);
    }
  };

  const cardProps = {
    className: [
      "metric-card",
      `metric-card--${tone}`,
      isInteractive ? "metric-card--clickable" : "",
      adminOnly ? "metric-card--admin" : "",
      isRestricted ? "metric-card--admin-restricted" : "",
    ].filter(Boolean).join(" "),
    ...(isInteractive && { onClick, onKeyDown: handleKeyDown, role: "button", tabIndex: 0 }),
  };

  return (
    <article {...cardProps}>
      <div className="metric-card__topline">
        <span className="metric-card__label">{label}</span>
        <div className="metric-card__badges">
          {adminOnly && (
            <span
              className="metric-card__admin-badge"
              title="Visível apenas para administradores"
              aria-label="Restrito a administradores"
            >
              <Icons.Lock />
            </span>
          )}
          {icon && <span className={`metric-card__icon metric-card__icon--${tone}`}>{icon}</span>}
        </div>
      </div>
      <div className="metric-card__value tabular-nums">
        {isRestricted ? (
          <span className="metric-card__restricted-label">Somente Admin</span>
        ) : value}
      </div>
      {!isRestricted && (helper || trend) && (
        <div className="metric-card__footer">
          {helper && <span>{helper}</span>}
          {trend && <strong>{trend}</strong>}
        </div>
      )}
      {isRestricted && (
        <div className="metric-card__footer metric-card__footer--muted">
          Acesso restrito a administradores
        </div>
      )}
    </article>
  );
}

export default MetricCard;
