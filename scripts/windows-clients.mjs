// End-to-end Windows desktop service check. The CLI processes, GUI markers,
// logs, account replies and ledger are all temporary. No external auth or network.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const mock = String.raw`package main

import (
 "bufio"
 "encoding/json"
 "fmt"
 "os"
 "strings"
 "path/filepath"
 "time"
)

func main() {
 args := os.Args[1:]
 if len(args) == 0 { os.Exit(2) }
 if os.Getenv("HOME")!=filepath.Join(os.Getenv("USERPROFILE"),"CLI home") { os.Exit(8) }
 if os.Getenv("ANTHROPIC_API_KEY")!="" || os.Getenv("OPENAI_API_KEY")!="" { os.Exit(9) }
 if strings.Contains(os.Args[0],"2.1.11") { os.Exit(10) }
 switch filepath.Base(os.Args[0]) {
 case "claude.exe":
  if os.Getenv("CLAUDE_CONFIG_DIR") != filepath.Join(os.Getenv("USERPROFILE"),"Claude custom") { os.Exit(3) }
  if args[0]=="--version" { fmt.Println("2.1.10 (Claude Code)"); return }
  if args[0]=="auth" && len(args)==3 && args[1]=="status" && args[2]=="--json" {
   fmt.Println("\ufeff\x1b[33mCLI notice\x1b[0m\r\n{\"loggedIn\":true,\"email\":\"private@example.test\",\"authMethod\":\"claude.ai\",\"subscriptionType\":\"pro\"}")
   return
  }
  if args[0]=="--safe-mode" && args[len(args)-1]=="/usage" {
   cwd,_ := os.Getwd()
   if filepath.Base(cwd)!="Quota" { os.Exit(11) }
   if _,err:=os.Stat(filepath.Join(os.Getenv("USERPROFILE"),"trust-prompt"));err==nil {
    fmt.Fprintln(os.Stderr,"Do you trust the files in this folder? private@example.test")
    os.Exit(1)
   }
   fmt.Fprintln(os.Stderr,"\x1b[32mCurrent session\x1b[0m\r\n  42% used\r\n  Resets", time.Now().UTC().Add(10*time.Hour).Format("Jan 2, 2006 at 3:04 PM (GMT+08:00)"))
   return
  }
 case "codex.exe":
  if args[0]=="--version" { fmt.Println("codex-cli 0.180.0"); return }
  if args[0]!="app-server" || os.Getenv("CODEX_HOME")=="" { os.Exit(3) }
  input := bufio.NewScanner(os.Stdin)
  output := json.NewEncoder(os.Stdout)
  ready := false
  for input.Scan() {
   var req struct { ID int; Method string }
   if json.Unmarshal(input.Bytes(), &req)!=nil { os.Exit(4) }
   switch req.Method {
   case "initialize":
    output.Encode(map[string]any{"id":req.ID, "result":map[string]any{}})
   case "initialized":
    ready = true
   case "account/rateLimits/read":
    if !ready { os.Exit(5) }
    window := map[string]any{"windowDurationMins":300,"usedPercent":27,"resetsAt":time.Now().Unix()+7200}
    bucket := map[string]any{"primary":window,"planType":"plus"}
    output.Encode(map[string]any{"id":req.ID,"result":map[string]any{"rateLimits":bucket}})
    return
   default:
    os.Exit(6)
   }
  }
 }
 os.Exit(7)
}
`

async function exercise(root) {
  const server = resolve(process.argv[2] || fileURLToPath(new URL('../dist/server.mjs', import.meta.url)))
  const local = join(root, 'AppData', 'Local')
  const env = {
    USERPROFILE: root,
    HOME: join(root, 'CLI home'),
    ANTHROPIC_API_KEY: 'mock-should-not-forward',
    OPENAI_API_KEY: 'mock-should-not-forward',
    PATH: root,
    APPDATA: join(root, 'AppData', 'Roaming'),
    LOCALAPPDATA: local,
    ProgramFiles: join(root, 'Programs'),
    TEMP: root,
    TMP: root,
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
    CODEX_HOME: join(root, 'Codex custom'),
    CLAUDE_CONFIG_DIR: join(root, 'Claude custom'),
    AIMETER_PARENT: String(process.pid),
    AIMETER_DESKTOP: '1',
    ARGUS_DESKTOP_PIPE: '1',
    ARGUS_OFFLINE_PRICES: '1', AI_METER_HOME: join(root, 'ledger'),
  }
  mkdirSync(env.HOME)
  // Fail closed if the host ignores the redirected home directory.
  assert.equal(
    execFileSync(process.execPath, ['-p', 'require("node:os").homedir()'], {
      cwd: root,
      env,
      encoding: 'utf8',
    }).trim(),
    root,
  )
  const helper = join(root, 'client.exe')
  writeFileSync(join(root, 'client.go'), mock)
  execFileSync('go', ['build', '-o', helper, 'client.go'], {
    cwd: root,
    env: { ...process.env, GOPROXY: 'off', GOWORK: 'off', GOTOOLCHAIN: 'local', CGO_ENABLED: '0' },
  })
  function write(path, data) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
  }
  const names = ['Codex', 'Claude']
  for (const name of names) write(join(local, 'Programs', name, name + '.exe'), 'not a CLI')
  const child = spawn(process.execPath, [server], { cwd: root, env, stdio: ['pipe', 'pipe', 'inherit'] })
  const closed = once(child, 'close')
  let stage = 'service startup'
  let timedOut = false
  let completed = false
  const timeout = setTimeout(() => {
    timedOut = true
    child.kill()
  }, 60000)
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  async function next() {
    const { value, done } = await lines.next()
    assert.ok(!done, `Desktop pipe ${timedOut ? 'timed out after 60s' : 'closed'} during ${stage}`)
    return value
  }
  const logins = []
  let id = 0
  async function request(op, payload = {}) {
    stage = `#${id + 1} ${op}${payload.provider ? ' ' + payload.provider : ''}`
    child.stdin.write(JSON.stringify({ id: ++id, op, payload }) + '\n')
    for (;;) {
      const line = await next()
      if (line.startsWith('login ')) logins.push(JSON.parse(line.slice(6)))
      if (!line.startsWith('{')) continue
      const reply = JSON.parse(line)
      assert.equal(reply.id, id)
      assert.equal(reply.error, undefined, op + ' failed: ' + reply.error)
      return reply.result
    }
  }
  try {
    while ((await next()) !== 'argus-ready') {}
    const tools = await request('windows-tools')
    for (const key of ['codex', 'claude']) assert.deepEqual(tools[key], { desktop: true, source: 'none' })
    const timestamp = new Date().toISOString()
    write(
      join(env.CODEX_HOME, 'sessions', 'rollout-a.jsonl'),
      JSON.stringify({
        timestamp,
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: { last_token_usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 } },
        },
      }) + '\r\n',
    )
    write(
      join(env.CLAUDE_CONFIG_DIR, 'projects', 'test', 'a.jsonl'),
      JSON.stringify({
        timestamp,
        type: 'assistant',
        requestId: 'request',
        message: { id: 'response', model: 'claude', usage: { input_tokens: 4, output_tokens: 6 } },
      }) + '\r\n',
    )
    for (const provider of ['codex', 'claude']) {
      await request('account-check', { provider })
      await request('windows-rescan', { provider })
    }
    const localState = await request('state')
    for (const provider of ['codex', 'claude']) {
      assert.equal(localState.accounts[provider].verified, false)
      assert.deepEqual(localState.accounts[provider].windows, [])
      assert.match(localState.accounts[provider].message, /官方命令行/)
    }
    assert.deepEqual(
      localState.events.map((row) => row.total).sort((a, b) => a - b),
      [7, 10],
    )
    for (const path of [
      join(local, 'OpenAI', 'Codex', 'bin', '0123abcde789', 'codex.exe'),
      join(
        local,
        'Claude-Data',
        'claude_pzs8sxrjxfjjc',
        'claude-code',
        '2.1.10',
        'ab12ef345678',
        'claude.exe',
      ),
    ]) {
      mkdirSync(dirname(path), { recursive: true })
      copyFileSync(helper, path)
    }
    const obsolete = join(
      local,
      'Claude-Data',
      'claude_pzs8sxrjxfjjc',
      'claude-code',
      '2.1.11',
      '111122223333',
      'claude.exe',
    )
    mkdirSync(dirname(obsolete), { recursive: true })
    copyFileSync(helper, obsolete)
    const bundled = await request('windows-tools')
    for (const provider of ['codex', 'claude']) {
      assert.deepEqual(bundled[provider], { desktop: true, source: 'bundled' })
      await request('windows-login', { provider })
      const login = logins.shift()
      assert.equal(login?.provider, provider)
      assert.deepEqual(login.args, [])
      assert.ok(login.file.startsWith(root))
      assert.ok(!login.file.includes('2.1.11'))
      await request('account-check', { provider, afterLogin: true })
      await request('windows-rescan', { provider })
    }
    const { accounts, events } = await request('state')
    for (const [provider, percent] of [
      ['codex', 27],
      ['claude', 42],
    ]) {
      assert.equal(accounts[provider]?.verified, true, accounts[provider]?.message)
      assert.equal(accounts[provider].windows[0].percent, percent)
      assert.ok(accounts[provider].windows[0].reset > Date.now())
    }
    assert.equal(events.length, 2)
    write(join(root, 'trust-prompt'), 'simulated')
    await request('account-check', { provider: 'claude' })
    const pending = await request('state')
    assert.equal(pending.claudeAuth?.state, 'signedIn')
    assert.equal(pending.accounts.claude.verified, false)
    assert.match(pending.accounts.claude.message, /确认用量查询目录/)
    assert.doesNotMatch(JSON.stringify(pending), /private@example|mock-should-not-forward/)
    completed = true
  } finally {
    clearTimeout(timeout)
    child.stdin.end()
    const force = setTimeout(() => child.kill(), 3000)
    const [code, signal] = await closed
    clearTimeout(force)
    const exit = `Desktop service after ${stage}: code=${code}, signal=${signal}`
    if (completed) assert.equal(code, 0, exit)
    else console.error(exit)
  }
  console.log(
    'Windows desktop IPC verified: no-CLI log discovery, bundled client discovery, quota windows and duplicate-free rescans',
  )
}
if (process.platform === 'win32') {
  const root = mkdtempSync(join(tmpdir(), 'Argus clients 测试 '))
  try {
    await exercise(root)
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
  }
} else console.log('Windows desktop IPC check skipped on ' + process.platform)
