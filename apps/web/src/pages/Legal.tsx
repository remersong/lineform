// /privacy and /terms, open to anyone. They describe what the code does: when that changes (what's stored, who can see it, who it's
// sent to), change them too.
import type { ReactNode } from "react";
import { NAME } from "../brand";

const UPDATED = "December 26, 2026";
const CONTACT = "remersong@gmail.com";

const PRIVACY: [string, ReactNode][] = [
  ["What we keep", <>
    <p>From Google, when you sign in: your email address, your name and an ID for your Google account. We never see your password, and we can't read your Gmail, files or contacts. If you sign in with Apple instead, we get the same from Apple, and you can hide your email address.</p>
    <p>What you give us: your profile and picture, your friends and connections, the apps you make with every saved version, and what you add in apps.</p>
    <p>What happens in the background: when you signed in, and errors apps run into, with the account they happened to.</p>
  </>],
  ["What apps get about you", <>
    <p>The first time you open an app someone else made, we ask whether to share your name and picture with it. It opens either way. An app also has to ask before it gets your location or sends you reminders. You can change your answers in the app's menu.</p>
    <p>Apps never get your email address from us.</p>
  </>],
  ["Who can see what you add to an app", <>
    <p>Each app decides which of the people in it see what you add. Some things are shared, and some are shown only to you.</p>
    <p><strong>The person who runs an app, and any admins they choose, can read everything saved in it</strong>, including what the app shows only to you. They also see your email address. Join apps from people you trust.</p>
    <p>If you report someone, we get a copy of what you reported. For most reports about a person, so do the app's owner and admins. Reports about an app itself come only to us.</p>
  </>],
  ["Where it goes", <>
    <p>{NAME} runs on Cloudflare, which stores the data for us. Google and Apple handle signing in. We don't sell your data, show ads or use tracking.</p>
    <p>An app can send data to other services, such as a map. The app's info lists the addresses it can reach. If you connect an AI, it can read what you let it work on, and its own privacy policy applies.</p>
  </>],
  ["Cookies", <p>One keeps you signed in. Another lasts up to ten minutes while you sign in with Google. Your browser also remembers a few settings for this site.</p>],
  ["Taking it with you, or deleting it", <>
    <p>You can download the code and data of any app you own.</p>
    <p>You can delete your account from your Account page. That deletes your profile, your apps for everyone in them, and what you added to other people's apps. It happens right away and can't be undone. Copies can remain in Cloudflare's database history for up to 30 days.</p>
  </>],
  ["Children", <p>{NAME} isn't for children under 13.</p>],
  ["Changes", <p>If this changes, the date at the top changes too.</p>],
];

const TERMS: [string, ReactNode][] = [
  ["Your apps are yours", <p>You own the code and the data you put in {NAME}. You let us store, copy and show them only as needed to run the service for you and the people you invite.</p>],
  ["What you're responsible for", <>
    <p>You're responsible for the apps you make, including code an AI wrote for you, and for what you add to other people's apps.</p>
    <p>If you invite people to an app, you can see what they save in it. Only use it for what they'd expect.</p>
  </>],
  ["What isn't allowed", <>
    <p>Breaking the law, harassing people, sexual content involving minors, pretending to be someone else, collecting passwords or payment details, spreading malware, sending spam, or trying to get into data that isn't yours.</p>
    <p>We can take down an app or close an account that does any of this. You can report an app from its menu, and a person from the app's people screen. We look at every report, the most serious first.</p>
    <p>If your app or account was taken down and you think that's a mistake, write to us at the address below.</p>
  </>],
  ["What to expect from us", <>
    <p>{NAME} is new, free and run by a very small team. It can change, break or stop, and it comes without a warranty. Keep your own copy of anything you can't lose.</p>
    <p>As far as the law allows, we aren't liable for losses from using it.</p>
    <p>Don't use it where a failure could hurt someone, such as for emergencies or medical decisions.</p>
  </>],
  ["Age", <p>You need to be at least 13, or older if your country requires it for signing up on your own.</p>],
  ["Leaving", <p>You can delete your account at any time from your Account page.</p>],
];

export default function Legal() {
  const privacy = location.pathname === "/privacy";
  const link = "font-semibold underline decoration-2 underline-offset-4 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#1d4ed8]";
  return (
    <main className="h-full overflow-y-auto bg-white text-[18px] leading-[1.6] text-[#17181b] [color-scheme:light]">
      <div className="mx-auto max-w-[680px] px-5 pt-12 pb-20 sm:px-8 lg:pt-20">
        <a href="/" className={link}>{NAME}</a>
        <h1 className="mt-10 text-[clamp(38px,6vw,60px)] leading-[1.05] font-semibold tracking-[-0.04em]">{privacy ? "Privacy" : "Terms"}</h1>
        <p className="mt-3 text-black/60">{UPDATED}</p>
        {(privacy ? PRIVACY : TERMS).map(([title, body]) => (
          <section key={title} className="mt-10 space-y-3 text-pretty">
            <h2 className="text-[22px] font-semibold">{title}</h2>
            {body}
          </section>
        ))}
        <section className="mt-10 space-y-3">
          <h2 className="text-[22px] font-semibold">Contact</h2>
          <p>Email <a href={`mailto:${CONTACT}`} className={link}>{CONTACT}</a>.</p>
        </section>
        <p className="mt-14">{privacy ? <a href="/terms" className={link}>Terms</a> : <a href="/privacy" className={link}>Privacy</a>}</p>
      </div>
    </main>
  );
}
