import XCTest
/// Runs a list of steps from /tmp-like file given in STEPS: "tap Label", "hold x y dx dy", "wait 1.2", "swipe up", "tree name", "shot name", "type text", "at x y".
final class Taps: XCTestCase {
    func testSteps() throws {
        continueAfterFailure = true
        let env = ProcessInfo.processInfo.environment, dir = env["OUT"]!
        let app = XCUIApplication(bundleIdentifier: "dev.lineform.hub")
        app.launchArguments = (env["ARGS"] ?? "").split(separator: "|").map(String.init)
        app.launch()
        func point(_ x: Double, _ y: Double) -> XCUICoordinate { app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)) }
        for line in try String(contentsOfFile: env["STEPS"]!, encoding: .utf8).split(separator: "\n") {
            let w = line.split(separator: " ", maxSplits: 1).map(String.init), rest = w.count > 1 ? w[1] : "", n = rest.split(separator: " ").compactMap { Double($0) }
            switch w[0] {
            case "tap":
                let e = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", rest)).firstMatch
                if e.waitForExistence(timeout: 6) { e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() } else { print("STEP MISSING \(rest)") }
            case "at": point(n[0], n[1]).tap()
            case "hold": point(n[0], n[1]).press(forDuration: 0.6, thenDragTo: point(n[2], n[3]), withVelocity: XCUIGestureVelocity(n.count > 4 ? n[4] : 160), thenHoldForDuration: 0.7)
            case "drag": point(n[0], n[1]).press(forDuration: 0.05, thenDragTo: point(n[2], n[3]), withVelocity: XCUIGestureVelocity(n.count > 4 ? n[4] : 400), thenHoldForDuration: 0.1)
            case "wait": Thread.sleep(forTimeInterval: n[0])
            case "until": let end = Date().addingTimeInterval(40); while !FileManager.default.fileExists(atPath: rest), Date() < end { Thread.sleep(forTimeInterval: 0.05) }
            case "touch": FileManager.default.createFile(atPath: rest, contents: nil)
            case "type": app.typeText(rest)
            case "tree": try? app.debugDescription.write(toFile: "\(dir)/\(rest).txt", atomically: true, encoding: .utf8)
            case "shot": try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(rest).png"))
            case "mark": try? "\(Date().timeIntervalSince1970)".write(toFile: "\(dir)/\(rest).mark", atomically: true, encoding: .utf8)
            default: print("STEP UNKNOWN \(line)")
            }
        }
    }
}
