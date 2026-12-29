import Foundation

/// The web view sends only an opaque ID. Reconstruct the service location,
/// including the original application support folder for older installations.
struct DashboardAccountLogin {
  let provider: String
  let id: String
  let resource: String
  let directory: URL?

  init?(_ body: Any, home: URL = FileManager.default.homeDirectoryForCurrentUser) {
    guard let fields = body as? [String: String], Set(fields.keys).isSubset(of: ["provider", "slotId"]),
      let provider = fields["provider"],
      let resource = ["claude": "ClaudeLogin", "codex": "CodexLogin", "gemini": "GeminiLogin"][provider]
    else { return nil }
    self.provider = provider
    self.resource = resource
    id = fields["slotId"] ?? "default"
    if id == "default" {
      directory = nil
      return
    }
    guard id.utf8.count == 12, id.allSatisfy({ "0123456789abcdef".contains($0) }) else { return nil }
    let support = home.resolvingSymlinksInPath().appendingPathComponent("Library/Application Support")
    let current = support.appendingPathComponent("Argus AI Usage")
    let legacy = support.appendingPathComponent("AI Meter")
    func installed(_ url: URL) -> Bool {
      FileManager.default.fileExists(atPath: url.appendingPathComponent("usage.sqlite").path)
    }
    var url = !installed(current) && installed(legacy) ? legacy : current
    for part in ["profiles", provider, id] {
      url.appendPathComponent(part)
      var info = stat()
      guard lstat(url.path, &info) == 0, info.st_mode & S_IFMT == S_IFDIR,
        info.st_uid == getuid(), info.st_mode & 0o777 == 0o700,
        url.resolvingSymlinksInPath().path == url.path else { return nil }
    }
    directory = url
  }

  // Terminal can already be running. An NSWorkspace environment applies only
  // to a new process, so use a self-removing launcher for isolated logins.
  func launcher(for command: URL) throws -> URL {
    guard let directory else { return command }
    func quote(_ value: String) -> String {
      "'" + value.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }
    let file = FileManager.default
    let folder = file.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try file.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
    let url = folder.appendingPathComponent("QuotaWink.command")
    let script = """
      #!/bin/zsh -f
      /bin/rm -f -- "$0"
      /bin/rmdir -- \(quote(folder.path))
      export ARGUS_PROFILE_DIR=\(quote(directory.path))
      exec \(quote(command.path))

      """
    guard file.createFile(atPath: url.path, contents: Data(script.utf8), attributes: [.posixPermissions: 0o700]) else {
      try? file.removeItem(at: folder)
      throw CocoaError(.fileWriteUnknown)
    }
    return url
  }
}
