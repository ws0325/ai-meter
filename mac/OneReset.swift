import AppKit
import SwiftUI

// Public notices are kept separate from account quota windows and token logs.
enum ResetProvider: String, CaseIterable, Identifiable {
  case codex, claude, gemini
  var id: String { rawValue }
  var title: String { rawValue.capitalized }
  var site: String {
    switch self {
    case .codex: return "codex-reset.com"
    case .claude: return "clauderesets.com"
    case .gemini: return "agyresets.com"
    }
  }
  var credit: String {
    switch self {
    case .codex: return "Data: codex-reset.com"
    case .claude: return "Claude Resets"
    case .gemini: return "AGY Resets"
    }
  }
  var accent: Color {
    switch self {
    case .codex: return .blue
    case .claude: return Color(red: 0.85, green: 0.37, blue: 0.22)
    case .gemini: return .indigo
    }
  }
  private func numeric(_ id: String) -> Bool {
    (1...20).contains(id.utf8.count) && id.first != "0" && id.utf8.allSatisfy { (48...57).contains($0) }
  }
  func validID(_ id: String) -> Bool {
    if self != .claude { return numeric(id) }
    return id.first != "-" && (1...128).contains(id.utf8.count) && id.utf8.allSatisfy {
      (48...57).contains($0) || (97...122).contains($0) || $0 == 45
    }
  }
  func original(_ post: ResetPost) -> URL? {
    guard validID(post.id) else { return nil }
    let authors: [String]
    switch self {
    case .codex: authors = ["thsottiaux"]
    case .gemini: authors = ["_mohansolo"]
    case .claude: authors = ["ClaudeDevs", "lydiahallie", "AnthropicAI", "claudeai", "bcherny"]
    }
    let number = String(post.url.split(separator: "/").last ?? "")
    guard numeric(number), self == .claude || number == post.id else { return nil }
    let valid = authors.contains { post.url == "https://x.com/" + $0 + "/status/" + number }
      || (self == .claude && post.url == "https://support.claude.com/en/articles/" + number)
    return valid ? URL(string: post.url) : nil
  }
}

struct ResetPost: Decodable {
  let id, url: String
  let announcedAt: Double?
  let announcedOn: String?
  let effectiveAt, expiresAt: Double?
  let confirmed: Bool
  let banked: Bool?
  var byTime: Bool?

  func expired(_ now: Date) -> Bool {
    guard let expiresAt else { return false }
    return expiresAt <= now.timeIntervalSince1970 * 1000
  }
  func status(_ now: Date) -> String {
    if banked == true {
      return tr("Claude 重置券") + " · " + (expired(now) ? tr("已过期") : tr("需手动使用"))
    }
    if expired(now) { return tr("已过期") }
    if byTime == true && (effectiveAt ?? 0) <= now.timeIntervalSince1970 * 1000 {
      return tr("重置尚未确认")
    }
    return confirmed ? tr("重置已公告") : tr("重置尚未确认")
  }

  // A date-only announcement belongs to its original calendar day, in every time zone.
  func announcement(zone: TimeZone, preferEffective: Bool = false) -> (day: String, time: String?) {
    let format = DateFormatter()
    format.locale = Locale(identifier: AppLanguage.language)
    format.calendar = Calendar(identifier: .gregorian)
    if let instant = preferEffective ? (effectiveAt ?? announcedAt) : announcedAt {
      let date = Date(timeIntervalSince1970: instant / 1000)
      format.timeZone = zone
      format.dateFormat = "HH:mm"
      let time = format.string(from: date)
      format.setLocalizedDateFormatFromTemplate("yMMMd")
      return (format.string(from: date), preferEffective && byTime == true ? tr("{0} 前", time) : time)
    }
    guard let announcedOn else { return (tr("尚未公布"), nil) }
    let raw = DateFormatter()
    raw.locale = Locale(identifier: "en_US_POSIX")
    raw.dateFormat = "yyyy-MM-dd"
    raw.timeZone = TimeZone(secondsFromGMT: 0)
    guard let day = raw.date(from: announcedOn), raw.string(from: day) == announcedOn else {
      return (tr("尚未公布"), nil)
    }
    format.timeZone = raw.timeZone
    format.setLocalizedDateFormatFromTemplate("yMMMd")
    return (format.string(from: day), nil)
  }
}

