import AVFoundation
import SwiftUI

// Make an app: how it works, all of it, without leaving the hub (ADR-061). It says what the website's /start says, in the same order, made for a phone: what
// you can do right here comes apart from what needs a computer, and getting there is always one tap away (Website.swift). It explains and it links. It
// never makes an app: the hub is a host for mini apps, not an app builder (docs/app-store.md).

extension Color {
    /// What Lineform does for every app.
    static let base = Color(red: 0x1d / 255, green: 0x4e / 255, blue: 0xd8 / 255)
    static let onBase = Color(red: 0xd6 / 255, green: 0xe0 / 255, blue: 0xff / 255)
    /// What you do. Not Color.brand, which people can change, maybe to blue.
    static let yours = Color(red: 0xd4 / 255, green: 0x43 / 255, blue: 0x1b / 255)
}

/// The way in, under the apps in the library.
struct MakeAppRow: View {
    let open: () -> Void
    var body: some View {
        Button(action: open) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Make your own app").font(.hub(size: 16, weight: .bold))
                    Text("How it works, and where to start").font(.hub(size: 14)).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                GlyphView(name: "chevron-right", size: 18, color: .secondary)
            }
            .padding(.vertical, 14)
            .hubCard()
            .contentShape(Rectangle())
        }
        .buttonStyle(TilePress())
    }
}

/// The page, inside the library's sheet (HubPageID.make). `idea` is one you chose to make.
struct MakeAppPage: View {
    @Binding var idea: String?
    @State private var trying = testArgument("LineformScreen") == "starter"

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let idea {
                VStack(alignment: .leading, spacing: 10) {
                    Text("“\(idea)”").font(.hub(size: 18, weight: .bold)).foregroundStyle(.white).fixedSize(horizontal: false, vertical: true)
                    HStack {
                        Text("It goes along to the AI you pick.").font(.hub(size: 14)).foregroundStyle(.white.opacity(0.9))
                        Spacer()
                        Button("Leave it out") { withAnimation { self.idea = nil } }.font(.hub(size: 14, weight: .bold)).foregroundStyle(.white)
                    }
                }
                .padding(16)
                .background(Color.yours, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                .padding(.bottom, 26)
                AIPicker(title: "Which AI should make it?", idea: idea)
                Color.clear.frame(height: 56)
            }

            Text("Half of your app is already built").font(.hub(size: 33, weight: .heavy)).kerning(-1).lineSpacing(-2).accessibilityAddTraits(.isHeader)
            Text("Every app here started as the same small one, and it already works. You, or an AI, change what's on top until it's yours.")
                .modifier(Lead()).padding(.top, 10)
            Stage { trying = true }.padding(.top, 24)
            (Text("Everything above the blue is yours to change: ").font(.hub(size: 17, weight: .semibold)).foregroundColor(.primary)
                + Text("what it does, how it looks, what it remembers. The blue is ours to look after, so you never set up a server, a database or a sign-in."))
                .modifier(Lead()).padding(.top, 20)

            Heading("Three ways to change it").padding(.top, 56)
            HStack(spacing: 18) {
                HStack(spacing: 8) { Circle().fill(Color.yours).frame(width: 13, height: 13); Text("You do it") }
                HStack(spacing: 8) { Circle().strokeBorder(Color.primary.opacity(0.25), lineWidth: 2.5).frame(width: 13, height: 13); Text("It's done for you") }
            }
            .font(.hub(size: 15)).padding(.top, 10).padding(.bottom, 24)
            Way(title: "By hand", about: "An app is a folder of files. Download it from the website, change it in any editor, and upload it again.",
                who: [(true, "You do"), (true, "You do"), (true, "You do")]) {
                Fold("What's in the folder") { Files() }
            }
            Way(title: "With our Mac app", about: "It keeps the folder on your Mac, and sends it back when you press a button. You do the middle, and watch the app change as you save. Claude Code or Codex can do that part too.",
                who: [(false, "Mac app"), (true, "You do"), (false, "Mac app")]) {
                Fold("See it working") {
                    Clip(name: "mac", loops: true).aspectRatio(1280.0 / 800, contentMode: .fit)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.primary.opacity(0.12)))
                        .accessibilityLabel("The Mac app: a file is saved, and the app beside it changes")
                    Text("Each time a file is saved, the app beside it changes. One button sends it to \(Brand.name) as a new version.")
                        .font(.hub(size: 15)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
            }
            Way(title: "With your AI", about: "An AI like ChatGPT or Claude connects to \(Brand.name) and does all three. You say what you want, try what it makes, and say what to change.",
                ask: "Make me a \(Brand.name) app for what's in our freezer", who: [(false, "Your AI"), (false, "Your AI"), (false, "Your AI")]) { EmptyView() }

            Heading("Your AI and \(Brand.name) talk to each other").padding(.top, 48)
            Text("You only see the chat. Here's what \(Brand.name) was doing while Codex made somebody a packing list.").modifier(Lead()).padding(.top, 10)
            Talk().padding(.top, 22)

            if idea == nil { AIPicker(title: "Which AI should you use?").padding(.top, 56) }

            Heading("Good to know").padding(.top, 56)
            Questions().padding(.top, 14)
        }
        .padding(.top, 4)
        .padding(.bottom, 70) // the bar
        .fullScreenCover(isPresented: $trying) { StarterAppView() }
    }
}

