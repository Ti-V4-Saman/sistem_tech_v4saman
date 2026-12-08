import DOMPurify from "dompurify";

const SAFE_HTML_CONFIG = {
  USE_PROFILES: { html: true },
  ALLOW_DATA_ATTR: true,
  ADD_ATTR: ["target", "rel", "style", "title", "colspan", "rowspan"],
};

/**
 * Sanitiza HTML arbitrário contra XSS usando DOMPurify.
 * @param {string} html
 * @returns {string}
 */
export function sanitizeHtml(html) {
  if (!html) return "";
  return DOMPurify.sanitize(String(html), SAFE_HTML_CONFIG);
}

/**
 * Substitui os filhos de um elemento DOM usando HTML sanitizado via DOMParser,
 * evitando atribuições diretas de innerHTML.
 * @param {HTMLElement | null} element
 * @param {string} html
 */
export function setSafeHtml(element, html) {
  if (!element) return;
  if (!html) {
    element.replaceChildren();
    return;
  }
  const tag = element.tagName?.toUpperCase();
  if (tag === "TBODY" || tag === "THEAD" || tag === "TFOOT") {
    const clean = sanitizeHtml(`<table><tbody>${html}</tbody></table>`);
    const parsed = new DOMParser().parseFromString(clean, "text/html");
    const tbody = parsed.querySelector("tbody");
    element.replaceChildren(...(tbody ? Array.from(tbody.childNodes) : []));
    return;
  }
  if (tag === "SELECT") {
    const clean = sanitizeHtml(`<select>${html}</select>`);
    const parsed = new DOMParser().parseFromString(clean, "text/html");
    const select = parsed.querySelector("select");
    element.replaceChildren(...(select ? Array.from(select.childNodes) : []));
    return;
  }
  const clean = sanitizeHtml(html);
  const parsed = new DOMParser().parseFromString(clean, "text/html");
  element.replaceChildren(...Array.from(parsed.body.childNodes));
}

/**
 * Converte HTML sanitizado em um DocumentFragment pronto para inserção no DOM.
 * @param {string} html
 * @returns {DocumentFragment}
 */
export function createSafeFragment(html) {
  const frag = document.createDocumentFragment();
  if (!html) return frag;
  const clean = sanitizeHtml(html);
  const parsed = new DOMParser().parseFromString(clean, "text/html");
  while (parsed.body.firstChild) {
    frag.appendChild(parsed.body.firstChild);
  }
  return frag;
}
