import clsx from "clsx";
import { Check, Undo2 } from "lucide-react";

type Props = { taken: boolean; onTake: () => void; onUndo: () => void };

export function DoseButton({ taken, onTake, onUndo }: Props) {
  return (
    <div className="space-y-2">
      <button
        onClick={taken ? undefined : onTake}
        className={clsx(
          "flex w-full items-center justify-center gap-2 rounded-2xl py-6 text-lg font-semibold transition",
          taken ? "bg-emerald-100 text-emerald-800" : "bg-brand text-white active:scale-[0.98]",
        )}
      >
        <Check className="size-5" />
        {taken ? "Taken today" : "Mark taken"}
      </button>
      {taken && (
        <button onClick={onUndo} className="mx-auto flex items-center gap-1 text-sm text-slate-500">
          <Undo2 className="size-4" /> Undo
        </button>
      )}
    </div>
  );
}
