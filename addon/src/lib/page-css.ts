/**
 * Styles added to the page (through the browser, so the page's own security
 * policy cannot block them) to show what SiteJanitor has found.
 */
export const PAGE_CSS = `
[data-sj-hit] {
  outline: 2px dashed #0d9488 !important;
  outline-offset: 2px !important;
}
[data-sj-hover] {
  outline: 3px solid #f59e0b !important;
  outline-offset: 2px !important;
}
html[data-sj-picking], html[data-sj-picking] * {
  cursor: crosshair !important;
}
`;
