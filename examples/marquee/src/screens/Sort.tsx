// Sorting and narrowing the list. Changes show behind the sheet as you make them; the button says how many are left.
import { lineform } from "@lineform/sdk";
import { Segmented, Sheet } from "@lineform/ui";
import { Check as CheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useMarquee } from "../App";
import { channelsOf, peopleOf, SORTS, type Entry, type Kind } from "../data";
import { Chip, GoldButton } from "../ui";

export type Filters = { person: string | null; channel: string | null; kind: "all" | Kind };
export const NO_FILTERS: Filters = { person: null, channel: null, kind: "all" };

type Props = { open: boolean; onClose: () => void; filters: Filters; onFilters: (f: Filters) => void; within: Entry[]; count: number };

export function SortSheet({ open, onClose, filters, onFilters, within, count }: Props) {
  const { prefs, change } = useMarquee();
  const sort = prefs.sort ?? "recent";
  // Only choices that lead somewhere on this list (plus whatever is already picked).
  const people = [...new Set([...peopleOf(within), ...(filters.person ? [filters.person] : [])])];
  const channels = [...new Set([...channelsOf(within, false), ...(filters.channel ? [filters.channel] : [])])];
  return (
    <Sheet open={open} onClose={onClose} detents={[0.85]} label="Sort and filter">
      <div className="flex h-full flex-col">
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 pt-1 pb-4">
          <section>
            <Title>Sort by</Title>
            <ul className="-mx-5">
              {SORTS.map((s) => (
                <li key={s.id}>
                  <button aria-pressed={s.id === sort} onClick={() => (lineform.haptics.selection(), change({ sort: s.id }))} className="flex h-12 w-full items-center px-5 text-left text-[17px] active:bg-raise">
                    <span className={`flex-1 ${s.id === sort ? "font-semibold" : ""}`}>{s.label}</span>
                    {s.id === sort && <CheckIcon size={21} strokeWidth={2.8} className="text-gold" />}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <Title>Show</Title>
            <Segmented label="Shows or movies" value={filters.kind} onChange={(kind) => onFilters({ ...filters, kind })} options={[{ value: "all", label: "Both" }, { value: "series", label: "Shows" }, { value: "movie", label: "Movies" }]} />
          </section>
          {people.length > 0 && (
            <section>
              <Title>Watching with</Title>
              <div className="flex flex-wrap gap-2">
                {people.map((p) => (
                  <Chip key={p} on={filters.person === p} onClick={() => onFilters({ ...filters, person: filters.person === p ? null : p })}>{p}</Chip>
                ))}
              </div>
            </section>
          )}
          {channels.length > 0 && (
            <section>
              <Title>Channel</Title>
              <div className="flex flex-wrap gap-2">
                {channels.map((c) => (
                  <Chip key={c} on={filters.channel === c} onClick={() => onFilters({ ...filters, channel: filters.channel === c ? null : c })}>{c}</Chip>
                ))}
              </div>
            </section>
          )}
        </div>
        <div className="px-5 pt-2 pb-[max(20px,env(safe-area-inset-bottom))]">
          <GoldButton onClick={onClose}>{count === 1 ? "Show 1 title" : `Show ${count} titles`}</GoldButton>
        </div>
      </div>
    </Sheet>
  );
}

const Title = ({ children }: { children: ReactNode }) => <h2 className="pb-2 text-[17px] font-bold">{children}</h2>;
