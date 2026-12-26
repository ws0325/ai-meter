import Foundation

// Inspect only the current installation's usage shards. File Provider can
// successfully create local files while reporting a failed iCloud upload.
struct DriveStatus: Sendable {
  var total = 0
  var uploaded = 0
  var pending = 0
  var issue = ""
  var code = 0

  var result: [String: Any] {
    ["total": total, "uploaded": uploaded, "pending": pending, "issue": issue, "code": code]
  }

  mutating func add(uploaded: Bool?, error: NSError?, conflict: Bool) {
    total += 1
    if let error {
      if issue.isEmpty || issue == "error" {
        code = error.code
        issue = "error"
        if error.domain == NSCocoaErrorDomain {
          switch error.code {
          case NSUbiquitousFileNotUploadedDueToQuotaError: issue = "quota"
          case NSUbiquitousFileUbiquityServerNotAvailable: issue = "offline"
          default: break
          }
        }
      }
    } else if conflict {
      if issue.isEmpty { issue = "conflict" }
    } else if uploaded == true {
      self.uploaded += 1
    } else if uploaded == false {
      pending += 1
    }
  }

  static func read(home: URL, name: String, device: String) -> DriveStatus {
    guard ["Argus AI Usage Sync", "AI Meter Sync"].contains(name),
      device.range(of: #"^[a-f0-9]{8}-[a-f0-9]{3}$"#, options: .regularExpression) != nil
    else { return DriveStatus(issue: "unknown") }
    let folder = home.appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs")
      .appendingPathComponent(name, isDirectory: true)
    guard (try? folder.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) == false,
      let urls = try? FileManager.default.contentsOfDirectory(at: folder,
        includingPropertiesForKeys: nil, options: .skipsHiddenFiles)
    else { return DriveStatus(issue: "unknown") }
    var status = DriveStatus()
    // Request iCloud membership as well: Foundation otherwise sometimes omits
    // the provider's upload error even when the file is known to be pending.
    let keys: Set<URLResourceKey> = [.isUbiquitousItemKey, .ubiquitousItemIsUploadedKey, .ubiquitousItemUploadingErrorKey,
      .ubiquitousItemHasUnresolvedConflictsKey, .isSymbolicLinkKey]
    for url in urls {
      let parts = url.lastPathComponent.split(separator: ".", omittingEmptySubsequences: false)
      guard parts.count == 4, parts[0] == device, UInt32(parts[1]) != nil,
        parts[2] == "aim", parts[3] == "gz" else { continue }
      guard let v = try? url.resourceValues(forKeys: keys), v.isSymbolicLink == false else {
        status.total += 1
        continue
      }
      status.add(uploaded: v.isUbiquitousItem == true ? v.ubiquitousItemIsUploaded : nil, error: v.ubiquitousItemUploadingError as NSError?,
        conflict: v.ubiquitousItemHasUnresolvedConflicts == true)
    }
    return status
  }
}