/// For an app you already have: which AI, and how.
struct ChangeAppView: View {
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var session: Session
    let app: AppSummary
    private var page: WebPage { WebPage(title: "Change \(app.name)", path: "/start/compare", appId: app.id) }

    var body: some View {
        VStack(spacing: 0) {
            PageBar { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text("Change \(app.name)").font(.hub(size: 30, weight: .heavy)).kerning(-0.8).accessibilityAddTraits(.isHeader)
                    Text("Ask an AI for what you want. It can be a different one than last time. What it makes is a draft that only you see, and everyone keeps the version they have until you say it's ready.")
                        .modifier(Lead()).padding(.top, 10)
                    AIPicker(title: nil, app: app).padding(.top, 28)
                }
                .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 30)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .safeAreaInset(edge: .bottom) { WebsiteBar(page: page) }
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
        .modifier(OffersWebPage(url: page.url(session.serverURL)))
    }
}

// MARK: - Shared pieces

struct Heading: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(.hub(size: 27, weight: .heavy)).kerning(-0.8).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
    }
}

struct Lead: ViewModifier {
    func body(content: Content) -> some View {
        content.font(.hub(size: 17)).foregroundStyle(.secondary).lineSpacing(2).fixedSize(horizontal: false, vertical: true)
    }
}

/// A line you tap for more.
struct Fold<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content
    @State private var open = testArgument("LineformOpen") != nil
    init(_ title: String, @ViewBuilder content: () -> Content) { self.title = title; self.content = content() }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button { withAnimation(.easeOut(duration: 0.22)) { open.toggle() } } label: {
                HStack(spacing: 6) {
                    Text(title).font(.hub(size: 16, weight: .semibold))
                    GlyphView(name: "chevron-down", size: 16, color: .secondary).rotationEffect(.degrees(open ? 180 : 0))
                }
                .foregroundStyle(.secondary).frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(open ? "Open" : "Closed")
            if open { content }
        }
    }
}

/// A picture that ships in the hub, from the website's page.
func startPicture(_ name: String) -> UIImage? { UIImage(named: "start/\(name)", in: .main, with: nil) }

// MARK: - The starter and three apps made from it, standing on what Lineform does for them

private struct Stage: View {
    let onTry: () -> Void
    private let others = [("Freezer", "What's in it, and how old", "freezer"), ("Pedalboard", "Settings for every song", "pedalboard"), ("Window Seat", "Which side to sit on", "window-seat")]
    private let parts = [("Sign-in", "It knows who each person is"), ("Memory", "What people put in is saved"), ("Sharing", "People can use it together"), ("Phones", "It opens with a tap, no app store needed")]

