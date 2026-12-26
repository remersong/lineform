// The experiments. `kind` says what the honest expectation is, shown after you rate so it doesn't bias you:
// "web-strength" works as well as native, "bridge" needed the Lineform hub's native help, "gap" is a known weakness.
export type Test = { id: string; title: string; try: string; kind: "web-strength" | "bridge" | "gap" | "mixed"; why: string };

export const TESTS: Test[] = [
  {
    id: "nav",
    title: "Moving between screens",
    try: "Open a test, then come back by dragging in from the left edge, slowly and then quickly, like in Settings.",
    kind: "bridge",
    why: "This is @lineform/ui's navigation stack: the screen follows your finger and your release speed decides whether it goes back. It's rebuilt in JavaScript once, by the platform, so every app gets it.",
  },
  {
    id: "scroll",
    title: "Long list",
    try: "Flick fast through 2,000 rows. Watch the sticky letters. Tap the status bar to jump to the top.",
    kind: "web-strength",
    why: "WebKit scrolling is the same native scroll view iOS apps use, momentum and rubber-banding included. Huge lists still cost memory unless virtualized.",
  },
  {
    id: "swipe",
    title: "Swipe and drag",
    try: "Swipe a row left to reveal Delete and Flag. Swipe all the way to delete (feel the tick when it arms).",
    kind: "bridge",
    why: "@lineform/ui's SwipeRow, with Motion springs and a native haptic when a full swipe arms, like Mail.",
  },
  {
    id: "sheet",
    title: "Bottom sheet",
    try: "Open the sheet, drag it between its two stops, scroll inside it, and flick it down to close.",
    kind: "bridge",
    why: "@lineform/ui's Sheet: detents, dimming that follows your finger, and springs that keep your flick's speed. Compare with a sheet in Maps.",
  },
  {
    id: "keyboard",
    title: "Typing",
    try: "Fill in the fields. Notice the keyboard types, the date picker, the bar above the keyboard, and whether Save stays reachable.",
    kind: "mixed",
    why: "Native keyboards and wheel pickers come for free. The hub now removes the ‹ › Done bar web views add above the keyboard and shrinks the app to fit above it, so the footer stays put, like a native screen.",
  },
  {
    id: "haptics",
    title: "Haptics",
    try: "Tap the buttons. Do you feel each one?",
    kind: "bridge",
    why: "iOS WebKit has no haptics API, so the hub plays them natively when the app asks through the bridge (lineform.haptics). Same fix as location: the hub fills the gap.",
  },
  {
    id: "camera",
    title: "Camera and photos",
    try: "Take a photo or pick one.",
    kind: "bridge",
    why: "The hub opens the native camera or photo picker (no web file menu) and resizes the photo before the app gets it. Live camera previews and scanning are still harder for web apps.",
  },
  {
    id: "location",
    title: "Location",
    try: "Tap Locate.",
    kind: "bridge",
    why: "Works because the hub answers through the bridge with CoreLocation. A plain mobile website in Safari can do this too, but only over https.",
  },
  {
    id: "motion",
    title: "Animation smoothness",
    try: "Watch the moving dot and the frame counter.",
    kind: "mixed",
    why: "CSS transforms run on the GPU and are smooth. Your iPhone screen may refresh at 120 Hz, but web content is often capped at 60 fps, which shows up as subtly less fluid motion.",
  },
  {
    id: "offline",
    title: "Offline",
    try: "Turn on Airplane Mode, go back to the Lineform library, reopen this app. Then try rating something.",
    kind: "mixed",
    why: "The hub saves apps on the phone, so they open offline. Saving data offline isn't supported yet (ADR-010), so writes fail until you're back online.",
  },
  {
    id: "update",
    title: "Instant updates",
    try: "Note the version below. When I publish a new one, go back to the library and reopen the app.",
    kind: "web-strength",
    why: "No App Store review or download: a new version is live the next time the app opens. This is the biggest advantage of web apps.",
  },
  {
    id: "press",
    title: "Long-press and selection",
    try: "Long-press text anywhere in this app, then the address in the second box.",
    kind: "bridge",
    why: "Web pages let you select any text, which feels like a website. The builder now turns that off for every app, like native apps, and apps opt specific text back in.",
  },
  {
    id: "controls",
    title: "Controls",
    try: "Flip the switch, tap the segments, step the number, pull this screen down, and show a toast.",
    kind: "bridge",
    why: "@lineform/ui's Segmented, Toggle, Stepper, PullToRefresh and Toast: iOS sizes, timing and haptic ticks, built once for every app.",
  },
  {
    id: "dark",
    title: "Dark mode",
    try: "Switch Dark Mode in Control Center while this app is open.",
    kind: "web-strength",
    why: "CSS follows the system appearance instantly, like a native app.",
  },
];

export const NEVER = [
  ["Home Screen widgets, Live Activities, Dynamic Island", "Need native extensions. Lineform can't run app code outside the hub."],
  ["Work in the background (timers, syncing, tracking)", "Web views are suspended when you leave the app."],
  ["Push notifications", "Possible through the hub (planned: reminders now, push later), not from the app alone."],
  ["Face ID, Bluetooth, NFC, HealthKit, Siri", "Each would need the hub to add a bridge feature; HealthKit and Siri also need a paid developer account."],
  ["Its own App Store listing and icon", "Apps live inside the Lineform hub."],
];
