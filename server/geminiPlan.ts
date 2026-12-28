import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'

// macOS script(1) needs a terminal on stdin or injects EOF into the PTY.
// System Expect instead creates an independent process group with a real PTY.
// The parent's pipe below is only an exit signal. Never forward input, approve
// workspace trust, or copy terminal output. Keep reading until agy shuts down.
const terminal = `
log_user 0
set stty_init "rows 40 columns 120"
set pid [spawn -noecho {*}$argv]
# Expect's whole-second timeout can expire almost a second early.
# Node closes the control pipe at the deadline or on cancellation.
set timeout -1
expect {
  -i $user_spawn_id eof {}
  -i $spawn_id eof {}
}
if {![catch {exec /bin/kill -TERM -$pid}]} {
  set deadline [after 2000 {set finished 1}]
  catch {
    expect_background -i $spawn_id -re {.+} {} eof {set finished 1}
    if {![info exists finished]} {vwait finished}
  }
  after cancel $deadline
  catch {exec /bin/kill -KILL -$pid}
}
catch {close}
catch {wait}
# wait reaps the CLI, not its helper processes. Allow the kernel to
# finish tearing down this PTY's process group before reporting completion.
for {set i 0} {$i < 50} {incr i} {
  if {[catch {exec /bin/kill -0 -$pid}]} break
  after 10
}
`

// The CLI invokes this in a separate process with JSON on stdin. The JSON
// can contain account identifiers. Only the optional tier goes over the
// private Unix socket; neither the terminal nor a file receives that JSON.
const extract = `
try {
  const tier = JSON.parse(require('node:fs').readFileSync(0, 'utf8')).plan_tier
  if (typeof tier === 'string' && tier.trim() && tier.length <= 100) {
    const socket = require('node:net').connect(process.argv[2])
    socket.on('error', () => {})
    socket.end(tier)
  }
} catch {}
`

const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"

export async function probeGeminiPlan(
  tool: { file: string; args?: string[] },
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
) {
  if (process.platform !== 'darwin' || signal.aborted) return
  // A short, private path keeps the socket below Darwin's 104-byte limit.
  const root = await mkdtemp('/private/tmp/argus-plan-')
  const cwd = join(root, 'empty')
  const socketPath = join(root, 'tier')
  const script = join(root, 'pty.exp')
  const callback = join(root, 'tier.cjs')
  let plan: string | undefined
  const server = createServer()
  try {
    await mkdir(cwd, { mode: 0o700 })
    await writeFile(script, terminal, { mode: 0o600 })
    await writeFile(callback, extract, { mode: 0o600 })
    server.listen(socketPath)
    await once(server, 'listening')
    if (signal.aborted) return
    const command = [process.execPath, callback, socketPath].map(quote).join(' ')
    const settings = JSON.stringify({ statusLine: { type: 'command', command } })
    const child = spawn(
      '/usr/bin/expect',
      ['-N', '-n', '-f', script, tool.file, ...(tool.args ?? []), '--no-server', '--settings', settings],
      {
        cwd,
        env: { ...env, TERM: 'xterm-256color' },
        stdio: ['pipe', 'ignore', 'ignore'],
      },
    )
    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      child.stdin.end()
    }
    child.stdin.on('error', () => {})
    server.on('connection', (socket) => {
      let value = ''
      socket.setTimeout(500, () => socket.destroy())
      socket.on('error', () => {})
      socket.setEncoding('utf8')
      socket.on('data', (chunk) => {
        value += chunk
        if (value.length > 100) socket.destroy()
      })
      socket.on('end', () => {
        if (stopped || !value.trim() || value.length > 100 || /[\p{C}@]/u.test(value)) return
        plan = value.trim().replace(/^Google\s+/, '')
        stop()
      })
    })
    signal.addEventListener('abort', stop, { once: true })
    const deadline = setTimeout(stop, 8000)
    try {
      await once(child, 'close')
      return plan
    } finally {
      clearTimeout(deadline)
      signal.removeEventListener('abort', stop)
    }
  } finally {
    server.close()
    await rm(root, { recursive: true, force: true })
  }
}