    var body: some View {
        VStack(spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .bottom, spacing: 16) {
                    Button(action: onTry) {
                        figure("Your start", "It really runs", width: 214) {
                            Image(uiImage: startPicture("starter.png") ?? UIImage()).resizable().scaledToFill()
                        }
                        .overlay(alignment: .bottom) {
                            HStack(spacing: 8) { GlyphView(name: "play", size: 15, color: .white); Text("Try it") }
                                .font(.hub(size: 16, weight: .bold)).foregroundStyle(.white).padding(.horizontal, 18).frame(height: 44)
                                .background(Color(white: 0.09), in: RoundedRectangle(cornerRadius: 14, style: .continuous)).padding(.bottom, 18)
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Your start: a small app that keeps notes. Try it")
                    ForEach(others, id: \.0) { name, what, file in
                        figure(name, what, width: 172) {
                            if file == "freezer" { Clip(name: "start-freezer", poster: startPicture("freezer.jpg")) } else {
                                Image(uiImage: startPicture("\(file).jpg") ?? UIImage()).resizable().scaledToFill()
                            }
                        }
                        .accessibilityElement(children: .ignore).accessibilityLabel("\(name), an app made on \(Brand.name). \(what)")
                    }
                }
                .padding(.horizontal, 20)
            }
            VStack(alignment: .leading, spacing: 14) {
                Text("Already there, under every app").font(.hub(size: 20, weight: .bold)).kerning(-0.4).foregroundStyle(.white)
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 16, alignment: .topLeading), GridItem(.flexible(), alignment: .topLeading)], alignment: .leading, spacing: 14) {
                    ForEach(parts, id: \.0) { name, what in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(name).font(.hub(size: 16, weight: .bold)).foregroundStyle(.white)
                            Text(what).font(.hub(size: 15)).foregroundStyle(Color.onBase).fixedSize(horizontal: false, vertical: true)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            }
            .padding(.horizontal, 20).padding(.top, 20).padding(.bottom, 24)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background { Color.base }
        }
        .padding(.horizontal, -20) // edge to edge, out of the sheet's margins
    }

    private func figure<V: View>(_ name: String, _ what: String, width: CGFloat, @ViewBuilder screen: () -> V) -> some View {
        VStack(spacing: 11) {
            VStack(spacing: 1) {
                Text(name).font(.hub(size: 16, weight: .bold)).foregroundStyle(Color.primary)
                Text(what).font(.hub(size: 14)).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.85)
            }
            let shape = UnevenRoundedRectangle(topLeadingRadius: 30, topTrailingRadius: 30, style: .continuous)
            Color.white.frame(width: width - 12, height: 290)
                .overlay(alignment: .top) { screen() }
                .clipShape(UnevenRoundedRectangle(topLeadingRadius: 25, topTrailingRadius: 25, style: .continuous))
                .padding([.horizontal, .top], 6)
                .background(Color(white: 0.09), in: shape)
                .overlay(shape.strokeBorder(Color.white.opacity(0.16), lineWidth: 1))
        }
        .frame(width: width)
    }
}

/// A short recording that ships in the hub. No sound. Plays when it's on screen; with Reduce Motion it waits for a tap.
struct Clip: View {
    let name: String
    var poster: UIImage?
    var loops = false
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var player: AVPlayer?
    @State private var seen = false

    var body: some View {
        ZStack {
            if let poster { Image(uiImage: poster).resizable().scaledToFill() }
            if let player { PlayerLayer(player: player) }
        }
        .contentShape(Rectangle())
        .onTapGesture { play(again: true) }
        .onAppear {
            guard player == nil, let url = Bundle.main.url(forResource: name, withExtension: "mp4") else { return }
            let p = AVPlayer(url: url)
            p.isMuted = true
            p.allowsExternalPlayback = false
            p.preventsDisplaySleepDuringVideoPlayback = false
            p.actionAtItemEnd = .pause
            player = p
        }
        .onReceive(NotificationCenter.default.publisher(for: AVPlayerItem.didPlayToEndTimeNotification)) { note in
            if loops, let item = player?.currentItem, note.object as? AVPlayerItem === item { play(again: true) }
        }
        .onScreen { now in
            if !now { player?.pause() } else if !still, loops || !seen {
                seen = true
                Task { try? await Task.sleep(for: .milliseconds(loops ? 200 : 1200)); play(again: false) }
            }
        }
    }

