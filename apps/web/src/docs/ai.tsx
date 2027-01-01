// Docs: Lineform from inside an AI (the connector, /mcp). Claude's directory links here, so it has to work as the connector's only instructions.
// The tools are in apps/api/src/mcp.ts: when what they do changes, change this too.
import { claudeListing } from "../start/messages";
import { NAME } from "../brand";
import { A, C, H, List, P, Table } from "./parts";

export function Ai({ origin }: { origin: string }) {
  return (
    <>
      <P>Connect {NAME} to Claude, ChatGPT or another AI, and you can make and change apps by asking for them in a chat. The AI writes the app. {NAME} builds it, stores its data and puts it on phones.</P>

      <H>What you need</H>
      <List items={[<>A {NAME} account, which is free. You can make one while connecting.</>, <>An AI that can use connectors, also called MCP servers.</>, <>A browser. Your apps build in it, so you open a link while the AI works.</>]} />

      <H>Connect it to Claude</H>
      <List
        items={[
          <>Open <a href={claudeListing} target="_blank" rel="noreferrer" className="font-semibold text-brand hover:underline">{NAME} in Claude's directory</a> and add it. If that page doesn't open, go to <b>Customize</b>, then <b>Connectors</b>, choose <b>Add custom connector</b>, name it {NAME} and give it this address: <C>{`${origin}/mcp`}</C></>,
          <>Connect it. A {NAME} page opens. Sign in, check what Claude will be able to do, and press <b>Allow</b>.</>,
          <>Start a chat and ask for something.</>,
        ]}
      />
      <P>It shows up in Claude Code too, if you use the same account there. For Codex, Grok and others, <A to="/start">Make an app</A> has the steps.</P>

      <H>Things to ask</H>
      <List
        items={[
          <>"Make a {NAME} app for the people I live with to keep track of chores. Show whose turn it is, and when someone taps Done, go to the next person."</>,
          <>"In my Turns app on {NAME}, add a way to skip your turn. Save it as a draft so I can try it first."</>,
          <>"Did anyone run into errors in my {NAME} apps this month? Fix what you can."</>,
          <>"What have people asked me to change in my {NAME} apps?"</>,
        ]}
      />

      <H>How it goes</H>
      <P>The AI saves each version as a draft. Only the people who run the app can open drafts, and everyone else keeps the live version. The AI gives you a link to the app's page: open it and keep it open for a few seconds while the draft builds. Try the draft there, ask for changes, and say so when you want it live.</P>

      <H>What the AI can do</H>
      <Table
        head={["It can", "What that means"]}
        rows={[
          ["See your apps", "Their names, versions and code, for apps you run or are in."],
          ["Make apps and save drafts", "Nobody else sees a draft, and nothing is replaced."],
          ["Make a version live", "This changes the app for everyone in it. Your AI should ask you first."],
          ["See errors and logs", "What went wrong for people in your apps, and what an app's own server printed."],
          ["Read an app's data", "Only what you can see in the app yourself. It can't change or delete data."],
          ["See what people asked for", "And mark a request as done or not happening."],
        ]}
      />
      <P>It can't delete apps, share them, or change your account. Those are in {NAME} only. What you let an AI read goes to the company that runs it. <A to="/privacy">Privacy</A> has the rest.</P>

      <H>When something's wrong</H>
      <Table
        head={["You see", "What to do"]}
        rows={[
          ["A version is waiting to build", <>Open the link the AI gave you, signed in with the same {NAME} account, and keep it open. Then tell the AI it's open.</>],
          ["The AI can't find your app", <>It may be connected to a different account. Disconnect {NAME} in the AI, then connect it again with the right one.</>],
          ["The AI writes code in the chat and makes no app", <>Check that {NAME} is turned on for that chat, and say "use {NAME}".</>],
          ["It says it isn't connected", <>Connect it again in the AI's settings. Your apps aren't affected.</>],
          ["Too many versions", "You can save 30 versions of an app in an hour. Wait a bit and go on."],
        ]}
      />
      <P>To disconnect an AI, open your Account page and look under <b>Connected</b>. It works right away, and your apps stay. For anything else, <A to="/support">write to us</A>.</P>
    </>
  );
}
