import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

const mac = new URL('../mac/', import.meta.url)

test('QuotaWink leaves keyboard shortcuts to the foreground app', () => {
  for (const file of readdirSync(mac, { recursive: true, encoding: 'utf8' }).filter((name) =>
    name.endsWith('.swift'),
  )) {
    const source = readFileSync(new URL(file, mac), 'utf8')
    // The island listens for outside mouse clicks to dismiss the panel.
    // Only exempt that listener while its entire mask contains mouse buttons.
    const withoutClicks = source.replace(
      /let (\w+): NSEvent\.EventTypeMask = \[(?:\s*\.(?:left|right|other)MouseDown,?)+\s*\]\s+\w+ = NSEvent\.addGlobalMonitorForEvents\(matching: \1\)/g,
      '',
    )
    const forbidden = withoutClicks.match(
      /\b(?:RegisterEventHotKey|UnregisterEventHotKey|EventHotKeyRef|kEventHotKeyPressed|addGlobalMonitorForEvents|CGEventTapCreate\w*|CGEvent\.tapCreate\w*)\b/g,
    )
    assert.deepEqual(forbidden ?? [], [], file)
  }
})

test('the Mac View menu keeps Option-Command-I for the island', () => {
  const app = readFileSync(new URL('App.swift', mac), 'utf8')
  const menuItem = app.match(
    /let (\w+) = view\.addItem\(\s*withTitle: tr\("切换灵动岛"\), action: #selector\(toggleIsland\), keyEquivalent: "i"\)/,
  )
  assert.ok(menuItem)
  assert.ok(app.includes(`${menuItem[1]}.keyEquivalentModifierMask = [.option, .command]`))
  assert.ok(app.includes(`${menuItem[1]}.target = self`))
})
