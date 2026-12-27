import SwiftUI

private typealias WelcomeState<Value> = SwiftUI.State<Value>

struct DashboardWelcome: View {
  let language: String
  let busy: Bool
  let message: String
  let changeLanguage: (String) -> Void
  let finish: (String) -> Void

  @WelcomeState private var page = 0
  @AccessibilityFocusState private var readingTitle: Bool

  private var title: String {
    switch page {
    case 0: return tr("欢迎使用 Argus AI Usage")
    case 1: return tr("把用量放在刘海两边")
    default: return tr("让多台电脑共用一本账")
    }
  }

  private var introduction: String {
    switch page {
    case 0:
      return tr("首次打开会只读扫描本机支持的用量日志。历史记录保存在本机，可随时在「数据来源」调整。")
    case 1:
      return tr("活跃工具最多显示两个，按今天累计 Token 排序。悬停预览，点按展开。空闲时自动隐藏，所有 Mac 都能从菜单栏打开。")
    default:
      return tr("在每台设备上选同一个私人网盘文件夹，或使用共同授权的 GitHub 私人仓库。相同的请求只统计一次。")
    }
  }

  var body: some View {
    VStack(spacing: 0) {
      header
      ScrollView {
        VStack(alignment: .leading, spacing: 17) {
          VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.dashboardKPI).accessibilityAddTraits(.isHeader)
              .accessibilityFocused($readingTitle)
            paragraph(introduction)
          }
          switch page {
          case 0: firstSteps
          case 1:
            WelcomeNotch()
            destination(
              tr("连接官方账号后显示已核实的额度和重置时间。只查看本机 Token 无需登录。"),
              title: tr("查看账号连接"), target: "accounts")
          default:
            devices
            destination(
              tr("同步默认关闭。开启前可查看交换的字段，账号凭证和对话会留在本机。"),
              title: tr("查看设备同步"), target: "sync")
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 28).padding(.vertical, 16)
        .onAppear { readingTitle = true }
      }
      .id(page)
      .scrollBounceBehavior(.basedOnSize)
      if !message.isEmpty {
        ScrollView {
          Label(message, systemImage: "exclamationmark.triangle")
            .foregroundStyle(.red).textSelection(.enabled)
            .frame(maxWidth: .infinity, alignment: .leading)
        }.frame(maxHeight: 46).padding(.horizontal, 28).padding(.bottom, 8)
      }
      DashboardDivider()
      footer
    }
    .frame(width: 612, height: 462)
    .dashboardCanvas()
    .disabled(busy)
    // Close and Escape must both persist the user's tour choice before dismissal.
    .interactiveDismissDisabled()
  }

  private var header: some View {
    HStack(spacing: 10) {
      Image(nsImage: NSApplication.shared.applicationIconImage)
        .resizable().interpolation(.high).frame(width: 30, height: 30).accessibilityHidden(true)
      Text("Argus AI Usage").font(.dashboardTitle)
      Spacer()
      if busy { ProgressView().controlSize(.small) }
      HStack(spacing: 4) {
        ForEach(0..<3, id: \.self) { index in
          Capsule().fill(index <= page ? Color.accentColor : Color.secondary.opacity(0.25))
            .frame(width: 15, height: 4)
        }
      }.accessibilityHidden(true)
      Text("\(page + 1) / 3").monospacedDigit().foregroundStyle(.secondary)
      Button {
        finish("overview")
      } label: {
        Image(systemName: "xmark.circle.fill")
          .font(.system(size: 18)).foregroundStyle(.secondary)
          .frame(width: 26, height: 26).contentShape(Rectangle())
      }.buttonStyle(.plain).keyboardShortcut(.cancelAction)
        .accessibilityLabel(tr("关闭")).help(tr("关闭"))
    }.padding(.horizontal, 24).padding(.top, 16)
  }

  private func paragraph(_ text: String) -> some View {
    Text(text).font(.system(size: 14)).foregroundStyle(.secondary)
      .lineSpacing(3).fixedSize(horizontal: false, vertical: true)
  }

  private var firstSteps: some View {
    VStack(alignment: .leading, spacing: 15) {
      HStack {
        Label(tr("界面语言"), systemImage: "globe").font(.dashboardTitle)
        Spacer()
        Picker(
          tr("界面语言"),
          selection: Binding(
            get: { language },
            set: { if !busy && $0 != language { changeLanguage($0) } }
          )
        ) {
          Text(tr("跟随系统")).tag("auto")
          Text(verbatim: "简体中文").tag("zh-Hans")
          Text(verbatim: "English").tag("en")
          Text(verbatim: "日本語").tag("ja")
          Text(verbatim: "한국어").tag("ko")
        }.labelsHidden().pickerStyle(.menu).frame(width: 166)
      }
      DashboardDivider()
      VStack(alignment: .leading, spacing: 7) {
        Label(tr("API 等效费用"), systemImage: "function").font(.dashboardTitle)
        paragraph(tr("用实际 Token 乘以 API 单价。订阅费和实际支出单独记录。"))
      }
      DashboardDivider()
      VStack(alignment: .leading, spacing: 7) {
        Label("One Reset", systemImage: "calendar.badge.clock").font(.dashboardTitle)
        paragraph(tr("点右上角的 One Reset 查看临时重置公告。账号的常规重置时间在「账号与额度」里。"))
      }
    }.dashboardCard()
  }

  private var devices: some View {
    HStack(spacing: 16) {
      Image(systemName: "laptopcomputer")
      connector
      Image(systemName: "icloud").font(.system(size: 30, weight: .medium))
        .foregroundStyle(Color.accentColor).frame(width: 64, height: 64)
        .background(Color.accentColor.opacity(0.10), in: Circle())
      connector
      Image(systemName: "desktopcomputer")
    }
    .font(.system(size: 28, weight: .regular))
    .frame(maxWidth: .infinity).dashboardCard().accessibilityHidden(true)
  }

  private var connector: some View {
    HStack(spacing: 6) {
      ForEach(0..<7, id: \.self) { _ in Circle().frame(width: 3, height: 3) }
    }.foregroundStyle(Color.accentColor.opacity(0.55))
  }

  private func destination(_ text: String, title: String, target: String) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      paragraph(text)
      Button {
        finish(target)
      } label: {
        HStack(spacing: 6) {
          Text(title)
          Image(systemName: "arrow.right").font(.callout.weight(.medium))
        }.font(.dashboardTitle)
      }.buttonStyle(.link)
    }
  }

  private var footer: some View {
    HStack(spacing: 10) {
      Button(tr("跳过引导")) { finish("overview") }.buttonStyle(.link)
      Spacer()
      if page > 0 {
        Button {
          page -= 1
        } label: {
          Label(tr("上一步"), systemImage: "chevron.left")
        }
      }
      Button {
        if page == 2 { finish("overview") } else { page += 1 }
      } label: {
        HStack(spacing: 6) {
          Text(page == 2 ? tr("打开总览") : tr("下一步"))
          Image(systemName: page == 2 ? "checkmark" : "arrow.right")
        }
      }.buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
    }
    .controlSize(.large)
    .padding(.horizontal, 26).padding(.vertical, 14)
  }
}

