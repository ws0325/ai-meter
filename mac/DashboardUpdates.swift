import AppKit
import Sparkle

/// Sparkle owns verification, progress, relaunch and its fallback schedule.
/// Finish a scheduled session immediately so a hidden dashboard can't block
/// tomorrow's check. A click rechecks the signed release before downloading.
@MainActor final class DashboardUpdates: SPUStandardUserDriver, SPUUpdaterDelegate {
  typealias Offer = DashboardModel.UpdateOffer
  private weak var model: DashboardModel?
  private weak var updater: SPUUpdater?
  private var requested: Offer?
  private var dismissedDuringCheck: Offer?
  private static let cacheKey = "dashboardUpdateOffer"
  private struct Reminder: Codable {
    let offer: Offer
    let installedBuild: String
    let date: Date
  }

  func start(for model: DashboardModel) throws -> SPUUpdater {
    let engine = SPUUpdater(
      hostBundle: .main, applicationBundle: .main, userDriver: self, delegate: self)
    self.model = model
    updater = engine
    try engine.start()
    checkInBackground()
    if engine.automaticallyChecksForUpdates,
      let data = UserDefaults.standard.data(forKey: Self.cacheKey),
      let saved = try? JSONDecoder().decode(Reminder.self, from: data),
      saved.installedBuild == installedBuild,
      (0..<engine.updateCheckInterval).contains(-saved.date.timeIntervalSinceNow)
    {
      model.updateOffer = saved.offer
    } else {
      clearNotice()
    }
    model.updateChoice = { [weak self] offer, install in
      guard let self else { return }
      if !install {
        if updater?.sessionInProgress == true { dismissedDuringCheck = offer }
        clearNotice()
        return
      }
      guard let updater, updater.canCheckForUpdates, !updater.sessionInProgress else {
        self.model?.say(tr("暂时无法检查更新"))
        return
      }
      requested = offer
      clearNotice()
      updater.checkForUpdates()
    }
    return engine
  }

  // A manual check may show Sparkle's progress window. Automatic checks
  // must remain quiet until a new signed release is actually available.
  func checkInBackground() {
    guard let updater, updater.automaticallyChecksForUpdates,
      !updater.sessionInProgress, requested == nil else { return }
    dismissedDuringCheck = nil
    updater.checkForUpdatesInBackground()
  }

  private var installedBuild: String {
    Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""
  }
  func clearNotice() {
    UserDefaults.standard.removeObject(forKey: Self.cacheKey)
    model?.updateOffer = nil
  }

  override func showUpdateFound(
    with item: SUAppcastItem, state: SPUUserUpdateState,
    reply: @escaping (SPUUserUpdateChoice) -> Void
  ) {
    let offer = Offer(version: item.displayVersionString, build: item.versionString)
    let standard = item.isInformationOnlyUpdate || item.isMajorUpgrade || item.isCriticalUpdate
      || state.stage != .notDownloaded || item.signingValidationStatus != .succeeded
    if !state.userInitiated && !standard {
      if updater?.automaticallyChecksForUpdates == true, dismissedDuringCheck != offer {
        let reminder = Reminder(offer: offer, installedBuild: installedBuild, date: Date())
        UserDefaults.standard.set(try? JSONEncoder().encode(reminder), forKey: Self.cacheKey)
        model?.updateOffer = offer
      }
      dismissedDuringCheck = nil
      reply(.dismiss)
      return
    }

    let accepted = state.userInitiated && !standard && requested == offer
    requested = nil
    clearNotice()
    if accepted {
      // Close Sparkle's transient "Checking…" window. Its own download,
      // signature validation and Install & Relaunch UI take over from here.
      super.dismissUpdateInstallation()
      reply(.install)
    } else {
      // Manual checks, changed offers and special releases require their own consent.
      super.showUpdateFound(with: item, state: state, reply: reply)
    }
  }

  override func dismissUpdateInstallation() {
    requested = nil
    super.dismissUpdateInstallation()
  }

  func updaterDidNotFindUpdate(_ updater: SPUUpdater, error: Error) {
    clearNotice()
  }
}
