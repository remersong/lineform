// "connections": you see your own books and those of people you share with. Comments are "on" a book, so whoever sees the
// book sees them, and deleting the book deletes them.
import { lineform, type Doc } from "@lineform/sdk";
import { useMembers, useQuery } from "@lineform/sdk/react";

export type Book = { title: string; author: string; stars: number };
export type Comment = { text: string };

export const useBooks = () => useQuery<Book>("books", { orderBy: "-createdAt" });
export const useComments = (bookId: string) => useQuery<Comment>("comments", { where: { on: bookId }, orderBy: "createdAt" });

export const addBook = (book: Book) => lineform.data.insert<Book>("books", book);
export const rate = (book: Doc<Book>, stars: number) => lineform.data.update<Book>("books", book.id, { stars });
export const comment = (bookId: string, text: string) => lineform.data.insert<Comment>("comments", { text }, { on: bookId });

/** Who added something, in words. */
export function useWho() {
  const people = useMembers();
  return (doc: Doc<unknown>) => (doc.ownerId === lineform.user.id ? "You" : (people?.find((p) => p.id === doc.ownerId)?.name ?? "Someone"));
}
