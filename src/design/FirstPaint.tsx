/*
 * Before the first paint (a blocking inline script in <head>; task 6a fix round 2):
 * - `html[data-js]`: the page has JavaScript, so the film can play. Without it the text the film keeps out of sight
 *   is the page's own and takes its own faces (globals.css, the display face's deferral).
 * - On the home with reduced motion the page is the calm one from its first paint (`data-stage="static"`, as
 *   Film.tsx would set it after hydration): its headings set in the display face at once, never swapped in late.
 */
const SCRIPT = `(function(){var d=document.documentElement;d.dataset.js='';try{if(/^\\/(?:ca\\/|en\\/)?$/.test(location.pathname)&&matchMedia('(prefers-reduced-motion: reduce)').matches)d.dataset.stage='static'}catch(e){}})();`;

export function FirstPaint() {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}
