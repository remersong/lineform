// "connections": you see your own books and those of people you share with. Comments are "on" a book, so whoever sees the
// book sees them, and deleting the book deletes them.
import { euclid, type Doc } from "@euclid/sdk";
import { useMembers, useQuery } from "@euclid/sdk/react";

export type Book = { title: string; author: string; stars: number };
export type Comment = { text: string };

export const useBooks = () => useQuery<Book>("books", { orderBy: "-createdAt" });
export const useComments = (bookId: string) => useQuery<Comment>("comments", { where: { on: bookId }, orderBy: "createdAt" });

export const addBook = (book: Book) => euclid.data.insert<Book>("books", book);
export const rate = (book: Doc<Book>, stars: number) => euclid.data.update<Book>("books", book.id, { stars });
export const comment = (bookId: string, text: string) => euclid.data.insert<Comment>("comments", { text }, { on: bookId });

/** Who added something, in words. */
export function useWho() {
  const people = useMembers();
  return (doc: Doc<unknown>) => (doc.ownerId === euclid.user.id ? "You" : (people?.find((p) => p.id === doc.ownerId)?.name ?? "Someone"));
}
