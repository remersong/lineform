// One wrap and what people said back.
import { lineform } from "@lineform/sdk";
import { useToast } from "@lineform/ui";
import { Ellipsis, SendHorizontal } from "lucide-react";
import { useState } from "react";
import { useNav } from "../App";
import { useEtTu, verdict, type LoggedWrap } from "../data";
import { Face, first, names, Score, when } from "../ui";

export function Thread({ wrap: given }: { wrap: LoggedWrap }) {
  const store = useEtTu();
  const { open, close } = useNav();
  const toast = useToast();
  const [text, setText] = useState("");
  const w = store.wraps.find((x) => x.id === given.id) ?? given;
  const who = store.person(w.ownerId);
  const cheers = store.cheersFor(w.id);
  const comments = store.commentsFor(w.id);
  const send = () => {
    const t = text.trim();
    if (!t) return;
    lineform.haptics.impact("light");
    setText("");
    store.comment(w.id, t).catch(() => {
      setText(t);
      toast("That didn’t send. Try again.");
    });
  };
  const more = async () => {
    const pick = await lineform.ui.dialog({ kind: "sheet", title: `Your wrap at ${w.place.name}`, buttons: [{ id: "edit", label: "Edit" }, { id: "delete", label: "Delete", style: "destructive" }, { id: "cancel", label: "Cancel", style: "cancel" }] });
    if (pick === "edit") open({ kind: "log", editing: w });
    if (pick === "delete") {
      close();
      await store.unlog(w.id);
      const { place, score, notes, text: said, price, at } = w;
      toast("Wrap deleted", { action: { label: "Undo", onAction: () => void store.log({ place, score, notes, text: said, price, at }) } });
    }
  };
  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 px-5 pt-1">
        <div className="flex items-start gap-3.5">
          <Face person={who} size={62} score={w.score} />
          <div className="min-w-0 flex-1 pt-1">
            <p className="font-fat text-[23px] leading-tight">{verdict(w.score)}</p>
            <p className="mt-0.5 text-[15.5px] text-ink/75">{first(who)} at {w.place.name}, {when(w.at)}</p>
            {w.text && <p className="mt-2 select-text text-[17px] leading-snug">{w.text}</p>}
          </div>
          <Score value={w.score} size={28} />
          {w.ownerId === store.me && <button aria-label="Edit or delete" onClick={() => void more()} className="-mr-2 -mt-1 grid size-11 place-items-center active:opacity-60"><Ellipsis size={23} strokeWidth={2.6} /></button>}
        </div>
        {cheers.length > 0 && <p className="mt-4 text-[15px] font-semibold">Hailed by {names(cheers.map((c) => (c === store.me ? "you" : first(store.person(c)))))}</p>}
        <ul className="mt-4 border-t border-ink/10">
          {comments.map((c) => (
            <li key={c.id} className="flex gap-3 py-3">
              <Face person={store.person(c.ownerId)} size={28} />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold">{first(store.person(c.ownerId))} <span className="font-medium text-ink/65">{when(c.createdAt)}</span></p>
                <p className="select-text text-[16.5px] leading-snug">{c.text}</p>
              </div>
              {c.ownerId === store.me && c.id !== "new" && <button onClick={() => void store.uncomment(c.id)} className="h-11 px-1 text-[14px] font-semibold text-ink/65 active:opacity-60">Delete</button>}
            </li>
          ))}
        </ul>
      </div>
      <form onSubmit={(e) => (e.preventDefault(), send())} className="sticky bottom-0 flex items-center gap-2 bg-[#fffdf6] px-5 pb-4 pt-3">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={400} enterKeyHint="send" aria-label="Reply" placeholder={w.ownerId === store.me ? "Defend yourself" : "Say something back"} className="h-12 min-w-0 flex-1 rounded-full bg-ink/8 px-5 text-[16.5px] outline-none placeholder:text-ink/60" />
        <button aria-label="Send" disabled={!text.trim()} className="grid size-12 place-items-center rounded-full bg-ink text-white active:scale-95 disabled:opacity-35"><SendHorizontal size={20} strokeWidth={2.6} /></button>
      </form>
    </div>
  );
}
