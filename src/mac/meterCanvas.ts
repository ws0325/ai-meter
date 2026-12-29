import { HEIGHT, PITCH, ROWS } from '../macUsageChart'

type RGB = number[]
type Column = {
  heights: number[]
  velocity: number[]
  goal: number[]
  start: number
  focus: number
  flash?: { at: number; from: number; to: number }
}
type Plot = {
  period: string
  mode: string
  filter: object
  colors: string[]
  stacks: number[][]
  live: number
}
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const same = <T>(a: T[], b: T[]) => a.length === b.length && a.every((x, i) => x === b[i])
const rgb = ([r, g, b]: RGB) => 'rgb(' + r + ',' + g + ',' + b + ')'

// React owns the readouts. Only this painter advances animation time. No
// per-cell nodes, layout reads in the frame loop or idle refresh timer.
export function meterCanvas(canvas: HTMLCanvasElement, glow: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d'),
    bloom = glow.getContext('2d')
  if (!ctx || !bloom) return
  const g = ctx,
    b = bloom
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  let columns: Column[] = [],
    colors: RGB[] = [],
    model: Plot | undefined
  let width = 0,
    ratio = 0,
    selected = -1,
    pointer: number | undefined
  let raf = 0,
    timer = 0,
    previous = 0,
    climb = -1,
    rest = 0
  const foreground = () =>
    !document.hidden &&
    (document.documentElement.dataset.windowKey == null
      ? document.hasFocus()
      : document.documentElement.dataset.windowKey === 'true')
  const moving = () => !calm.matches && !document.hidden

  function paint(t: number) {
    const dt = Math.min(0.034, Math.max(0.001, (t - previous) / 1000))
    previous = t
    const animate = moving()
    const live = animate && foreground() ? (model?.live ?? -1) : -1
    const sw = width / columns.length,
      bw = Math.round(Math.min(22, sw * 0.66) * 2) / 2
    let busy = false,
      breathing = false
    if (climb >= 0 && (t - climb > 520 || !animate)) climb = -1
    g.clearRect(0, 0, width, HEIGHT)
    b.clearRect(-40, -40, width + 80, HEIGHT + 80)
    const ease = animate ? 1 - Math.pow(0.8, dt * 60) : 1
    for (let k = 0; k < columns.length; k++) {
      const col = columns[k],
        { heights: h, velocity, goal } = col
      const mid = (k + 0.5) * sw,
        x = Math.round((mid - bw / 2) * 2) / 2,
        me = k === selected
      const at = pointer ?? (selected + 0.5) * sw
      const d = Math.max(0, Math.abs(at - mid) - sw / 2) / Math.max(sw, 34)
      const focus = selected < 0 || me ? 1 : 0.38 + 0.42 * Math.exp(-1.6 * d * d)
      col.focus += (focus - col.focus) * ease
      if (Math.abs(focus - col.focus) > 0.004) busy = true
      else col.focus = focus
      let top = 0
      for (let j = 0; j < goal.length; j++) {
        const delta = goal[j] - h[j]
        if (!animate || (Math.abs(delta) < 0.02 && Math.abs(velocity[j]) < 0.2)) {
          h[j] = goal[j]
          velocity[j] = 0
        } else {
          busy = true
          if (t >= col.start) {
            velocity[j] += (delta * 260 - velocity[j] * 32.2) * dt
            const move = velocity[j] * dt
            // Changing the target mid-transition must never overshoot it.
            if (Math.abs(move) >= Math.abs(delta)) {
              h[j] = goal[j]
              velocity[j] = 0
            } else h[j] += move
          }
        }
        top += Math.max(0, h[j])
      }
      top = Math.min(ROWS, top)
      const cap = Math.ceil(top - 0.01) - 1,
        head = goal.findLastIndex((n) => n > 0)
      if (col.flash && (t - col.flash.at > 900 || !animate)) col.flash = undefined
      if (col.flash) busy = true
      const climbing = me && climb >= 0 && top > 0
      if (climbing) busy = true
      g.globalAlpha = me ? 0.1 : 0.05 * (0.5 + 0.5 * col.focus)
      g.fillStyle = '#fff'
      for (let r = Math.floor(top); r < ROWS; r++) g.fillRect(x, HEIGHT - (r + 1) * PITCH + 2, bw, 4)
      let tool = 0,
        end = h[0]
      for (let r = 0; r <= cap; r++) {
        const y = HEIGHT - (r + 1) * PITCH + 2
        while (tool < h.length - 1 && r + 0.5 > end) end += h[++tool]
        const c = colors[r === cap && head >= 0 ? head : tool]
        let mix = r === cap ? 0.4 : 0
        if (climbing) {
          const f = ((t - climb) / 440) * (top + 8)
          mix += 0.3 * Math.exp(-(((r - f) / (r < f ? 4 : 2)) ** 2))
        }
        if (col.flash && r >= col.flash.from && r < col.flash.to)
          mix += 0.5 * (1 - Math.max(0, t - col.flash.at) / 900)
        mix = Math.min(1, mix)
        const shade = 0.6 + 0.4 * Math.min(1, (r + 1) / (top * 0.78 + 0.01))
        let alpha = Math.min(1, top - r) * col.focus
        if (live === k && r === cap) {
          breathing = true
          alpha *= 0.7 + 0.3 * Math.cos((t / 2200) * Math.PI * 2)
        }
        const lit = (v: number) => Math.round(v * shade * (1 - mix) + 255 * mix)
        g.globalAlpha = alpha
        g.fillStyle = rgb([lit(c[0]), lit(c[1]), lit(c[2])])
        g.fillRect(x, y, bw, 4)
        b.globalAlpha = alpha * (me ? 0.42 : 0.1)
        b.fillStyle = rgb(c)
        b.fillRect(x, y - 1, bw, 6)
      }
    }
    if (busy && animate) raf = requestAnimationFrame(frame)
    else if (breathing)
      timer = window.setTimeout(() => {
        timer = 0
        kick()
      }, 1000 / 30)
  }

  function frame(time: number) {
    raf = 0
    paint(time)
  }
  function cancel() {
    cancelAnimationFrame(raf)
    clearTimeout(timer)
    timer = raf = 0
  }
  function kick() {
    if (!width || !columns.length) return
    clearTimeout(timer)
    timer = 0
    if (!moving()) {
      cancel()
      paint(performance.now())
    } else if (!raf) {
      previous = performance.now()
      raf = requestAnimationFrame(frame)
    }
  }

  function resize() {
    const w = canvas.getBoundingClientRect().width
    if (width === w && ratio === devicePixelRatio) return
    width = w
    ratio = devicePixelRatio
    if (!width) {
      cancel()
      return
    }
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(HEIGHT * ratio)
    glow.width = Math.round((width + 80) / 4)
    glow.height = (HEIGHT + 80) / 4
    g.setTransform(canvas.width / width, 0, 0, canvas.height / HEIGHT, 0, 0)
    b.setTransform(glow.width / (width + 80), 0, 0, 0.25, (40 * glow.width) / (width + 80), 10)
    kick()
  }
  let resolution = matchMedia('(resolution: ' + devicePixelRatio + 'dppx)')
  function display() {
    resolution.removeEventListener('change', display)
    resolution = matchMedia('(resolution: ' + devicePixelRatio + 'dppx)')
    resolution.addEventListener('change', display)
    resize()
  }
  function palette() {
    if (!model) return
    const style = getComputedStyle(canvas)
    const next = model.colors.map((token) => {
      const value = style.getPropertyValue(token.slice(4, -1)).trim()
      // Have the canvas normalize both hex and rgb() custom properties.
      g.fillStyle = value
      const hex = g.fillStyle as string
      return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    })
    if (colors.length !== next.length || next.some((c, i) => !same(c, colors[i]))) {
      colors = next
      kick()
    }
  }
  function update(plot: Plot) {
    const first = model?.period !== plot.period || columns.length !== plot.stacks.length
    const switching = plot.mode !== model?.mode || plot.filter !== model?.filter
    const previousColors = model?.colors ?? []
    const differentColors = !same(previousColors, plot.colors)
    const now = performance.now()
    let changed = first || differentColors || model?.live !== plot.live
    model = plot
    if (first) {
      cancel()
      columns = plot.stacks.map((goal, k) => ({
        goal,
        heights: goal.map(() => 0),
        velocity: goal.map(() => 0),
        focus: 1,
        start: now + k * Math.min(16, 300 / plot.stacks.length),
      }))
      climb = -1
    } else {
      columns.forEach((col, k) => {
        const goal = plot.stacks[k]
        if (switching) col.flash = undefined
        if (!differentColors && same(goal, col.goal)) return
        changed = true
        const from = sum(col.goal),
          to = sum(goal)
        col.flash = !switching && to > from ? { at: now, from, to } : undefined
        // Keep existing segments by colour when a new tool joins the stack.
        if (differentColors) {
          const old = col.heights
          col.heights = plot.colors.map((c) => old[previousColors.indexOf(c)] ?? 0)
        }
        col.velocity = goal.map(() => 0)
        col.goal = goal
        col.start = now
      })
    }
    if (differentColors) palette()
    if (changed) kick()
  }
  function select(index: number, x?: number) {
    if (selected === index && pointer === x) return
    if (selected !== index) {
      clearTimeout(rest)
      climb = -1
      selected = index
      if (index >= 0 && moving())
        rest = window.setTimeout(() => {
          if (moving()) {
            climb = performance.now()
            kick()
          }
        }, 90)
    }
    pointer = x
    kick()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  const theme = new MutationObserver(palette)
  // Resolve variables at the canvas, including theme changes inherited from the page.
  for (let item: Element | null = canvas; item; item = item.parentElement) {
    theme.observe(item, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-theme', 'data-accent'],
    })
  }
  display()
  calm.addEventListener('change', kick)
  window.addEventListener('resize', resize)
  window.addEventListener('focus', kick)
  window.addEventListener('blur', kick)
  window.addEventListener('argus-window-focus', kick)
  document.addEventListener('visibilitychange', kick)
  return {
    update,
    select,
    dispose() {
      cancel()
      clearTimeout(rest)
      observer.disconnect()
      theme.disconnect()
      resolution.removeEventListener('change', display)
      calm.removeEventListener('change', kick)
      window.removeEventListener('resize', resize)
      window.removeEventListener('focus', kick)
      window.removeEventListener('blur', kick)
      window.removeEventListener('argus-window-focus', kick)
      document.removeEventListener('visibilitychange', kick)
    },
  }
}