// Keep the physical cutout centered. With one active tool only the left wing grows.
private struct WelcomeNotch: View {
  @WelcomeState private var tools = 2
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    VStack(spacing: 10) {
      ZStack(alignment: .top) {
        LinearGradient(
          colors: [
            Color(red: 0.16, green: 0.26, blue: 0.52),
            Color(red: 0.30, green: 0.54, blue: 0.84),
            Color(red: 0.78, green: 0.75, blue: 0.91),
          ], startPoint: .topLeading, endPoint: .bottomTrailing
        )
        .brightness(scheme == .dark ? -0.14 : 0)
        HStack {
          Text("Argus AI Usage")
          Spacer()
          Text(tr("示例"))
        }
        .font(.system(size: 12, weight: .semibold)).foregroundStyle(.white)
        .padding(.horizontal, 14).frame(height: 34)
        .background(Color.black.opacity(0.25))
        HStack(spacing: 0) {
          if tools > 0 { brand("Codex") }
          Color.clear.frame(width: 100)
          if tools > 1 { brand("Claude") }
        }
        .padding(.horizontal, 14).frame(height: 34)
        .background(.black, in: IslandSurface(attached: true, expanded: false))
        .offset(x: tools == 1 ? -16 : 0)
        .animation(reduceMotion ? nil : .smooth(duration: 0.36), value: tools)
      }
      .frame(height: 75)
      .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
      .accessibilityHidden(true)
      Picker(tr("示例"), selection: $tools) {
        Text(tr("空闲")).tag(0)
        Text(tr("一个工具")).tag(1)
        Text(tr("两个工具")).tag(2)
      }.pickerStyle(.segmented).labelsHidden().frame(maxWidth: 350)
    }
  }

  private func brand(_ name: String) -> some View {
    DashboardBrand(name: name, size: 21).frame(width: 32)
      .transition(.scale(scale: 0.8).combined(with: .opacity))
  }
}
