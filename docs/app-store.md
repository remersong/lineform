# App Store approval

What the iPhone hub needs before it goes to App Review. Checked against the
[App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) and the hub's code on 2026-12-26.
Reread the guidelines before submitting, since they change. How the hub works is in `ios.md`.

**The position:** the hub is a host for HTML5 mini apps (guideline 4.7), not an app builder. Guideline 2.5.2 bans
downloading code that adds or changes features, and 4.7 is the exception we rely on.

## Ask Apple first
The answers could change the design, so get them before building most of the list.
- [ ] Which native features can mini apps use (4.7.2)? Today: reminders, location, photos and camera, haptics, dialogs,
      share sheet. 4.7.2 needs Apple's permission for each: keep haptics, and ask for reminders first, since they matter most.
      If Apple refuses reminders for apps, make them a Lineform feature that people set up themselves
- [ ] How does the index of all software (4.7.4) work when most apps are private to a few people?
- [ ] Can people preview their own unpublished apps in the hub (2.5.2)?
- [ ] Are our age ratings enough for 4.7.5 (ADR-052)?

Book a 30-minute App Review appointment, or write, at developer.apple.com/contact. To send with the request:

> Lineform (Apple ID 6854421306) is a hub for small HTML5 apps that people make and share, mostly with friends and family. We'd like to follow 4.7
> correctly before submitting.
> 1. 4.7.2: apps run in a WKWebView. With the person's permission, may they use these through our bridge: local notifications (reminders the person
>    sets), location while the app is open, haptics, native dialogs and the share sheet? How do we ask for permission?
> 2. 4.7.4: most apps are private to a few invited people. Should the index list only apps open to anyone, or private ones too? Where do we send it?
> 3. 4.7.5: Lineform is 13+. Everyone gives a birth month at sign-up. Makers must say what's in an app, which rates it 13+, 16+ or 18+; our server
>    keeps younger people out, and moderators can raise a rating. Is that enough, or do you also expect the Declared Age Range API?
> 4. 2.5.2: may people preview their own unpublished app inside Lineform? For now our App Store build opens previews in Safari.

## Must do

### Account and legal
- [x] Apple Developer Program: a friend's individual account, with their name as the seller (`ios.md`, TestFlight)
- [x] Bundle ID: `dev.lineform.hub`. It can't change after the first upload
- [ ] Settle the name and domain
- [x] Publish a privacy policy, terms, content rules and a support contact (1.2, 5.1.1)

### Mini app rules
- [x] Leave live previews out of the App Store build (2.5.2): they open in Safari there
- [x] Ask for consent per app before sharing location or personal data (4.7.3): ADR-046
- [x] Give every app an age rating people can see (4.7.5): ADR-052
- [ ] Give every app a universal link and a description (4.7.4). It has a name and a maker
- [ ] Build the index of apps and their metadata (4.7.4)
- [x] Restrict apps above the hub's age rating by verified or declared age (4.7.5): birth month, ADR-052
- [ ] Use Apple's Declared Age Range on iOS 26. The account holder has to add the capability to the App ID and make a new profile first

### Accounts and safety
- [x] Offer Sign in with Apple, or an equivalent private login, alongside Google (4.8): ADR-048
- [ ] Tell Apple when someone who used it deletes their account (5.1.1(v)). Needs a Sign in with Apple key from the account holder
- [x] Account deletion inside the app, including what happens to owned apps and shared data (5.1.1(v)): ADR-039
- [ ] Filter objectionable content (1.2, 4.7.1). Done: slurs in the names of people, apps and groups, and profiles. Pictures and what's
      inside apps rely on reports; see if Apple wants more
- [ ] Finish and test reporting and blocking on iPhone (1.2, 4.7.1)
- [x] Let moderators take down a whole app or account: ADR-046
- [ ] Response time (1.2 and 4.7.1 say "timely", with no number). The terms promise to look at every report, the most serious first.
      Reviewers have been known to ask for 24 hours, so be ready to add one

### The iPhone app
- [x] Add a privacy manifest (`apps/ios/Sources/PrivacyInfo.xcprivacy`)
- [ ] Fill in the privacy labels, matching the manifest
- [x] Remove the localhost default, `NSAllowsLocalNetworking` and the local network permission from the release build
- [x] Give new users something useful to open (2.1, 4.2): demo apps, ADR-050
- [ ] Test on real iPhones: offline, denied permissions, VoiceOver, large text

### Submission
- [x] Demo account with several polished apps and sample data (2.1): `deploy.md`
- [ ] Clear the rights to third-party content in those apps, such as Marquee's movie data (5.2.2)
- [ ] Review notes that explain 4.7, moderation and each native feature honestly
- [ ] Screenshots that show using apps, not building them

## Maybe
- [ ] Cut reminders, photos, location or haptics if Apple says no
- [ ] Limit the first version to invited teams, without friends or profiles
- [ ] Request [unlisted distribution](https://developer.apple.com/support/unlisted-app-distribution) (still reviewed)
- [ ] Review each app before it can be shared
- [ ] Leave Meds and Liquor Finder out of the demo account
- [ ] Reword anything that sounds like an app store or a home screen (3.2.2(i), 2.5.8)
- [ ] Talk to a lawyer about privacy, children, and liability for other people's apps

## Keeping live previews
| Where | Experience | Risk |
|---|---|---|
| Your own development build | Same as today | None from App Review |
| Internal TestFlight, for the team | Same as today | Low. External TestFlight is reviewed |
| Safari on the phone, opened by QR code | Live updates, without the hub's native features | Low |
| The public App Store hub | Same as today | High. Ask Apple, then try adding it after approval |

- [x] Split the hub into development and team builds with previews and an App Store build that doesn't contain that code
- [x] Open a preview in Safari from the hub (`/apps/:id/live`, "Open in Safari" at the top of the library)
- [ ] Open that page from a QR code in the desktop app and web editor

Never hide previews behind a remote switch during review. Concealing features can end the developer account.

## Age rating answers
For App Store Connect → App Information → Age Ratings. They describe Lineform itself and the apps open to everyone; apps above that are held back by
age (4.7.5). Result: **13+**. Answer again when what Lineform does changes.

| Question | Answer | Why |
|---|---|---|
| Parental controls | No | A parent has nothing to set |
| Age assurance | Yes | Everyone gives a birth month, and 16+ and 18+ apps are closed to younger people |
| Unrestricted web access | No | Apps can open a link in Safari's view, but there's no address bar to type in |
| User-generated content | Yes | People make apps and add things to them |
| Social media | Yes | An app can be a feed for everyone in it, with likes and comments |
| Social media disabled under 13 | No | Nobody under 13 can have an account, but Apple only counts apps that call its Declared Age Range |
| Messaging and chat | Yes | Apps can have chats |
| Shared location | Yes | An app can share a place with others, after asking |
| Advertising | No | |
| Profanity, horror, alcohol, mature themes, sexual content, medical, cartoon or realistic violence, weapons, simulated gambling | Infrequent at most | People write what's in apps; anything built around these is 16+ or 18+ |
| Health or wellness topics; contests | Yes; infrequent | A habit tracker, or a score table among friends |
| Dating, gambling, graphic content, loot boxes | None | Dating apps are 18+. The rest isn't allowed |
| Override | 13+ or higher | The terms say 13 |
