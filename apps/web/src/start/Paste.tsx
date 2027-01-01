// /start/paste: for a chatbot that can write an app but can't reach Lineform. The person carries a message there and the answer back. AIs that turn out
// not to be able to use Lineform send people here too (apps/api/src/start.ts), so the address stays.
import { useState, type ReactNode } from "react";
import { api, type Account, type App, type Deployment } from "../api";
import { NAME } from "../brand";
import { Notice } from "../components";
import { SignIn } from "../pages/Login";
import { Link } from "../router";
import { pasteMessage, pickedIdea, sameFormat } from "./messages";
import { CopyButton, primary, secondary, under } from "./parts";
import { PasteAnswer } from "./PasteAnswer";

/** The long first message, and for an app that exists, its code. */
async function message(app: App | null) {
  const { files } = await api.template();
  const newest = app && (await api.deployments(app.id))[0];
  return pasteMessage(files, app && newest ? { name: app.name, files: (await api.source(newest.id)).files } : null);
}

const Part = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <section className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 border-t border-line py-8 sm:grid-cols-[46px_minmax(0,1fr)]">
    <span aria-hidden className="text-[26px] leading-none font-bold text-brand dark:text-[#8ab0ff]">{n}</span>
    <div>
      <h2 className="text-[22px] leading-tight font-bold tracking-[-0.02em]">{title}</h2>
      <div className="mt-2 text-pretty">{children}</div>
    </div>
  </section>
);

export function Paste({ account, app, onSignedIn }: { account: Account | null; app: App | null; onSignedIn: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ app: App; version: Deployment } | null>(null);
  const target = saved?.app ?? app;
  async function download() {
    setError(null);
    try {
      const url = URL.createObjectURL(new Blob([await message(app)], { type: "text/plain" }));
      Object.assign(document.createElement("a"), { href: url, download: "lineform-message.txt" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="mx-auto max-w-[760px] px-5 pt-8 pb-24 text-[17px] leading-[1.5] sm:px-8 sm:pt-12">
      <h1 className="text-[clamp(32px,6vw,46px)] leading-[1.05] font-bold tracking-[-0.04em] text-balance">{app ? `Change ${app.name}` : "Make an app"} with any chatbot</h1>
      <p className="mt-4 mb-9 max-w-[58ch] text-pretty">The chatbot writes the app, and you carry it here. It's best for something very small. <Link to={`/start${app ? `?app=${app.id}` : ""}`} className={under}>Codex and Claude do the carrying themselves</Link>, and both are free to try.</p>

      <Part n={1} title="Give the chatbot our message">
        <p>Paste it into a new chat. It's long, because it has everything the chatbot needs to know. {!app && pickedIdea() ? <>Your idea is in it: “{pickedIdea()}”</> : <>The chatbot asks what you want{app ? " to change" : ""}, so tell it there.</>}</p>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <CopyButton text={() => message(app)} main>Copy the message</CopyButton>
          <button onClick={download} className={secondary}>Get it as a file</button>
        </div>
        <p className="mt-3 text-[15px] text-muted">If it's too long for your chatbot, get the file and attach that.</p>
        {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      </Part>

      <Part n={2} title="Paste what it writes">
        {account ? (
          <>
            <p className="mb-4">Copy its block of code and paste it here. {NAME} builds it, and if something's wrong, you get the next message to send.</p>
            <PasteAnswer app={target} message={saved || app ? "Changed" : "First version"} onSaved={(id) => void Promise.all([api.app(id), api.deployments(id)]).then(([a, d]) => setSaved({ app: a, version: d[0]! }), (e: Error) => setError(e.message))} />
          </>
        ) : (
          <>
            <p className="mb-5">Sign in first, so there's somewhere to keep your app.</p>
            <div className="max-w-[360px]"><SignIn onSignedIn={onSignedIn} /></div>
          </>
        )}
      </Part>

      <Part n={3} title="Try it">
        {saved ? (
          <>
            <p>{saved.app.name} is built. Only you can open it for now. When you're happy with it, press <b>Use this version</b> there, and you can share it.</p>
            <a href={`/apps/${saved.app.id}/preview/${saved.version.id}`} target="_blank" rel="noreferrer" className={`${primary} mt-4`}>Open {saved.app.name}</a>
            <p className="mt-6">To change something, ask in the same chat, and paste the answer above again. End your message with this, so it comes back in a form we can read:</p>
            <p className="my-3 rounded-[12px] bg-surface px-4 py-3 text-[15px] ring-1 ring-line select-text">{sameFormat}</p>
            <CopyButton text={sameFormat}>Copy that</CopyButton>
          </>
        ) : (
          <p className="text-muted">Your app opens from here once it's built.</p>
        )}
      </Part>
    </div>
  );
}
