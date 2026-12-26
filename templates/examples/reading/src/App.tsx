import { lineform, type Doc } from "@lineform/sdk";
import { useLineform } from "@lineform/sdk/react";
import { Navigator, Screen, Scroll, Sheet, Stepper, useNavigator } from "@lineform/ui";
import { Plus, Users } from "lucide-react";
import { useState } from "react";
import { addBook, comment, rate, useBooks, useComments, useWho, type Book } from "./data";

const field = "w-full rounded-xl bg-amber-900/5 px-4 py-3 outline-none";

export function App() {
  const { ready, error } = useLineform();
  if (error) return <p className="p-6">{error.message}</p>;
  if (!ready) return null;
  // The navigator needs a height, and its bar handles the top of the screen.
  return (
    <div style={{ height: "100dvh" }}>
      <Navigator title="Reading">
        <Shelf />
      </Navigator>
    </div>
  );
}

function Shelf() {
  const nav = useNavigator();
  const { data: books } = useBooks();
  const who = useWho();
  const [adding, setAdding] = useState(false);
  return (
    <Screen className="gap-3 p-4 text-amber-950">
      <div className="flex gap-2 font-semibold">
        <button onClick={() => setAdding(true)} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-700 py-3 text-white active:opacity-80"><Plus className="size-5" /> Add a book</button>
        <button onClick={() => lineform.people.open({ title: "Share your shelf", message: "You'll see each other's books." })} aria-label="People" className="grid w-12 place-items-center rounded-xl bg-amber-900/10 active:opacity-60"><Users className="size-5" /></button>
      </div>
      <Scroll>
        {books?.length === 0 && <p className="pt-12 text-center opacity-60">Add what you're reading, or share with someone to see theirs.</p>}
        {books?.map((b) => (
          <button key={b.id} onClick={() => nav.push(<Detail book={b} />, { title: b.title })} className="block w-full border-b border-amber-900/10 py-3.5 text-left active:opacity-60">
            <b className="block text-lg">{b.title}</b>
            <span className="opacity-60">{b.author}. {who(b)}, {b.stars} of 5</span>
          </button>
        ))}
      </Scroll>
      <AddBook open={adding} onClose={() => setAdding(false)} />
    </Screen>
  );
}

function Detail({ book: opened }: { book: Doc<Book> }) {
  const { data: books } = useBooks();
  const book = books?.find((b) => b.id === opened.id) ?? opened; // the newest version of it
  const { data: comments } = useComments(book.id);
  const who = useWho();
  const [text, setText] = useState("");
  const mine = book.ownerId === lineform.user.id;
  return (
    <Screen className="gap-4 p-4 text-amber-950">
      <p className="text-lg">{book.author}</p>
      {mine ? <Stepper label="Stars" value={book.stars} min={1} max={5} onChange={(n) => void rate(book, n)} /> : <p>{who(book)} gave it {book.stars} of 5</p>}
      <Scroll>
        {comments?.map((c) => <p key={c.id} className="py-2 select-text"><b>{who(c)}</b> {c.text}</p>)}
      </Scroll>
      <form onSubmit={(e) => (e.preventDefault(), text.trim() && void comment(book.id, text.trim()), setText(""))}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Say something about it" className={field} />
      </form>
    </Screen>
  );
}

function AddBook({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  return (
    <Sheet open={open} onClose={onClose} detents={[0.5]} label="Add a book">
      <form
        className="space-y-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          void addBook({ title: title.trim(), author: author.trim() || "Unknown author", stars: 3 });
          setTitle("");
          setAuthor("");
          onClose();
        }}
      >
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className={field} />
        <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Author" className={field} />
        <button className="w-full rounded-xl bg-amber-700 py-3 font-semibold text-white active:opacity-80">Add</button>
      </form>
    </Sheet>
  );
}