struct OneResetState: Decodable {
  struct Feed: Decodable {
    let enabled, unread, failed: Bool
    let checkedAt, nextCheckAt: Double?
    let latest: ResetPost?
    var previous: ResetPost?
    var next: ResetPost?

    // The latest post may be an offer or an unconfirmed comment. Never
    // infer a schedule from it, a personal quota or the service's next poll.
    func times(at now: Date) -> (previous: ResetPost?, next: ResetPost?) {
      guard enabled else { return (nil, nil) }
      let ms = now.timeIntervalSince1970 * 1000
      var last: ResetPost?
      if let previous, previous.confirmed, previous.banked != true, previous.byTime != true,
        (previous.effectiveAt ?? previous.announcedAt ?? 0) <= ms {
        last = previous
      }
      guard let next, next.confirmed, next.banked != true, let start = next.effectiveAt
      else { return (last, nil) }
      // The passing of a deadline does not confirm that a reset occurred.
      return (last, start > ms ? next : nil)
    }
    var hasUnread: Bool { enabled && unread && latest != nil }
  }
  let feeds: [String: Feed]
  subscript(_ provider: ResetProvider) -> Feed? { feeds[provider.rawValue] }
  var firstUnread: ResetProvider? {
    ResetProvider.allCases.first { self[$0]?.hasUnread == true }
  }
}

@MainActor final class OneResetPanel: NSWindow {
  private weak var owner: MeterBar?
  static func window(bar: MeterBar) -> OneResetPanel {
    let frame = NSRect(x: 0, y: 0, width: 752, height: 552)
    let panel = OneResetPanel(
      contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
      backing: .buffered, defer: false)
    panel.owner = bar
    panel.title = "One Reset"
    panel.isReleasedWhenClosed = false
    panel.titleVisibility = .hidden
    panel.titlebarAppearsTransparent = true
    panel.titlebarSeparatorStyle = .none
    let host = NSHostingController(rootView: OneResetView(bar: bar))
    host.sizingOptions = []
    panel.contentViewController = host
    panel.setFrame(frame, display: false)
    panel.minSize = NSSize(width: 516, height: 438)
    panel.center()
    return panel
  }
  override func close() {
    super.close()
    owner?.releaseOneReset(self)
  }
}

private typealias ResetSelection<Value> = SwiftUI.State<Value>
private struct OneResetView: View {
  @ObservedObject var bar: MeterBar
  @ResetSelection private var selected: ResetProvider
  @Environment(\.accessibilityReduceMotion) private var reduced
  @Namespace private var highlight

  init(bar: MeterBar) {
    self.bar = bar
    let state = bar.summary?.oneReset
    _selected = SwiftUI.State(initialValue: state?.firstUnread
      ?? ResetProvider.allCases.first { state?[$0]?.enabled == true } ?? .codex)
  }

  private var feed: OneResetState.Feed? { bar.summary?.oneReset?[selected] }
  private var zone: TimeZone {
    bar.summary.flatMap { TimeZone(identifier: $0.zone) } ?? .current
  }

