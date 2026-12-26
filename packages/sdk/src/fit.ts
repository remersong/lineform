// Screens fit the phone (ADR-026): the builder's base styles stop the page from scrolling. When an app's content is
// still taller than the screen, this lets the page scroll after all (so nothing is out of reach) and says so in the
// console, where the editors show it.

export function watchFit() {
  if (typeof document === "undefined" || typeof ResizeObserver === "undefined") return;
  let warned = false;
  let queued = false;
  const check = () => {
    queued = false;
    const body = document.body;
    if (!body || getComputedStyle(body).overflowY !== "hidden") return; // the app chose its own scrolling
    if (body.scrollHeight > body.clientHeight + 1) {
      body.style.overflowY = "auto";
      if (!warned) {
        warned = true;
        console.warn(
          "[lineform] This screen is taller than the phone, so the whole page scrolls. Screens should fit: put long lists in a scroll area (<Scroll> from @lineform/ui, or overflow-y-auto with flex-1 min-h-0).",
        );
      }
    }
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(check);
  };
  const resize = new ResizeObserver(queue);
  const start = () => {
    resize.observe(document.body);
    for (const child of Array.from(document.body.children)) resize.observe(child);
    new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
    queue();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
}
