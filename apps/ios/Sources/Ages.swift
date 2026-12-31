import SwiftUI

// Age ratings, and asking how old someone is (ADR-052). The server decides who can open what; this asks and shows.

/// Asked once, of everyone. It doesn't say which ages matter, so there's no hint about what to answer.
struct YourAgeView: View {
    @EnvironmentObject private var session: Session
    @State private var month: Int?
    @State private var year: Int?
    @State private var checking = false
    @State private var busy = false
    @State private var closed = false
    @State private var error: String?

    /// A calendar made by its identifier has no language, and calls January "M01".
    private static let months: [String] = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = .current
        return calendar.standaloneMonthSymbols
    }()
    private var thisYear: Int { Calendar(identifier: .gregorian).component(.year, from: Date()) }
    private var answer: String? { month.flatMap { m in year.map { "\(Self.months[m - 1]) \(String($0))" } } }

    var body: some View {
        VStack(spacing: 20) {
            Spacer()
            LogoDrawing().frame(width: 72, height: 72)
            if closed { tooYoung } else { question }
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red).multilineTextAlignment(.center) }
            Spacer()
        }
        .padding(28)
        .frame(maxWidth: .infinity)
        .background(Color.library.ignoresSafeArea())
        .alert("Born in \(answer ?? "")?", isPresented: $checking) {
            Button("Yes, that's right", action: save)
            Button("Change it", role: .cancel) {}
        } message: { Text("You can't change this yourself later.") }
    }

    @ViewBuilder private var question: some View {
        title("When were you born?")
        HStack(spacing: 0) {
            Picker("Month", selection: $month) {
                Text("Month").tag(Int?.none)
                ForEach(1...12, id: \.self) { Text(Self.months[$0 - 1]).tag(Int?.some($0)) }
            }
            Picker("Year", selection: $year) {
                Text("Year").tag(Int?.none)
                ForEach((1900...thisYear).reversed(), id: \.self) { Text(String($0)).tag(Int?.some($0)) }
            }
        }
        .pickerStyle(.wheel)
        .frame(height: 180)
        Button { checking = true } label: { Text("Continue") }
            .buttonStyle(BrandButton())
            .disabled(busy || answer == nil)
            .opacity(answer == nil ? 0.4 : 1)
        Text("Some apps aren't for all ages. Apps and other people never see this.")
            .font(.hub(.footnote)).foregroundStyle(.secondary).multilineTextAlignment(.center)
    }

    @ViewBuilder private var tooYoung: some View {
        title("You can't use \(Brand.name) yet")
        Text("You need to be 13 or older. We've closed this account and will delete it in 14 days. If you picked the wrong date, write to us at the address on our Terms page before then.")
            .font(.hub(size: 16)).foregroundStyle(.secondary).multilineTextAlignment(.center)
        if let terms = URL(string: "\(session.serverURL)/terms") { Link("Terms", destination: terms).font(.hub(size: 16, weight: .semibold)) }
        Button { session.forget() } label: { Text("OK") }.buttonStyle(BrandButton())
    }

    private func title(_ text: String) -> some View {
        Text(text).font(.hub(size: 24, weight: .heavy)).kerning(-0.5).multilineTextAlignment(.center)
    }

    private func save() {
        guard !busy, let month, let year else { return }
        busy = true
        error = nil
        Task {
            do {
                if try await session.api.sayAge(born: String(format: "%04d-%02d", year, month)) { session.set(try await session.api.me()) } else { closed = true }
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

extension AppSummary {
    var closedForAge: String { ageRating.map { "\(name) is for people \($0) and over" } ?? "\(name) isn't open to people under 18, because its maker hasn't said what's in it yet" }
}

/// Who an app is for, on its About page and in its settings.
struct AgeSection: View {
    let app: AppSummary
    var body: some View {
        SettingsGroup("Ages") {
            HStack(alignment: .top, spacing: 12) {
                if let age = app.ageRating { Text("\(age)+").font(.hub(size: 16, weight: .bold)) }
                Text(why).font(.hub(size: 15)).foregroundStyle(.secondary)
                Spacer(minLength: 0)
            }
            .padding(.vertical, 14)
            .accessibilityElement(children: .combine)
        }
    }
    private var why: String {
        guard app.ageRating != nil else { return "No age rating. Its maker hasn't said what's in it, so people under 18 can't open it." }
        let contains = app.contains ?? []
        if app.raised == true { return "\(Brand.name) raised it after a report" }
        return contains.isEmpty ? "Nothing that needs an older age" : "Has \(contains.formatted(.list(type: .and)))"
    }
}
