import { useEffect, useRef } from "react";
import { setSafeHtml } from "../../utils/safeHtml";

export function SafeHtml({ html, className, style }) {
  const containerRef = useRef(null);

  useEffect(() => {
    setSafeHtml(containerRef.current, html);
  }, [html]);

  return <div ref={containerRef} className={className} style={style} />;
}
