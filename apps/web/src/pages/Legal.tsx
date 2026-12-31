// /privacy, /terms and /support, open to anyone. They describe what the code does: when that changes (what's stored, who can see it, who it's
// sent to), change them too.
import type { ReactNode } from "react";
import { NAME } from "../brand";

const UPDATED = "December 31, 2026";
const CONTACT = "remersong@gmail.com";
/** Who runs it. The same name as the maker in OpenAI's plugin directory, which checks (docs/plugin.md). */
const MAKER = "Robert Glazer";

const PRIVACY: [string, ReactNode][] = [
  ["What we keep", <>
    <p>From Google, when you sign in: your email address, your name and an ID for your Google account. We never see your password, and we can't read your Gmail, files or contacts. If you sign in with Apple instead, we get the same from Apple, and you can hide your email address.</p>
    <p>What you give us: your profile and picture, your friends and connections, the apps you make with every saved version, and what you add in apps.</p>
    <p>The month and year you were born, which we ask once, to keep apps for older people away from younger ones. After you turn 18 we keep only that you're an adult. Apps and other people never see it.</p>
    <p>What happens in the background: when you signed in, and errors apps run into, with the account they happened to.</p>
  </>],
  ["What apps get about you", <>
    <p>The first time you open an app someone else made, we ask whether to share your name and picture with it. It opens either way. An app also has to ask before it gets your location or sends you reminders. You can change your answers in the app's menu.</p>
    <p>Apps never get your email address from us.</p>
  </>],
  ["Who can see what you add to an app", <>
    <p>Each app decides which of the people in it see what you add. Some things are shared, and some are shown only to you.</p>
    <p>Before you join an app, and any time after in its info, we tell you who can see what you add. <strong>Whoever runs an app sees what's shared with them in it, like anyone else.</strong> We don't show them your private things, only how many there are. They don't see your email address, or your name unless you share it with the app or you know each other.</p>
    <p>If an update would show more, we ask you before it opens, and what you added before stays as it was.</p>
    <p>The app's code is written by its maker, though. When an app shares things, has a server or connects to other sites, its code could pass on what you type. When it can't do any of that, we say so. Join apps from people you trust.</p>
    <p>We keep a list of what the people who run an app do, such as putting out a version or downloading data, and everyone in the app can see it.</p>
    <p>The few people who run {NAME} can reach the database, to keep it working and to handle reports. We don't look through it otherwise.</p>
    <p>If you report someone, we get a copy of what you reported. For most reports about a person, so do the app's owner and admins. Reports about an app itself come only to us.</p>
  </>],
  ["Where it goes", <>
    <p>{NAME} runs on Cloudflare, which stores the data for us. Google and Apple handle signing in. We don't sell your data, show ads or use tracking.</p>
    <p>An app can send data to other services, such as a map. The app's info lists the addresses it can reach. If you connect an AI, it can read what you let it work on, and its own privacy policy applies.</p>
  </>],
  ["Cookies", <p>One keeps you signed in. Another lasts up to ten minutes while you sign in with Google. Your browser also remembers a few settings for this site.</p>],
  ["Taking it with you, or deleting it", <>
    <p>You can download what you added to any app, and the code of any app you own.</p>
    <p>You can delete your account from your Account page. That deletes your profile, your apps for everyone in them, and what you added to other people's apps. It happens right away and can't be undone. Copies can remain in Cloudflare's database history for up to 30 days.</p>
  </>],
  ["Children", <p>{NAME} isn't for children under 13. If someone tells us they're younger, we close the account right away, don't keep the date they gave, and delete the account after 14 days. If you think a child is using {NAME}, write to us.</p>],
  ["Changes", <p>If this changes, the date at the top changes too.</p>],
];

const TERMS: [string, ReactNode][] = [
  ["Your apps are yours", <p>You own the code and the data you put in {NAME}. You let us store, copy and show them only as needed to run the service for you and the people you invite.</p>],
  ["What you're responsible for", <>
    <p>You're responsible for the apps you make, including code an AI wrote for you, and for what you add to other people's apps.</p>
    <p>Don't use an app to get at what people were told is private. If it sends what they add somewhere, only use it for what they'd expect.</p>
  </>],
  ["What isn't allowed", <>
    <p>Breaking the law, harassing people, sexual content involving minors, pretending to be someone else, collecting passwords or payment details, spreading malware, sending spam, or trying to get into data that isn't yours.</p>
    <p>Also not allowed, at any age rating: pornography or explicit sexual content, betting with real money, selling drugs or weapons, graphic violence meant to shock, and anything that encourages people to hurt themselves or others.</p>
    <p>We can take down an app or close an account that does any of this. You can report an app from its menu, and a person from the app's people screen. We look at every report, the most serious first.</p>
    <p>If your app or account was taken down and you think that's a mistake, write to us at the address below.</p>
  </>],
  ["Age ratings", <>
    <p>If you make an app, you have to say what's in it, honestly. That decides whether it's for everyone, 16 and over, or 18 and over. People who are too young can't open it. An app that doesn't say is closed to people under 18, except its owner.</p>
    <p>You can report a rating that seems wrong. We can raise one, and take down apps that hide what's in them.</p>
  </>],
  ["What to expect from us", <>
    <p>{NAME} is new, free and run by a very small team. It can change, break or stop, and it comes without a warranty. Keep your own copy of anything you can't lose.</p>
    <p>As far as the law allows, we aren't liable for losses from using it.</p>
    <p>Don't use it where a failure could hurt someone, such as for emergencies or medical decisions.</p>
  </>],
  ["Age", <p>You need to be at least 13, or older if your country requires it for signing up on your own. Give your real birth month when we ask.</p>],
  ["Leaving", <p>You can delete your account at any time from your Account page.</p>],
];

const SUPPORT: [string, ReactNode][] = [
  ["An AI says it can't use the terminal or the network", <p>Start again from <a href="/start" className="font-semibold underline decoration-2 underline-offset-4">Make an app</a> and pick the AI you're using. If you're in a normal chat, or on a phone, use copy and paste.</p>],
  ["A version is waiting to build", <p>Apps build in your browser. Sign in to {NAME}, open the app's page and keep it open for a minute, then tell your AI to check again.</p>],
  ["An app shows an error, or a blank page", <p>Tell your AI what you see and ask it to look at the app's errors. If an update broke it, you can go back to an earlier version on the app's page.</p>],
  ["Disconnect an AI", <p>On your Account page, under Connected. It works right away. Your apps stay.</p>],
  ["Report an app or a person", <p>Use the app's menu, or the app's people screen. We look at every report, the most serious first.</p>],
  ["Delete your account", <p>On your Account page. It deletes your apps for everyone in them, and can't be undone.</p>],
];

const PAGES: Record<string, { title: string; sections: [string, ReactNode][] }> = {
  "/privacy": { title: "Privacy", sections: PRIVACY },
  "/terms": { title: "Terms", sections: TERMS },
  "/support": { title: "Support", sections: SUPPORT },
};

export default function Legal() {
  const page = PAGES[location.pathname] ?? PAGES["/terms"]!;
  const support = page.sections === SUPPORT;
  const link = "font-semibold underline decoration-2 underline-offset-4 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#1d4ed8]";
  return (
    <main className="h-full overflow-y-auto bg-white text-[18px] leading-[1.6] text-[#17181b] [color-scheme:light]">
      <div className="mx-auto max-w-[680px] px-5 pt-12 pb-20 sm:px-8 lg:pt-20">
        <a href="/" className={link}>{NAME}</a>
        <h1 className="mt-10 text-[clamp(38px,6vw,60px)] leading-[1.05] font-semibold tracking-[-0.04em]">{page.title}</h1>
        {support ? <p className="mt-3 text-pretty">{NAME} is made and run by {MAKER}. Write to <a href={`mailto:${CONTACT}`} className={link}>{CONTACT}</a> about anything. Say which app it's about and what you saw. These come up most:</p> : <p className="mt-3 text-black/60">{UPDATED}. {NAME} is made and run by {MAKER}.</p>}
        {page.sections.map(([title, body]) => (
          <section key={title} className="mt-10 space-y-3 text-pretty">
            <h2 className="text-[22px] font-semibold">{title}</h2>
            {body}
          </section>
        ))}
        {!support && (
          <section className="mt-10 space-y-3">
            <h2 className="text-[22px] font-semibold">Contact</h2>
            <p>Email <a href={`mailto:${CONTACT}`} className={link}>{CONTACT}</a>.</p>
          </section>
        )}
        <p className="mt-14 flex gap-5">{Object.entries(PAGES).filter(([, p]) => p !== page).map(([to, p]) => <a key={to} href={to} className={link}>{p.title}</a>)}</p>
      </div>
    </main>
  );
}