  var body: some View {
    GeometryReader { geometry in
      let narrow = geometry.size.width < 618
      ScrollView {
        VStack(alignment: .leading, spacing: 18) {
          HStack {
            Text("One Reset").font(.system(size: 28, weight: .bold)).tracking(-0.7)
            if !narrow {
              Text(tr("公开重置公告")).font(.body.weight(.medium)).foregroundStyle(.secondary)
                .padding(.leading, 5)
            }
            Spacer()
            Button {
              bar.openWindow("accounts")
            } label: {
              HStack(spacing: 6) {
                Text(tr("账号与额度"))
                Image(systemName: "chevron.right").font(.caption)
              }
            }.buttonStyle(.borderless)
          }
          HStack(spacing: 8) {
            ForEach(ResetProvider.allCases) { provider in
              providerButton(provider)
            }
          }
          Group {
            if let feed, feed.enabled {
              notice(feed: feed, narrow: narrow)
            } else {
              empty(narrow: narrow)
            }
          }.id(selected).transition(.opacity)
          HStack {
            Text(selected.title + " · " + tr("第三方提醒")).font(.body.weight(.medium))
            Spacer()
            if bar.changingReset == selected { ProgressView().controlSize(.small) }
            Toggle(tr("第三方提醒"), isOn: Binding(
              get: { feed?.enabled == true },
              set: { bar.setResetFeed(selected, enabled: $0) }))
              .labelsHidden().toggleStyle(.switch)
              .disabled(!bar.resetAvailable || feed == nil || bar.changingReset != nil)
          }.padding(.horizontal, 4)
          if !bar.resetAvailable && bar.failed && feed?.latest != nil {
            Label(tr("Argus AI Usage · 同步异常"), systemImage: "exclamationmark.triangle")
          } else if bar.resetSaveFailed == selected {
            Label(tr("未能保存更改，请重试"), systemImage: "exclamationmark.triangle")
              .foregroundStyle(.orange)
          } else if feed?.enabled == true && feed?.failed == true && feed?.latest != nil {
            Label(tr("公告暂时不可用，将自动重试。"), systemImage: "exclamationmark.triangle")
              .foregroundStyle(.secondary)
          }
          VStack(alignment: .leading, spacing: 6) {
            Label(tr("公开公告不代表个人额度已重置。"), systemImage: "info.circle")
              .font(.body.weight(.medium))
            Text(tr("默认关闭。开启后会定期查询所选第三方网站，不发送账号或用量。"))
              .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
          }.padding(.horizontal, 4)
        }.padding(.horizontal, narrow ? 18 : 28).padding(.vertical, 16)
          .frame(maxWidth: 850).frame(maxWidth: .infinity)
      }
      .background {
        LinearGradient(colors: [selected.accent.opacity(0.105), .clear], startPoint: .topLeading, endPoint: .bottomTrailing)
          .background(.thinMaterial).ignoresSafeArea()
      }
    }
  }

