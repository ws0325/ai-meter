import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, realpathSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

// Fake executables only. The scripts must fail closed before looking up any real client.
test(
  'the terminal routes isolated sign-ins without changing the system client',
  { skip: process.platform !== 'darwin' },
  (t) => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), "test 'profile ")))
    t.after(() => rmSync(home, { recursive: true, force: true }))
    const bin = join(home, '.local/bin')
    mkdirSync(bin, { recursive: true })
    for (const [provider, cmd, variable, verb] of [
      ['Codex', 'codex', 'CODEX_HOME', 'login'],
      ['Claude', 'claude', 'CLAUDE_CONFIG_DIR', 'auth login --claudeai'],
      ['Gemini', 'agy', 'HOME', '--no-server login'],
    ]) {
      const dir = join(
        home,
        'Library/Application Support/Argus AI Usage/profiles',
        provider.toLowerCase(),
        '1234abcd5678',
      )
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(join(bin, cmd), '#!/bin/sh\nprintf "%s|%s\\n" "$' + variable + '" "$*"\n', {
        mode: 0o700,
      })
      const run = (profile?: string) =>
        spawnSync('/bin/zsh', ['-f', resolve('mac/' + provider + 'Login.command')], {
          cwd: home,
          encoding: 'utf8',
          env: { HOME: home, PATH: '/bin:/usr/bin', ...(profile && { ARGUS_PROFILE_DIR: profile }) },
        })
      const child = run(dir)
      assert.equal(child.status, 0)
      const isolated = cmd === 'codex' ? '-c cli_auth_credentials_store="file" login' : verb
      assert.equal(child.stdout.trim().split('\n').at(-1), dir + '|' + isolated)
      assert.equal(
        run().stdout.trim().split('\n').at(-1),
        (cmd === 'agy' ? home : '') + '|' + verb.replace('--no-server ', ''),
      )
      symlinkSync(dir, dir + 'a')
      assert.notEqual(run(dir + 'a').status, 0)
      assert.notEqual(run(home).status, 0)
      rmSync(dir, { recursive: true })
      symlinkSync(bin, dir)
      assert.notEqual(run(dir).status, 0)
    }
  },
)
