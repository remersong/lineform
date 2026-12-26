// The web shell's stand-in for native dialogs (bridge `ui.dialog`): drawn by the shell, outside the app's iframe, so
// an app can't fake or restyle it. Plain DOM so it works in every shell (web, editor preview, desktop preview).
import type { DialogOptions } from "@lineform/bridge";

export function showDialog(opts: DialogOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const sheet = opts.kind === "sheet";
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", opts.title ?? opts.message ?? "Dialog");
    Object.assign(dialog.style, {
      border: "none",
      padding: "0",
      borderRadius: sheet ? "20px 20px 0 0" : "16px",
      width: sheet ? "100%" : "min(300px, calc(100vw - 48px))",
      maxWidth: sheet ? "480px" : "",
      margin: sheet ? "auto auto 0" : "auto",
      background: dark ? "#1f2326" : "#ffffff",
      color: dark ? "#f3f4f6" : "#111827",
      font: "15px/1.4 system-ui, -apple-system, sans-serif",
      boxShadow: "0 20px 50px rgba(0,0,0,.25)",
      overflow: "hidden",
    });
    const style = document.createElement("style");
    style.textContent =
      "dialog::backdrop{background:rgba(0,0,0,.35)} dialog button:focus{outline:none} dialog button:focus-visible{outline:2px solid #2563eb;outline-offset:-3px}";
    dialog.append(style);

    if (opts.title || opts.message) {
      const head = document.createElement("div");
      Object.assign(head.style, { padding: "18px 18px 14px", textAlign: sheet ? "left" : "center" });
      if (opts.title) head.append(Object.assign(document.createElement("div"), { textContent: opts.title, style: "font-weight:600;font-size:17px" }));
      if (opts.message) head.append(Object.assign(document.createElement("div"), { textContent: opts.message, style: "margin-top:4px;opacity:.7" }));
      dialog.append(head);
    }

    const cancel = opts.buttons.find((b) => b.style === "cancel");
    const finish = (id: string | null) => {
      dialog.close();
      dialog.remove();
      resolve(id);
    };
    // Cancel goes last, as on iOS.
    for (const b of [...opts.buttons.filter((x) => x !== cancel), ...(cancel ? [cancel] : [])]) {
      const button = document.createElement("button");
      button.textContent = b.label;
      Object.assign(button.style, {
        display: "block",
        width: "100%",
        padding: "13px",
        border: "none",
        borderTop: `1px solid ${dark ? "#30363a" : "#e5e7eb"}`,
        background: "transparent",
        color: b.style === "destructive" ? "#dc2626" : dark ? "#60a5fa" : "#2563eb",
        font: "inherit",
        fontSize: "17px",
        fontWeight: b.style === "cancel" ? "600" : "400",
        cursor: "pointer",
      });
      button.onclick = () => finish(b.id);
      if (b === cancel) button.autofocus = true; // Enter shouldn't delete things
      dialog.append(button);
    }
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish(cancel?.id ?? null);
    });
    dialog.addEventListener("click", (e) => e.target === dialog && finish(cancel?.id ?? null)); // backdrop
    document.body.append(dialog);
    dialog.showModal();
  });
}
