import Foundation

/// Opening the dashboard and the 09:00 tick are independent. A wake or a
/// clock change only catches up when a previously armed deadline has passed.
struct DashboardSchedule {
  private(set) var next: Date?

  mutating func advance(
    at now: Date, opening: Bool, calendar: Calendar = .current
  ) -> Bool {
    let due = next.map { $0 <= now } ?? false
    next = calendar.nextDate(
      after: now, matching: DateComponents(hour: 9, minute: 0, second: 0),
      matchingPolicy: .nextTime, repeatedTimePolicy: .first)
    return opening || due
  }
}
