import Foundation

// The native surfaces and the dashboard share a single translation catalog.
// Only read it on first use, and never persist an inferred system language.
enum AppLanguage {
  static var language = resolve(savedChoice)
  private static var savedChoice: String {
    #if ISLAND_TESTS
      return ProcessInfo.processInfo.environment["ARGUS_TEST_LANG"] ?? "zh-Hans"
    #else
      if CommandLine.arguments.contains("--smoke-test") { return "auto" }
      return UserDefaults.standard.string(forKey: "displayLanguage") ?? "auto"
    #endif
  }
  private static func resolve(_ choice: String) -> String {
    let preferred = choice == "auto" ? Locale.preferredLanguages.first ?? "en" : choice
    switch preferred.prefix(2).lowercased() {
    case "zh": return "zh-Hans"
    case "ja": return "ja"
    case "ko": return "ko"
    default: return "en"
    }
  }
  static func select(_ choice: String?) -> Bool {
    guard let choice, ["auto", "zh-Hans", "en", "ja", "ko"].contains(choice) else { return false }
    #if !ISLAND_TESTS
      if !CommandLine.arguments.contains("--smoke-test"), choice != savedChoice {
        UserDefaults.standard.set(choice, forKey: "displayLanguage")
      }
    #endif
    let next = resolve(choice)
    guard next != language else { return false }
    language = next
    return true
  }
  static let catalog: [String: [String]] = {
    #if ISLAND_TESTS
      let path: URL? = URL(fileURLWithPath: "i18n/catalog.json")
    #else
      let path = Bundle.main.url(forResource: "catalog", withExtension: "json")
    #endif
    guard let path, let data = try? Data(contentsOf: path),
      let labels = try? JSONDecoder().decode([String: [String]].self, from: data)
    else { return [:] }
    return labels
  }()
  static var tokenUnits: [String] {
    switch language {
    case "en": return ["", "K", "M", "B", "T"]
    case "ja": return ["", "万", "億", "兆"]
    case "ko": return ["", "만", "억", "조"]
    default: return ["", "万", "亿", "万亿"]
    }
  }
}

// Arguments are filled after translation, which allows locale-specific word order.
func tr(_ original: String, _ values: Any...) -> String {
  var output = original
  if AppLanguage.language != "zh-Hans" {
    let key = original.trimmingCharacters(in: .whitespaces)
    if let strings = AppLanguage.catalog[key], strings.count == 3, !key.isEmpty {
      let index = AppLanguage.language == "ja" ? 1 : AppLanguage.language == "ko" ? 2 : 0
      output = original.replacingOccurrences(of: key, with: strings[index])
    }
  }
  for (i, value) in values.enumerated() {
    output = output.replacingOccurrences(of: "{\(i)}", with: String(describing: value))
  }
  return output
}
