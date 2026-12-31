import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Account } from "../api";
import { NAME } from "../brand";
import { buttonClass, Notice, Spinner, subtleButtonClass } from "../components";

/** /connect/<code>: lets an AI that works on another computer into your account (ADR-049). */
export function Connect({ code, account }: { code: string; account: Account }) {
  const [label, setLabel] = useState<string | null>(null);
  const [state, setState] = useState<"asking" | "busy" | "allowed" | "refused">("asking");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void api.signInLink(code).then((r) => setLabel(r.label), (e: Error) => setError(e.message)), [code]);
  const answer = (allow: boolean) => {
    setState("busy");
    api.answerSignInLink(code, allow).then(() => setState(allow ? "allowed" : "refused"), (e: Error) => (setError(e.message), setState("asking")));
  };
  return (
    <main className="grid min-h-full place-items-center px-6 py-10">
      <div className="w-full max-w-[420px] space-y-4 text-[16px] leading-relaxed">
        <img src="/logo.svg" width={48} height={48} alt="" />
        {error ? (
          <>
            <h1 className="text-[26px] leading-tight font-extrabold tracking-tight">This link isn't working</h1>
            <p>{error}. If an AI sent it, tell it: “The sign-in link has run out. Send me a new one.”</p>
          </>
        ) : state === "allowed" ? (
          <>
            <h1 className="flex items-center gap-2 text-[26px] leading-tight font-extrabold tracking-tight"><Check className="size-7 text-emerald-600" /> You're connected</h1>
            <p>Go back to your AI and tell it: <b>I'm signed in.</b> You can close this page.</p>
          </>
        ) : state === "refused" ? (
          <>
            <h1 className="text-[26px] leading-tight font-extrabold tracking-tight">Not connected</h1>
            <p>Nothing was given access to your account.</p>
          </>
        ) : !label ? (
          <Spinner />
        ) : (
          <>
            <h1 className="text-[26px] leading-tight font-extrabold tracking-tight">Let your AI make apps in your {NAME} account?</h1>
            <p>You're signed in as <b>{account.email}</b>. It calls itself “{label}”.</p>
            <p>It can do what you can: make, change and delete your apps, and read what's saved in them. You can disconnect it any time in Account.</p>
            <Notice><b>Only allow this if you just asked an AI to make or change an app,</b> and it gave you this link. If someone else sent it to you, say no: it would let them into your account.</Notice>
            <div className="flex gap-2 pt-1">
              <button className={`${buttonClass} px-6 py-3 text-[16px]`} disabled={state === "busy"} onClick={() => answer(true)}>Allow</button>
              <button className={`${subtleButtonClass} px-5 text-[16px]`} disabled={state === "busy"} onClick={() => answer(false)}>No</button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
