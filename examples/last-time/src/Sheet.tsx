import { useEffect, type ReactNode } from "react";

/** A bottom sheet: slides up over a dimmed background; tap outside or Escape to close. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex flex-col justify-end">
      <div className="backdrop absolute inset-0 bg-black/35" onClick={onClose} />
      <div
        role="dialog"
        aria-label={title}
        className="sheet relative max-h-[88vh] overflow-y-auto rounded-t-[28px] bg-raised px-5 pt-3 shadow-[0_-8px_40px_rgba(16,32,28,0.18)]"
        // Clear the home indicator and the hub's handle.
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 56px)" }}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-line" />
        {children}
      </div>
    </div>
  );
}