    private func play(again: Bool) {
        guard let player else { return }
        if again { player.seek(to: .zero) }
        player.play()
    }
}

private struct PlayerLayer: UIViewRepresentable {
    let player: AVPlayer
    final class Box: UIView {
        override static var layerClass: AnyClass { AVPlayerLayer.self }
    }
    func makeUIView(context: Context) -> Box {
        let v = Box()
        v.isUserInteractionEnabled = false
        (v.layer as? AVPlayerLayer)?.player = player
        (v.layer as? AVPlayerLayer)?.videoGravity = .resizeAspectFill
        return v
    }
    func updateUIView(_ v: Box, context: Context) {}
}

extension View {
    /// Tells you when most of it comes onto the screen, and when it leaves.
    func onScreen(_ change: @escaping (Bool) -> Void) -> some View {
        background(GeometryReader { g in
            let f = g.frame(in: .global), s = UIScreen.main.bounds
            let on = f.midY > 40 && f.midY < s.height - 40 && f.midX > 0 && f.midX < s.width
            Color.clear.onChange(of: on, initial: true) { _, now in change(now) }
        })
    }
}

// MARK: - The same three steps, three times

private struct Way<More: View>: View {
    let title: String
    let about: String
    var ask: String?
    let who: [(you: Bool, by: String)]
    @ViewBuilder let more: More

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Divider()
            Text(title).font(.hub(size: 21, weight: .bold)).kerning(-0.4).padding(.top, 24).accessibilityAddTraits(.isHeader)
            Text(about).font(.hub(size: 16)).foregroundStyle(.secondary).lineSpacing(2).fixedSize(horizontal: false, vertical: true).padding(.top, 5)
            if let ask { Said(text: "“\(ask)”").padding(.top, 18) }
            Track(who: who).padding(.top, 22)
            more.padding(.top, 8)
        }
        .padding(.bottom, 22)
    }
}

/// The app's folder goes from the starter, through the three steps, and comes out as your app. Yours to do are orange.
private struct Track: View {
    let who: [(you: Bool, by: String)]
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var on = false
    @State private var began = Date.now
    private let steps = [("folder-down", "Get the app"), ("pencil", "Change it"), ("folder-up", "Send it back")]
    private static let phone: CGFloat = 50, dot: CGFloat = 46, tall: CGFloat = 86
    private static let length = 5.4

    /// Where the folder is at a moment: 0 is the first phone, 1 to 3 the steps, 4 the last phone.
    private static func place(_ t: Double) -> Double {
        let stops: [(Double, Double)] = [(0, 0), (0.3, 0), (0.9, 1), (1.5, 1), (2.1, 2), (2.9, 2), (3.5, 3), (4.1, 3), (4.7, 4)]
        guard let next = stops.firstIndex(where: { $0.0 > t }), next > 0 else { return t <= 0 ? 0 : 4 }
        let (a, b) = (stops[next - 1], stops[next])
        let x = (t - a.0) / (b.0 - a.0)
        return a.1 + (b.1 - a.1) * (x * x * (3 - 2 * x))
    }

