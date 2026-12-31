// Docs: people without an account (ADR-047).
import { NAME } from "../brand";
import { C, Code, H, List, P } from "./parts";

export function Guests() {
  return (
    <>
      <P>A guest link opens an app without an account: cleaners marking what's running low, people answering an invitation. You make links on the app's page, under <b>Guest links</b>, and turn them off there.</P>

      <H>Say what guests may do</H>
      <P>Guests can't see or do anything until a collection in <C>lineform.json</C> lets them.</P>
      <Code lang="json">{`"items": { "access": "shared", "guests": { "see": true, "change": ["low"] } },
"rsvps": { "access": "collect", "guests": { "add": true } }`}</Code>
      <P>Here they see every item and change only <C>low</C>, and they can send an RSVP but see only their own.</P>
      <Code lang="tsx">{`const guest = useGuest();      // { id, name, in, info }, or null for someone with an account
if (guest) return <CleanerScreen />;`}</Code>

      <H>Ask for a name</H>
      <P>Put <C>{"<AskName />"}</C> from <C>@lineform/ui</C> where you want it. It asks once. Add <C>optional</C> for a Skip button. What guests change then has their name, in <C>item._guest</C>. They can type any name, so it isn't proof of who they are.</P>

      <H>Decide who gets in</H>
      <List
        items={[
          <><b>Anyone with the link.</b> Nothing to do.</>,
          <><b>A code.</b> Type one when you make the link. {NAME} asks for it.</>,
          <><b>Your own way,</b> like a PIN for each person. Your app shows the screen, and its server decides.</>,
        ]}
      />
      <P>For your own way, add <C>{`"guests": { "enter": "server" }`}</C> to <C>lineform.json</C>:</P>
      <Code lang="tsx">{`if (guest && !guest.in) return <EnterCode name="pin" label="Your PIN" digits />;`}</Code>
      <Code lang="ts">{`// server/index.ts
guests: {
  async enter({ answers }, ctx) {
    const { items: [c] } = await ctx.data.query("cleaners", { where: { pin: answers.pin ?? "" } });
    return c ? { id: c.id, name: c.name } : { error: "That PIN isn't right" };
  },
}`}</Code>
      <P>{NAME} limits wrong tries. Use at least 6 digits. When you remove someone, call <C>ctx.guests.signOut(id)</C> too, so they're out on phones they're already using.</P>

      <H>Keep secrets out</H>
      <P>Links get passed on, and an app's code loads before it asks who someone is. Don't put a door code or a password in the code, or anywhere guests can see.</P>

      <H>Try it first</H>
      <P>On the app's page, <b>Try as a guest</b> opens a draft the way a guest sees it, with test data.</P>
    </>
  );
}
