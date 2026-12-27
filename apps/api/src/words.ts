// Words that can't be in names people see: profiles, apps and groups (ADR-046). Slurs, sexual insults and the like, as whole
// words, so Scunthorpe, Dick Van Dyke, Fukuda and a Maine Coon are fine. Ordinary swearing isn't worth refusing. It's a first
// filter; reports are for the rest.
import { invalid } from "./errors";

const WORDS = [
  "fuck(er|ers|ing|s|face|wit)?", "motherfuck\\w*", "nigg(er|a|az|ers|as)", "fagg?ots?", "fags?", "kikes?", "chinks?", "gooks?", "pakis?", "wetbacks?", "(?<!maine )coons?",
  "spics?(?! and span)", "ragheads?", "trann(y|ies)", "retard(s|ed)?", "cunts?", "whores?", "sluts?", "bitch(es)?", "pussy", "dildos?", "blowjobs?", "penis", "cocksuckers?",
  "porno?", "rap(e|es|ist|ists)", "p(a)?edo(s|phile|philes)?", "hitler", "sieg heil", "white power", "kill yourself", "kys",
];
const BAD = new RegExp(`\\b(${WORDS.join("|")})\\b`);
const LOOKALIKES: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };

export function hasBadWords(text: string) {
  const plain = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff]/g, "")
    .toLowerCase()
    // Digits and signs standing in for letters, only inside a word: "sh1t", not "1 day".
    .replace(/[\p{L}\d@$!]+/gu, (w) => (/\p{L}/u.test(w) ? w.replace(/[013457@$]|!(?=.)/g, (c) => LOOKALIKES[c] ?? c) : w))
    .replace(/([a-z])\1{2,}/g, "$1");
  const words = plain.replace(/[^\p{L}\d]+/gu, " ");
  // Letters spaced out one by one: "f u c k".
  const joined = words.replace(/\b(?:[a-z] ){2,}[a-z]\b/g, (s) => s.replaceAll(" ", ""));
  return BAD.test(words) || BAD.test(joined);
}

export function assertClean(...texts: (string | null | undefined)[]) {
  if (texts.some((t) => t && hasBadWords(t))) throw invalid("That has a word that isn't allowed in names and profiles");
}
