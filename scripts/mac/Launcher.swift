import AppKit
import SwiftUI

@MainActor
final class LocalServer: ObservableObject {
    static let shared = LocalServer()
    @Published private(set) var address: URL?
    @Published private(set) var failed = false
    private var child: Process?

    func start() async {
        guard child == nil else { return }
        guard let resources = Bundle.main.resourceURL else {
            failed = true
            return
        }
        failed = false
        let server = Process()
        child = server
        let output = Pipe()
        server.executableURL = resources.deletingLastPathComponent().appendingPathComponent("Helpers/node")
        server.currentDirectoryURL = resources
        server.arguments = ["mac-server.mjs"]
        // Do not inherit NODE_OPTIONS, shell settings or credentials from the user.
        server.environment = ["PATH": "/usr/bin:/bin"]
        server.standardInput = Pipe()
        server.standardOutput = output
        server.standardError = FileHandle.nullDevice
        server.terminationHandler = { process in
            Task { @MainActor in self.fail(process) }
        }
        let timeout = Task {
            try? await Task.sleep(for: .seconds(40))
            if !Task.isCancelled && address == nil { fail(server) }
        }
        defer { timeout.cancel() }
        do {
            try server.run()
            // The server emits its URL only after binding its own socket. Never
            // open a hard-coded address or a URL provided by a separate process.
            for try await line in output.fileHandleForReading.bytes.lines {
                guard let match = line.firstMatch(of: #/^Open http://127\.0\.0\.1:([0-9]{1,5})/agc/ /#),
                      let port = UInt16(match.1), port != 0, child === server, server.isRunning else { break }
                address = URL(string: "http://127.0.0.1:\(port)/agc/")
                return
            }
        } catch {}
        fail(server)
    }

    private func fail(_ server: Process) {
        // A previous launch can finish after a retry has already begun.
        guard child === server else { return }
        failed = true
        stop()
    }

    func stop() {
        let server = child
        child = nil
        address = nil
        if let server, server.isRunning {
            server.terminate()
            DispatchQueue.global().asyncAfter(deadline: .now() + 2) {
                if server.isRunning { kill(server.processIdentifier, SIGKILL) }
            }
            server.waitUntilExit()
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) { LocalServer.shared.stop() }
}

struct AGCLocal: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) var delegate
    @StateObject private var server = LocalServer.shared

    var body: some Scene {
        Window("AGC Local", id: "local") {
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 12) {
                    Image(nsImage: NSApplication.shared.applicationIconImage)
                        .resizable().frame(width: 54, height: 54)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(server.failed ? "AGC Local stopped" :
                            server.address == nil ? "Starting AGC Local…" : "AGC Local is ready")
                            .font(.title2.bold())
                        if let url = server.address {
                            Text(url.absoluteString).font(.system(.body, design: .monospaced))
                                .textSelection(.enabled).foregroundStyle(.secondary)
                        }
                    }
                }
                if let url = server.address {
                    if url.port == 41683 {
                        Text("Already editing on the website?").font(.headline)
                        Text("Return to your browser and choose **AI setup → Use AGC Local for this tab**. Your current scene stays there.")
                        Divider()
                        Text("For a separate scene, open the local editor. Choose **AI setup** there to use your own OpenAI key.")
                    } else {
                        Text("The usual address is busy. This session uses a separate local editor and its own drafts. Save your existing project and keep the original GLB before switching.")
                    }
                    Text("Keep this window open while editing. Save your work before quitting.")
                        .foregroundStyle(.secondary)
                    HStack {
                        Button("Quit AGC Local") { NSApp.terminate(nil) }
                        Spacer()
                        Button("Open local editor") { NSWorkspace.shared.open(url) }
                            .keyboardShortcut(.defaultAction)
                    }
                } else if server.failed {
                    Text("Save any work in your browser. Try starting the server again. If this keeps happening, download a fresh copy of the app.")
                    HStack {
                        Button("Quit AGC Local") { NSApp.terminate(nil) }
                        Spacer()
                        Button("Try again") { Task { await server.start() } }
                            .keyboardShortcut(.defaultAction)
                    }
                } else {
                    ProgressView().controlSize(.small)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(width: 400, alignment: .leading).padding(24)
            .task { await server.start() }
        }
        .windowResizability(.contentSize)
    }
}

@main
struct Launcher {
    @MainActor static func main() async {
        // Exercise the packaged launcher and its shutdown path without opening
        // a window or a browser. The test closes its input to request a quit.
        if CommandLine.arguments.dropFirst().elementsEqual(["--verify"]) {
            let server = LocalServer.shared
            await server.start()
            guard let address = server.address else { exit(1) }
            FileHandle.standardOutput.write(Data("\(address)\n".utf8))
            _ = FileHandle.standardInput.readDataToEndOfFile()
            server.stop()
        } else {
            AGCLocal.main()
        }
    }
}
