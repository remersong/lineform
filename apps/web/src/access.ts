// Who sees what an app saves, in words, from its lineform.json.
import { sharingOf, type Collection, type Manifest } from "@lineform/contracts";

export const plain = (collection: string) => collection.replaceAll("_", " ");

export function whoSees(rule: Collection, m: Manifest): string {
  if (rule.write !== "server") return readers(rule, m);
  return `${rule.access === "readonly" ? "Everyone in the app" : readers(rule, m)}. Only the app's server changes it`;
}

function readers(rule: Collection, m: Manifest): string {
  if (rule.on) return `Whoever sees the ${plain(rule.on)} it's on`;
  switch (rule.access) {
    case "private": return "Only whoever added it";
    case "sent": return "Whoever added it, and the people they send it to";
    case "collect": return "Whoever added it, and the app's admins";
    case "readonly": return "Everyone in the app. Only admins change it";
  }
  const s = sharingOf(m);
  if (s.see === "connections") return "Whoever added it, and the people they share with";
  return s.groups === "spaces" ? "Everyone in the same group" : "Everyone in the app";
}