    var body: some View {
        GeometryReader { g in
            let span = g.size.width - Self.phone
            let at = { (i: Double) in Self.phone / 2 + span * i / 4 }
            let middle = Self.tall / 2 - 6
            ZStack(alignment: .topLeading) {
                Rectangle().fill(Color.primary.opacity(0.14)).frame(width: span, height: 3).position(x: g.size.width / 2, y: middle)
                mini("starter.png").position(x: at(0), y: Self.tall / 2)
                ForEach(0..<3, id: \.self) { i in
                    dot(i).position(x: at(Double(i + 1)), y: middle)
                    VStack(spacing: 1) {
                        Text(steps[i].1).font(.hub(size: 13, weight: who[i].you ? .bold : .semibold)).kerning(-0.2)
                            .foregroundStyle(who[i].you ? Color.primary : .secondary)
                        Text(who[i].by).font(.hub(size: 13)).foregroundStyle(.secondary)
                    }
                    .lineLimit(1).fixedSize()
                    .position(x: at(Double(i + 1)), y: middle + Self.dot / 2 + 24)
                }
                TimelineView(.animation(minimumInterval: 1 / 60, paused: !on || still)) { now in
                    let t = still ? Self.length : min(Self.length, now.date.timeIntervalSince(began))
                    let p = Self.place(t)
                    ZStack(alignment: .topLeading) {
                        ZStack { mini("starter.png"); mini("freezer.jpg").opacity(min(1, max(0, (t - 4.6) / 0.35))) }.position(x: at(4), y: Self.tall / 2)
                        GlyphView(name: "folder", size: 17, color: Color.library)
                            .frame(width: 29, height: 29).background(Color.primary, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                            .opacity(t < 0.3 ? t / 0.3 : p > 3.6 ? max(0, (4 - p) / 0.4) : 1)
                            .position(x: at(p), y: middle)
                    }
                }
            }
        }
        .frame(height: 112)
        .contentShape(Rectangle())
        .onTapGesture { began = .now }
        .onScreen { now in if now { began = .now }; on = now }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(zip(steps, who).map { "\($0.1): \($1.by)" }.joined(separator: ". "))
    }

    private func dot(_ i: Int) -> some View {
        GlyphView(name: steps[i].0, size: 20, color: who[i].you ? .white : .secondary)
            .frame(width: Self.dot, height: Self.dot)
            .background(who[i].you ? Color.yours : Color.library, in: Circle())
            .overlay(Circle().strokeBorder(Color.primary.opacity(who[i].you ? 0 : 0.16), lineWidth: 2.5))
    }

    private func mini(_ file: String) -> some View {
        Color.white.frame(width: Self.phone, height: Self.tall)
            .overlay(alignment: .top) { Image(uiImage: startPicture(file) ?? UIImage()).resizable().scaledToFit() }
            .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).strokeBorder(Color(white: 0.11), lineWidth: 2.5))
            .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).strokeBorder(Color.white.opacity(0.2), lineWidth: 1))
    }
}

private struct Files: View {
    private let files = [
        ("src/App.tsx", "The screens. Start here."), ("src/index.css", "Colors and fonts"), ("src/data.ts", "What it saves, and how it gets it back"),
        ("src/card.tsx", "What it shows in your library"), ("lineform.json", "Its name, its icon, and who can see what"), ("server/index.ts", "Code that runs on our side, if it needs any"),
        ("AGENTS.md", "How it all works. Your AI reads this, and you can too."),
    ]
    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            ForEach(files, id: \.0) { name, what in
                VStack(alignment: .leading, spacing: 1) {
                    Text(name).font(.system(size: 14, weight: .medium, design: .monospaced))
                    Text(what).font(.hub(size: 15)).foregroundStyle(.secondary)
                }
                .accessibilityElement(children: .combine)
            }
            Text("It's React, TypeScript and Tailwind, and it can use npm packages. The folder has a tool that runs the app on your computer and uploads it.")
                .font(.hub(size: 15)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true).padding(.top, 6)
        }
    }
}

// MARK: - A real conversation, and what Lineform did at each point in it

/// Something the person said.
private struct Said: View {
    let text: String
    var mine = false
    var body: some View {
        Text(text).font(.hub(size: 16, weight: .semibold)).foregroundStyle(.white).fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 16).padding(.vertical, 11)
            .background(Color.yours, in: UnevenRoundedRectangle(topLeadingRadius: 18, bottomLeadingRadius: mine ? 18 : 5, bottomTrailingRadius: mine ? 5 : 18, topTrailingRadius: 18, style: .continuous))
    }
}

