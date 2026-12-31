import { unsafeAccountLabel, type Data } from '../shared/types'
import { hash } from './parse'

// Portable identifiers must be stable across backup/restore, later corrections
// and payments. Preserve public aliases and already-anonymized identifiers.
export function portableAccount(value: string): string
export function portableAccount(value?: string): string | undefined
export function portableAccount(value?: string) {
  return value && unsafeAccountLabel(value) ? 'account-' + hash('account', value) : value
}

// Both the dashboard and the status accumulator can see older local records
// alongside restored identifiers. Compare them in the same namespace.
export function withPortableAccount<T extends { account?: string }>(row: T): T {
  const account = portableAccount(row.account)
  return account === row.account ? row : { ...row, account }
}

// Permit provider/model and model:tag, but not arbitrary path segments, file
// URLs, credentials, email addresses or local paths following a prefix.
function portableLabel(value?: string) {
  if (!value || /[\\@\p{Cc}]|(?:^|[ :/])(?:sk-|api[_-]?key|bearer |file:)/iu.test(value)) return
  if (
    value.includes('/') &&
    !/^[\p{L}\p{N}_][\p{L}\p{N}_.+-]*\/[\p{L}\p{N}_][\p{L}\p{N}_.+:() -]*$/u.test(value)
  )
    return
  return value
}

export function publicLabel(value?: string) {
  return value && value.length <= 128 && /^[\p{L}\p{N}_.+\- /:()·]+$/u.test(value)
    ? portableLabel(value)
    : undefined
}

// Work on a detached snapshot only. A backup must preserve the association
// between a bill and its usage even when the identifier is an email address.
export function portableLedger(data: Data) {
  data.windows = data.windows.filter((w) => w.origin !== '账号')
  for (const row of data.events) {
    row.platform = portableLabel(row.platform) ?? '其他'
    row.client = portableLabel(row.client) ?? row.platform
    row.provider = portableLabel(row.provider)
    row.vendor = portableLabel(row.vendor)
    row.model = portableLabel(row.model)
    if (row.currency == null && row.actual == null) row.estimate = undefined
  }
  for (const bill of data.expenses) {
    bill.platform = portableLabel(bill.platform) ?? '其他'
    bill.client = portableLabel(bill.client)
    bill.plan = portableLabel(bill.plan)
  }
  for (const w of data.windows) {
    w.account = portableAccount(w.account)
    w.platform = portableLabel(w.platform) ?? '其他'
    w.name = portableLabel(w.name) ?? w.platform
    w.plan = portableLabel(w.plan)
  }
  for (const snapshot of data.cloud) {
    snapshot.account = portableAccount(snapshot.account)
    for (const row of snapshot.usage) row.model = portableLabel(row.model)
  }
  return data
}
