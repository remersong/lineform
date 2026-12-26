# App Store approval

What the iPhone hub needs before it goes to App Review. Checked against the
[App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) and the hub's code on 2026-12-26.
Reread the guidelines before submitting, since they change. How the hub works is in `ios.md`.

**The position:** the hub is a host for HTML5 mini apps (guideline 4.7), not an app builder. Guideline 2.5.2 bans
downloading code that adds or changes features, and 4.7 is the exception we rely on.

## Ask Apple first
The answers could change the design, so get them before building most of the list.
- [ ] Which native features can mini apps use (4.7.2)? Today: reminders, location, photos and camera, haptics, dialogs,
      share sheet
- [ ] How does the index of all software (4.7.4) work when most apps are private to a few people?
- [ ] Can people preview their own unpublished apps in the hub (2.5.2)?

## Must do

### Account and legal
- [ ] Join the Apple Developer Program; decide whether to enroll as a person or a company
- [x] Bundle ID: `dev.lineform.hub`. It can't change after the first upload
- [ ] Settle the name and domain
- [ ] Publish a privacy policy, terms, content rules and a support contact (1.2, 5.1.1)

### Mini app rules
- [ ] Leave live previews and unpublished drafts out of the App Store build (2.5.2)
- [ ] Ask for consent per app before sharing location or personal data (4.7.3). Today iOS asks once for the whole hub.
      This changes ADR-025, so it needs a new ADR
- [ ] Give every app a universal link, name, description, maker and age rating (4.7.4, 4.7.5)
- [ ] Build the index of apps and their metadata (4.7.4)
- [ ] Restrict apps above the hub's age rating by verified or declared age (4.7.5)

### Accounts and safety
- [ ] Offer Sign in with Apple, or an equivalent private login, alongside Google (4.8)
- [x] Account deletion inside the app, including what happens to owned apps and shared data (5.1.1(v)): ADR-039
- [ ] Filter objectionable names, pictures, text and apps (1.2, 4.7.1)
- [ ] Finish and test reporting and blocking on iPhone (1.2, 4.7.1)
- [ ] Let moderators take down a whole app or account, and commit to a response time

### The iPhone app
- [ ] Add a privacy manifest (the hub uses `UserDefaults`) and fill in the privacy labels
- [ ] Remove the localhost default, `NSAllowsLocalNetworking` and the local network permission from the release build
- [ ] Give new users something useful to open. The empty library tells them to use `lineform create` (2.1, 4.2)
- [ ] Test on real iPhones: offline, denied permissions, VoiceOver, large text

### Submission
- [ ] Demo account with several polished apps and sample data (2.1)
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

- [ ] Split the hub into a development build with previews and an App Store build that doesn't contain that code
- [ ] Open a preview in Safari from a QR code in the desktop app and web editor

Never hide previews behind a remote switch during review. Concealing features can end the developer account.