private struct Talk: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            said("Make me a Lineform app for a packing list. I can add things and check them off, and only I can see it.")
            does("Makes the app", "Gives Codex the starter app, and how everything in it works")
            codex("1 min 43 s", "Your Packing List app is drafted with private items, checkboxes, categories, and progress tracking. Open the link and keep it open so Lineform can build it.")
            does("Saves what Codex wrote", "As version 2, which only the person who asked can open")
            said("It's open. Did it build?")
            does("Builds it and looks for mistakes", "If there are any, it tells Codex what to fix")
            codex("4 s", "Yes! Version 2 built successfully. Your entries are private. The app is still a draft. Would you like me to make it live?")
            if let picture = startPicture("packing-list.jpg") {
                Image(uiImage: picture).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Color.primary.opacity(0.1)))
                    .padding(.bottom, 14).accessibilityLabel("The finished Packing List app")
            }
            does("Waits for a yes", "Then it's on their phone")
            VStack(alignment: .leading, spacing: 9) {
                Text("And it stays connected").font(.hub(size: 17, weight: .bold))
                Text("Any time later, you can ask:").font(.hub(size: 16)).foregroundStyle(.secondary)
                ForEach(["Has anyone hit an error?", "What have people asked me to change?", "Fix that, and make it live."], id: \.self) { Said(text: $0) }
            }
            .padding(.top, 14)
            Text("A real conversation, shortened, and the app that came out of it. Codex is the part of ChatGPT that makes things. Other AIs work much the same way.")
                .font(.hub(size: 14)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true).padding(.top, 18)
        }
    }

    private func said(_ text: String) -> some View {
        Said(text: text, mine: true).frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 40).padding(.bottom, 12)
            .accessibilityLabel("The person: \(text)")
    }

    private func codex(_ after: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text("Codex, after \(after)").font(.hub(size: 13)).foregroundStyle(.secondary)
            Text(text).font(.hub(size: 16)).lineSpacing(2).fixedSize(horizontal: false, vertical: true)
        }
        .padding(.trailing, 24).padding(.bottom, 14)
        .accessibilityElement(children: .combine)
    }

    private func does(_ what: String, _ detail: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            LogoMark(paint: .solid(.white), line: 28).frame(width: 24, height: 24).padding(.top, 1)
            VStack(alignment: .leading, spacing: 2) {
                Text(what).font(.hub(size: 16, weight: .bold)).foregroundStyle(.white)
                Text(detail).font(.hub(size: 15)).foregroundStyle(Color.onBase).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16).padding(.vertical, 13)
        .background(Color.base, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .padding(.bottom, 20)
        .accessibilityElement(children: .combine).accessibilityLabel("\(Brand.name) \(what). \(detail)")
    }
}

// MARK: - What people ask

private struct Questions: View {
    private let all: [(String, String)] = [
        ("Do I need a computer?", "It's the best way, because the AIs that make the best apps run on one. Claude chat can make a small app from this phone."),
        ("Do I need to know how to code?", "Not with an AI. It writes the code, and you say what's wrong with what you see. Being particular about what you want helps more than knowing how it's made."),
        ("What does it cost?", "\(Brand.name) is free. Some AIs cost money, and that goes to the company that makes them. If you stop paying, your app keeps running. You only need the AI to change it."),
        ("Who can see my app?", "Only you, until you make it live and invite someone. Inside it, each thing can be private to one person or shared, and the app's settings say which."),
        ("How do other people get it?", "You send them a link, from the app's settings here or on the website. They sign in, and it opens on a phone or a computer."),
        ("What if a change goes wrong?", "Every version is kept. A new one is a draft that only you see until you make it live, and you can always go back to an old one."),
        ("I already have a project", "Open the website on the computer it's on. There's a message there for the AI you use for code. It makes an app from your project in a new folder, and leaves the project as it is."),
        ("What is it not for?", "Public websites, shops, or apps that have to be in the App Store. It's for apps that you and people you know use."),
    ]
    @State private var open: String?

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(all.enumerated()), id: \.element.0) { i, qa in
                if i > 0 { Divider() }
                Button { withAnimation(.easeOut(duration: 0.22)) { open = open == qa.0 ? nil : qa.0 } } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(qa.0).font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.primary)
                            Spacer()
                            GlyphView(name: "plus", size: 18, color: .secondary).rotationEffect(.degrees(open == qa.0 ? 45 : 0))
                        }
                        if open == qa.0 {
                            Text(qa.1).font(.hub(size: 16)).foregroundStyle(.secondary).lineSpacing(2).multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .padding(.vertical, 15).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .hubCard()
    }
}
