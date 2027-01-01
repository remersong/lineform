import SwiftUI

// How to make an app, for someone who has only seen the ones on their phone. Apps are made on the website, with an AI, and this page explains
// that and gets you there. It never makes or shows one here: the hub is a host for mini apps, not an app builder (docs/app-store.md).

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

struct MakeAppView: View {
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    private var start: URL? { URL(string: session.serverURL + "/start") }

    private let steps: [(String, String)] = [
        ("Say what you want", "In your own words, like “a list of chores that shows whose turn it is.”"),
        ("An AI writes it", "Use one you may already have, like ChatGPT or Claude. You don't write any code."),
        ("It shows up here", "\(Brand.name) keeps the app running and saves what's in it. Then you can share it with the people you pick."),
    ]
    private let questions: [(String, String)] = [
        ("Do I need a computer?", "It's the best way, because the AIs that make the best apps run on one. You can make a small app in your phone's browser."),
        ("What does it cost?", "\(Brand.name) is free, and you can start with a free AI. Paid ones make better apps with less work, and you only need them while you're making or changing something."),
        ("Can I change it later?", "Yes. Ask the AI for a change and try it as a draft. Everyone keeps the version they have until you say it's ready."),
        ("What can I make?", "Small apps for people who know each other: lists, logs, schedules, scores. It isn't for public websites, or apps that take payments."),
    ]

    var body: some View {
        VStack(spacing: 0) {
            PageBar { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text("Make your own app").font(.hub(size: 30, weight: .heavy)).kerning(-0.6).accessibilityAddTraits(.isHeader)
                    VStack(alignment: .leading, spacing: 20) {
                        ForEach(Array(steps.enumerated()), id: \.offset) { i, step in
                            HStack(alignment: .firstTextBaseline, spacing: 14) {
                                Text("\(i + 1)").font(.hub(size: 20, weight: .heavy)).foregroundStyle(Color.brandText).frame(width: 16, alignment: .leading)
                                words(step)
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                    .padding(.top, 22)

                    if let start {
                        VStack(spacing: 10) {
                            ShareLink(item: start) { Text("Send the link to my computer") }.buttonStyle(BrandButton())
                            Button { openURL(start) } label: {
                                Text("Open it on this phone").font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.brandText)
                                    .frame(maxWidth: .infinity).frame(height: 46).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.top, 28)
                        Text("Or type \(start.host() ?? "")/start on your computer.")
                            .font(.hub(size: 14)).foregroundStyle(.secondary).multilineTextAlignment(.center)
                            .frame(maxWidth: .infinity).padding(.top, 2)
                    }

                    VStack(alignment: .leading, spacing: 20) {
                        ForEach(questions, id: \.0) { words($0).accessibilityElement(children: .combine) }
                    }
                    .padding(.top, 34)
                }
                .padding(.horizontal, 24).padding(.top, 6).padding(.bottom, 40)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
    }

    private func words(_ pair: (String, String)) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(pair.0).font(.hub(size: 17, weight: .bold))
            Text(pair.1).font(.hub(size: 16)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }
}
