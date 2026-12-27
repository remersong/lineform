// The app the browser tests of the website and desktop app use (apps/web, apps/desktop: scripts/e2e.mjs), so changing the
// starter app never breaks them. The tests look for this heading, field and button.
import { lineform } from "@lineform/sdk";
import { useLineform, useQuery } from "@lineform/sdk/react";
import { useState } from "react";

export function App() {
  const { ready } = useLineform();
  const { data: items } = useQuery<{ text: string }>("items", { orderBy: "-createdAt" });
  const [text, setText] = useState("");
  if (!ready) return null;
  return (
    <main className="p-4">
      <h1>Test app</h1>
      <form onSubmit={(e) => (e.preventDefault(), setText(""), void lineform.data.insert("items", { text }))}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add something" />
        <button>Add</button>
      </form>
      <ul>{items?.map((i) => <li key={i.id}>{i.text}</li>)}</ul>
    </main>
  );
}