  private func providerButton(_ provider: ResetProvider) -> some View {
    let unread = bar.summary?.oneReset?[provider]?.hasUnread == true
    let current = provider == selected
    return VStack(spacing: 8) {
      Button {
        withAnimation(reduced ? nil : .smooth(duration: 0.28)) { selected = provider }
      } label: {
        HStack(spacing: 8) {
          if let image = NSImage(named: provider.rawValue) {
            Image(nsImage: image).renderingMode(.original).resizable().scaledToFit()
              .frame(width: 22, height: 22).accessibilityHidden(true)
          }
          Text(provider.title).font(.system(size: 15, weight: current ? .semibold : .medium))
          Circle().fill(unread ? Color.blue : Color.clear).frame(width: 7, height: 7)
        }.frame(maxWidth: .infinity).frame(height: 44).contentShape(Rectangle())
          .background {
            if current {
              RoundedRectangle(cornerRadius: 13).fill(.regularMaterial)
                .overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(.primary.opacity(0.09)))
                .shadow(color: .black.opacity(0.075), radius: 4, y: 2)
                .matchedGeometryEffect(id: "selected", in: highlight)
            }
          }
      }.buttonStyle(.plain).accessibilityAddTraits(current ? .isSelected : [])
        .accessibilityValue(unread ? tr("未读") : "")
      if let url = URL(string: "https://" + provider.site + "/") {
        Link(destination: url) {
          HStack(spacing: 3) {
            Text(provider.credit).lineLimit(1).minimumScaleFactor(0.84)
            Image(systemName: "arrow.up.right").font(.system(size: 9))
          }.font(.callout).foregroundStyle(Color.primary.opacity(0.76))
        }
      }
    }.frame(maxWidth: .infinity)
  }

  private var emptyText: String {
    guard bar.resetAvailable, let feed else { return bar.failed ? tr("Argus AI Usage · 同步异常") : tr("待同步") }
    if !feed.enabled { return tr("开启提醒后查看最新公告") }
    if feed.failed { return tr("公告暂时不可用，将自动重试。") }
    if feed.checkedAt != nil { return tr("暂无重置消息") }
    return (feed.nextCheckAt ?? 0) > Date().timeIntervalSince1970 * 1000 ? tr("等待首次检查") : tr("正在检查公告…")
  }

  private var terminal: Bool { selected == .codex }
  private var ink: Color {
    terminal ? Color(red: 0.88, green: 0.95, blue: 0.90) : Color(red: 0.16, green: 0.13, blue: 0.11)
  }
  private var green: Color { Color(red: 0.26, green: 1, blue: 0.58) }
  private var yellow: Color { Color(red: 1, green: 0.85, blue: 0.29) }
  private var sky: Color { Color(red: 0.65, green: 0.86, blue: 1) }
  private var script: Font.Design { terminal ? .monospaced : .rounded }

  @ViewBuilder private func sheet<Content: View>(@ViewBuilder content: () -> Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: terminal ? 16 : 19, style: .continuous)
    content()
      .foregroundStyle(ink)
      .padding(.horizontal, 21).padding(.vertical, 17)
      .frame(maxWidth: .infinity, minHeight: 209)
      .background {
        shape.fill(terminal ? Color(red: 0.042, green: 0.072, blue: 0.059)
          : Color(red: 1, green: 0.974, blue: selected == .gemini ? 0.94 : 0.90))
        if terminal || selected == .gemini {
          ResetPattern(terminal: terminal).clipShape(shape)
        }
        shape.strokeBorder(terminal ? green.opacity(0.20) : ink, lineWidth: terminal ? 1 : 1.6)
      }
      .background {
        if !terminal { shape.fill(ink).offset(x: 3, y: 4) }
      }
  }

  private func empty(narrow: Bool) -> some View {
    sheet {
      VStack(spacing: 12) {
        Image(systemName: "arrow.counterclockwise")
          .font(.system(size: 23, weight: .semibold)).frame(width: 49, height: 49)
          .foregroundStyle(terminal ? green : ink)
          .background(terminal ? green.opacity(0.08) : (selected == .claude ? yellow : sky), in: Circle())
          .overlay(Circle().stroke(terminal ? green.opacity(0.4) : ink, lineWidth: 1.4))
          .accessibilityHidden(true)
        if feed?.enabled == false {
          Text(tr("提醒已关闭")).font(.system(size: 13, weight: .medium, design: script))
            .foregroundStyle(ink.opacity(0.74))
        }
        Text(emptyText).font(.system(size: narrow ? 18 : 23, weight: .bold, design: script))
          .foregroundStyle(terminal ? green : ink)
          .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
      }
    }
  }

  private func notice(feed: OneResetState.Feed, narrow: Bool) -> some View {
    let now = Date()
    let changes = [feed.latest?.expiresAt, feed.next?.effectiveAt].compactMap { $0 }
      .map { Date(timeIntervalSince1970: $0 / 1000) }.filter { $0 > now }
    return TimelineView(.explicit([now] + changes.sorted())) { tick in
      let pair = feed.times(at: tick.date)
      VStack(alignment: .leading, spacing: 13) {
        sheet {
          VStack(spacing: 12) {
            HStack(spacing: narrow ? 12 : 22) {
              timeBlock(pair.previous, previous: true, narrow: narrow)
              Rectangle().fill(terminal ? green.opacity(0.19) : ink.opacity(0.21))
                .frame(width: 1, height: 112)
              timeBlock(pair.next, previous: false, narrow: narrow)
            }
            Rectangle().fill(terminal ? green.opacity(0.15) : ink.opacity(0.15)).frame(height: 1)
            HStack(spacing: 6) {
              Image(systemName: "globe")
              Text(zone.identifier).lineLimit(1).minimumScaleFactor(0.8)
              Spacer()
              if let post = feed.latest {
                let extra = post.id != pair.previous?.id && post.id != pair.next?.id
                if extra {
                  Text(post.status(tick.date))
                    .help(post.banked == true && !post.expired(tick.date) ? tr("在 Claude 的用量设置中查看资格并使用。") : "")
                  if let link = selected.original(post) {
                    Link(destination: link) {
                      Image(systemName: "arrow.up.right.square").foregroundStyle(ink)
                        .frame(width: 22, height: 22)
                    }.accessibilityLabel(tr("查看原帖")).help(tr("查看原帖"))
                  }
                }
                if feed.hasUnread {
                  Button { bar.markResetRead(selected, id: post.id) } label: {
                    Label(tr("标为已读"), systemImage: "checkmark")
                      .foregroundStyle(terminal ? green : ink)
                  }.buttonStyle(.plain).padding(.leading, 6)
                    .disabled(!bar.resetAvailable || bar.changingReset != nil)
                } else {
                  Label(tr("已读"), systemImage: "checkmark")
                }
              } else {
                Text(emptyText)
              }
            }.font(.system(size: 12, weight: .medium, design: script))
              .foregroundStyle(ink.opacity(0.8)).frame(minHeight: 22)
          }
        }
      }
    }
  }

  private func timeBlock(_ event: ResetPost?, previous: Bool, narrow: Bool) -> some View {
    let title = previous ? tr("上一次") : tr("下一次")
    let stamp = event?.announcement(zone: zone, preferEffective: true)
    let missing = previous ? tr("暂无记录") : tr("尚未公布")
    let time = stamp?.time
    let value = time ?? stamp?.day ?? missing
    let luminous = previous ? green : Color(red: 1, green: 0.73, blue: 0.29)
    return VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 6) {
        if terminal {
          Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold))
            .foregroundStyle(luminous).accessibilityHidden(true)
        }
        Text(title).font(.system(size: 15, weight: .bold, design: script))
        if let event, event.effectiveAt == nil {
          Text(tr("公告时间")).font(.system(size: 12, design: script))
            .foregroundStyle(ink.opacity(0.74))
        }
        Spacer(minLength: 0)
        if let event, let url = selected.original(event) {
          Link(destination: url) {
            Image(systemName: "arrow.up.right").font(.system(size: 14, weight: .medium))
              .foregroundStyle(ink).frame(width: 22, height: 22)
          }.accessibilityLabel(title + " · " + tr("查看原帖")).help(tr("查看原帖"))
        }
      }.frame(minHeight: 22)
      let size: CGFloat = time != nil ? (narrow ? 34 : 43) : (narrow ? 22 : 28)
      Text(value)
        .font(.system(size: size, weight: terminal ? .bold : .heavy, design: script))
        .monospacedDigit().lineLimit(1).minimumScaleFactor(0.58)
        .foregroundStyle(terminal ? (event == nil ? ink.opacity(0.66) : luminous) : ink)
        .shadow(color: terminal && event != nil ? luminous.opacity(0.26) : .clear, radius: 9)
        .padding(.horizontal, terminal ? 0 : 9).padding(.vertical, 2)
        .background {
          if !terminal {
            RoundedRectangle(cornerRadius: selected == .gemini ? 6 : 11)
              .fill(selected == .claude ? yellow.opacity(event == nil ? 0.4 : 1) : (previous ? yellow : sky))
              .rotationEffect(.degrees(selected == .gemini ? (previous ? -1.5 : 1.1) : 0))
          }
        }
        .frame(height: 57, alignment: .leading)
      if let stamp, stamp.time != nil {
        Text(stamp.day).font(.system(size: 15, weight: .medium, design: script))
          .monospacedDigit().lineLimit(1).minimumScaleFactor(0.78)
          .foregroundStyle(ink.opacity(0.83))
      }
    }.frame(maxWidth: .infinity, minHeight: 116, alignment: .topLeading)
  }
}

// Static texture only. The panel has no timer other than exact changes to published deadlines.
private struct ResetPattern: View {
  let terminal: Bool
  var body: some View {
    Canvas { context, size in
      var pattern = Path()
      if terminal {
        for y in stride(from: 0.0, to: size.height, by: 4) {
          pattern.move(to: CGPoint(x: 0, y: y))
          pattern.addLine(to: CGPoint(x: size.width, y: y))
        }
        context.stroke(pattern, with: .color(.green.opacity(0.055)), lineWidth: 0.5)
      } else {
        for x in stride(from: 6.0, to: size.width, by: 14) {
          for y in stride(from: 6.0, to: size.height, by: 14) {
            pattern.addEllipse(in: CGRect(x: x, y: y, width: 1.5, height: 1.5))
          }
        }
        context.fill(pattern, with: .color(.black.opacity(0.11)))
      }
    }.accessibilityHidden(true)
  }
}
