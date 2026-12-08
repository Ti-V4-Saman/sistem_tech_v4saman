/**
 * @module Skeleton
 * @description Placeholder visual para carregamento progressivo.
 */
export function Skeleton({ className = "", style }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden="true" />;
}

export function DashboardSkeleton() {
  return (
    <div className="dashboard-shell">
      <div className="dashboard-hero dashboard-hero--loading">
        <Skeleton style={{ width: 140, height: 14 }} />
        <Skeleton style={{ width: 340, height: 36 }} />
        <Skeleton style={{ width: 520, height: 14 }} />
      </div>
      <div className="metric-grid">
        {Array.from({ length: 6 }).map((_, index) => (
          <div className="metric-card" key={index}>
            <Skeleton style={{ width: 90, height: 13 }} />
            <Skeleton style={{ width: 130, height: 34 }} />
            <Skeleton style={{ width: 180, height: 12 }} />
          </div>
        ))}
      </div>
      <div className="dashboard-grid dashboard-grid--two">
        <div className="executive-card"><Skeleton style={{ width: "100%", height: 280 }} /></div>
        <div className="executive-card"><Skeleton style={{ width: "100%", height: 280 }} /></div>
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6, columns = 5 }) {
  return (
    <div className="v4-skeleton-table" aria-busy="true" aria-label="Carregando dados">
      <div className="v4-skeleton-table__head" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {Array.from({ length: columns }).map((_, idx) => (
          <Skeleton key={idx} style={{ width: idx === 0 ? "68%" : "52%", height: 12 }} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div
          key={rowIdx}
          className="v4-skeleton-table__row"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }).map((_, colIdx) => (
            <Skeleton
              key={colIdx}
              style={{
                width: colIdx === 0 ? "82%" : colIdx === columns - 1 ? "46%" : "64%",
                height: 14,
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function CardGridSkeleton({ count = 6 }) {
  return (
    <div className="v4-skeleton-grid" aria-busy="true" aria-label="Carregando cards">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="v4-skeleton-card">
          <div className="v4-skeleton-card__top">
            <Skeleton style={{ width: 38, height: 38, borderRadius: 10 }} />
            <Skeleton style={{ width: 64, height: 20, borderRadius: 999 }} />
          </div>
          <Skeleton style={{ width: "70%", height: 18 }} />
          <Skeleton style={{ width: "92%", height: 13 }} />
          <Skeleton style={{ width: "55%", height: 13 }} />
        </div>
      ))}
    </div>
  );
}

export default Skeleton;
