import { Pill } from "lucide-react";

export function Header({ medication, dose }: { medication: string; dose: string }) {
  return (
    <header className="flex items-center gap-3">
      <div className="rounded-xl bg-brand/10 p-2 text-brand">
        <Pill className="size-6" />
      </div>
      <div>
        <h1 className="text-xl font-semibold">{medication}</h1>
        <p className="text-sm text-slate-500">{dose} daily</p>
      </div>
    </header>
  );
}
