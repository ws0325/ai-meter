// Local, synthetic sessions. This component never connects to an installed app.
(() => {
  'use strict'
  const views = ['quota', 'usage', 'sessions']
  const labels = {
    'zh-CN': {
      demo: '示例数据', show: '展开灵动岛示例', close: '收起', pin: '钉住', unpin: '取消钉住',
      refresh: '刷新', busy: '刷新中', updated: '已更新', quota: '额度', usage: '用量与费用',
      sessions: '实时会话', used: '已用', left: '剩余', thinking: '思考中', writing: '生成中',
      confirm: '待确认', tokens: 'Token',
      done: '已完成', running: '运行中', avg: '平均', today: '今日', week: '本周', month: '本月',
      rate: 'API 等效', estimate: '按 API 单价估算，不计入实际支出', five: '5 小时', weekly: '每周',
      reset: t => t + '后重置', units: ['天', '时', '分'], ticks: '刻度', bar: '进度条', ring: '圆环',
    },
    en: {
      demo: 'Demo data', show: 'Open the island demo', close: 'Collapse', pin: 'Pin', unpin: 'Unpin',
      refresh: 'Refresh', busy: 'Refreshing', updated: 'Updated', quota: 'Quota', usage: 'Usage & cost',
      sessions: 'Live Sessions', used: 'Used', left: 'Left', thinking: 'Thinking', writing: 'Writing',
      confirm: 'Confirm', tokens: 'Tokens',
      done: 'Completed', running: 'Running', avg: 'Avg', today: 'Today', week: 'This week', month: 'This month',
      rate: 'API value', estimate: 'Estimated at API rates, separate from actual spend', five: '5h', weekly: 'Weekly',
      reset: t => 'Resets in ' + t, units: ['d', 'h', 'm'], ticks: 'Ticks', bar: 'Bar', ring: 'Ring',
    },
    ja: {
      demo: 'サンプル', show: 'アイランドのデモを開く', close: '閉じる', pin: '固定', unpin: '固定を解除',
      refresh: '更新', busy: '更新中', updated: '更新済み', quota: '使用枠', usage: '使用量と費用',
      sessions: 'リアルタイム', used: '使用済み', left: '残り', thinking: '思考中', writing: '生成中',
      confirm: '確認待ち', tokens: 'Token',
      done: '完了', running: '実行中', avg: '平均', today: '今日', week: '今週', month: '今月',
      rate: 'API 換算', estimate: 'API 単価での概算。実際の支出には含まれません', five: '5 時間', weekly: '週別',
      reset: t => t + '後にリセット', units: ['日', '時間', '分'], ticks: '目盛り', bar: 'バー', ring: 'リング',
    },
    ko: {
      demo: '예시 데이터', show: '아일랜드 미리 보기', close: '접기', pin: '고정', unpin: '고정 해제',
      refresh: '새로 고침', busy: '새로 고치는 중', updated: '업데이트됨', quota: '한도', usage: '사용량 및 비용',
      sessions: '실시간 세션', used: '사용', left: '잔여', thinking: '사고 중', writing: '생성 중',
      confirm: '확인 대기', tokens: 'Token',
      done: '완료', running: '실행 중', avg: '평균', today: '오늘', week: '이번 주', month: '이번 달',
      rate: 'API 환산', estimate: 'API 단가로 추정한 금액으로 실제 지출과 별개입니다', five: '5시간', weekly: '주별',
      reset: t => t + ' 후 초기화', units: ['일', '시간', '분'], ticks: '눈금', bar: '막대', ring: '링',
    },
  }

  const tools = {
    codex: { name: 'Codex', plan: 'Pro 200', model: 'gpt-5.4', used: [86, 21], reset: [144, 3300],
      elapsed: 23, tokens: 18420, speed: 31, volume: [1030700, 433000000, 12060000000], cost: [31.29, 428, 1943] },
    claude: { name: 'Claude Code', plan: 'Max', model: 'claude-opus-4-6', used: [46, 42], reset: [85, 5040],
      elapsed: 76, tokens: 62740, speed: 48, volume: [240000, 67312300, 1235000000], cost: [6.12, 195, 629.64] },
    gemini: { name: 'Gemini', plan: 'AI Pro', model: 'gemini-3-pro', used: [26, 54], reset: [225, 7560],
      elapsed: 48, tokens: 21090, speed: 0, volume: [21090, 512000, 1582000], cost: [0.37, 4.86, 18.24] },
  }
  const ids = Object.keys(tools)
  const paths = {
    pin: 'M6 3h12l-2 3v5l4 4v1H4v-1l4-4V6z M12 16v6',
    refresh: 'M18 3v5h-5 M18 8a8 8 0 1 0 2 6',
    close: 'M5 15l7-7 7 7',
    ticks: 'M4 13v6 M9 9v10 M14 5v14 M19 7v12',
    bar: 'M3 7h18v10H3z M6 10h7v4H6z',
    ring: 'M12 4a8 8 0 1 1-8 8 M4.6 8.8l.2-.4 M7.1 5.7l.3-.2',
    check: 'M5 12l5 5 9-11',
  }
  const svg = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`
  const logo = id => `<span class="qw-logo qw-${id}" aria-hidden="true"></span>`
  const pad = value => String(value).padStart(2, '0')
  const clock = seconds => pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60)
  let root, text, formatter, listeners, returnTo
  let mode = 'used', chart = 'ticks', view = 'quota', state = 'closed', pinned = false
  let hoverTimer, timer, refreshTimer, feedbackTimer, refreshState = ''
  let elapsed = 0, started = 0, awake = false
  const find = selector => root.querySelector(selector)
  const all = selector => root.querySelectorAll(selector)
  const embedded = () => root.hasAttribute('data-embedded')
  const seconds = () => Math.floor((elapsed + (awake ? performance.now() - started : 0)) / 1000)
  const reading = (id, column = 0) => mode === 'left' ? 100 - tools[id].used[column] : tools[id].used[column]
  const signal = (id, column = 0) => tools[id].used[column] >= 85 ? 'qw-danger' : 'qw-good'
  const demoTime = '9:41'
  const money = value => '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const put = (selector, value) => {
    const node = find(selector)
    if (node.textContent !== value) node.textContent = value
  }

  // Pause both the duration and the token count while the demo waits for approval.
  const cycle = 32, ask = 6, resume = 12
  function workSeconds(id, tick) {
    if (!tools[id].speed) return 0
    if (id !== 'codex') return tick
    const waiting = Math.floor(tick / cycle) * (resume - ask) + Math.max(0, Math.min(tick % cycle, resume) - ask)
    return tick - waiting
  }
  function status(id, tick) {
    if (!tools[id].speed) return 'done'
    const t = tick % cycle
    if (id === 'codex') return t < ask ? 'thinking' : t < resume ? 'confirm' : 'writing'
    return t < 21 || t >= 27 ? 'writing' : 'thinking'
  }

  function resets(minutes) {
    const [day, hour, minute] = text.units
    const suffix = (value, unit) => value ? value + unit : ''
    const days = Math.floor(minutes / 1440)
    return text.reset(suffix(days, day) + suffix(Math.floor(minutes / 60) % 24, hour) + (days ? '' : suffix(minutes % 60, minute)))
  }

  function meter(id, i) {
    return `<div class="qw-meter ${signal(id, i)}">
      <div class="qw-stripe"></div><strong></strong>
      <div class="qw-caption"><span>${i ? text.weekly : text.five}</span><span>${resets(tools[id].reset[i])}</span></div>
    </div>`
  }

  function quotaRow(id) {
    const tool = tools[id]
    return `<div class="qw-line qw-quota-row" data-tool="${id}">
      <div class="qw-identity">${logo(id)}
        <div><b>${tool.name}</b> <span>${tool.plan}</span></div>
        <div class="qw-meta">${tool.speed ? '<span class="qw-status"></span>' : text.updated} <time></time></div>
      </div>
      ${meter(id, 0)}${meter(id, 1)}
    </div>`
  }

  function sessionRow(id) {
    const tool = tools[id]
    return `<div class="qw-line qw-session" data-tool="${id}">
      <span class="qw-orb">${tool.speed ? '' : svg('check')}</span>
      <b>${tool.model}</b>
      <div class="qw-meta"><span>${tool.name}</span><time></time>${logo(id)}</div>
      <div class="qw-activity"><span class="qw-status"></span>${tool.speed ? `<span>${text.avg} ${tool.speed} tok/s</span>` : ''}</div>
      <div class="qw-count"><span class="qw-ratio ${signal(id)}"></span><strong></strong></div>
    </div>`
  }

  function usageTable() {
    return `<table class="qw-table"><thead><tr><th>${text.tokens} / ${text.rate}</th>
      <th>${text.today}</th><th>${text.week}</th><th>${text.month}</th></tr></thead>
      <tbody>${ids.map(id => `<tr data-tool="${id}">
        <th scope="row">${logo(id)} <span>${tools[id].name}</span></th>
        ${tools[id].volume.map(() => '<td><b></b><span></span></td>').join('')}
      </tr>`).join('')}</tbody></table>`
  }

  function render() {
    const iconButton = action => `<button type="button" data-action="${action}" title="${text[action]}" aria-label="${text[action]}">${svg(action)}</button>`
    root.innerHTML = `
      <button class="qw-trigger" type="button" data-action="toggle" aria-controls="qw-panel" aria-expanded="false">
        <span class="qw-lip">${['codex', 'claude'].map(id => `<span class="qw-wing" data-tool="${id}">
          <span class="qw-status"></span><span class="qw-halo">${logo(id)}</span></span>`).join('')}</span>
        <span class="qw-preview" aria-hidden="true">
          ${['codex', 'claude'].map(id => `<span class="qw-teaser ${signal(id)}" data-tool="${id}">
            <span>${tools[id].name}</span><strong></strong><span class="qw-stripe"></span></span>`).join('')}
          <span class="qw-hint">${text.demo} <span>${text.five} ${text.used}</span></span>
        </span>
      </button>
      <div class="qw-panel" id="qw-panel" role="region" aria-label="QuotaWink ${text.demo}" hidden>
        <div class="qw-top">
          <strong>QuotaWink</strong>
          <span class="qw-demo">${text.demo}</span>
          ${iconButton('pin')}${iconButton('refresh')}${iconButton('close')}
        </div>
        <div class="qw-controls">
          <div class="qw-segment" role="tablist" aria-label="QuotaWink">
            ${views.map(key => `<button type="button" id="qw-tab-${key}" data-view="${key}" role="tab" aria-controls="qw-view-${key}">${text[key]}</button>`).join('')}
          </div>
          <div class="qw-segment qw-switch">
            ${['used', 'left'].map(type => `<button type="button" data-mode="${type}">${text[type]}</button>`).join('')}
          </div>
          <div class="qw-summary"></div>
          <div class="qw-ratios">${['claude', 'codex', 'gemini'].map(id => `<span class="${signal(id)}" data-tool="${id}">${logo(id)}<b></b></span>`).join('')}</div>
        </div>
        ${views.map(key => `<div role="tabpanel" tabindex="0" id="qw-view-${key}" aria-labelledby="qw-tab-${key}" hidden>
          ${key === 'quota' ? ['claude', 'codex', 'gemini'].map(quotaRow).join('')
            : key === 'usage' ? usageTable() : ids.map(sessionRow).join('')}
        </div>`).join('')}
        <div class="qw-bottom">
          <div class="qw-segment qw-charts">
            ${['bar', 'ring', 'ticks'].map(style => `<button type="button" data-chart="${style}" aria-label="${text[style]}" title="${text[style]}">${svg(style)}</button>`).join('')}
          </div>
          <span class="qw-note"></span>
          <span class="qw-update" role="status"></span>
        </div>
      </div>`
    applyState()
    selectView(view)
    showRefresh()
  }

  function displayReadings() {
    root.dataset.chart = chart
    all('[data-chart]').forEach(b => b.setAttribute('aria-pressed', b.dataset.chart === chart))
    all('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode))
    for (const id of ids) {
      const scope = `[data-tool="${id}"]`
      const value = reading(id) + '%'
      all(`${scope} .qw-meter`).forEach((meter, i) => {
        const amount = reading(id, i) + '%'
        meter.style.setProperty('--qw-peek-amount', amount)
        meter.querySelector('strong').textContent = amount
      })
      put(`.qw-ratios ${scope} b`, value)
      const ratio = find(`.qw-session${scope} .qw-ratio`)
      ratio.style.setProperty('--qw-peek-amount', value)
      ratio.textContent = value
      ratio.setAttribute('aria-label', text[mode] + ' ' + value)
      if (tools[id].speed) {
        const teaser = find(`.qw-teaser${scope}`)
        teaser.style.setProperty('--qw-peek-amount', tools[id].used[0] + '%')
        teaser.querySelector('strong').textContent = tools[id].used[0] + '%'
      }
    }
  }

  function updateUsage(tick) {
    let total = 0, expense = 0
    for (const id of ids) {
      const tool = tools[id]
      const extra = workSeconds(id, tick) * tool.speed
      const cost = Math.round(extra * tool.cost[0] / tool.volume[0] * 100) / 100
      total += tool.volume[0] + extra
      expense += tool.cost[0] + cost
      const row = `.qw-table [data-tool="${id}"]`
      tool.volume.forEach((value, i) => {
        put(`${row} td:nth-child(${i + 2}) b`, formatter.format(value + extra))
        put(`${row} td:nth-child(${i + 2}) span`, money(tool.cost[i] + cost))
      })
    }
    put('.qw-summary', `${text.today}  ${formatter.format(total)} ${text.tokens}  ${money(expense)}`)
  }

  function update() {
    clearTimeout(timer)
    const tick = seconds()
    for (const id of ids) {
      const phase = status(id, tick)
      all(`[data-tool="${id}"]`).forEach(row => {
        if (row.dataset.phase === phase) return
        row.dataset.phase = phase
        const label = row.querySelector('.qw-status')
        if (label) label.textContent = text[phase]
      })
      if (state !== 'open' || view !== 'sessions') continue
      const tool = tools[id]
      const delta = workSeconds(id, tick)
      const row = `.qw-session[data-tool="${id}"]`
      put(row + ' time', clock(tool.elapsed + delta))
      put(row + ' strong', formatter.format(tool.tokens + delta * tool.speed) + ' tok')
    }
    const codex = status('codex', tick)
    if (view === 'sessions') {
      const working = codex === 'confirm' ? `1　${text.confirm} 1` : '2'
      put('.qw-note', `${text.running} ${working}　${text.done} 1`)
    }
    const summary = `${text.show}, Codex ${text[codex]}, Claude Code ${text[status('claude', tick)]}`
    const trigger = find('.qw-trigger')
    if (trigger.getAttribute('aria-label') !== summary) trigger.setAttribute('aria-label', summary)
    if (state === 'open' && view === 'usage') updateUsage(tick)
    if (!awake) return
    // Only the visible counters need a one-second cadence. The notch sleeps between phase changes.
    const boundary = [ask, resume, 21, 27, cycle].find(n => n > tick % cycle)
    const interval = state === 'open' && view !== 'quota' ? 1 : boundary - tick % cycle
    timer = setTimeout(update, interval * 1000 - (elapsed + performance.now() - started) % 1000 + 10)
  }

  function selectView(key) {
    view = views.includes(key) ? key : 'quota'
    root.dataset.view = view
    all('[role="tab"]').forEach(tab => {
      const active = tab.dataset.view === view
      tab.tabIndex = active ? 0 : -1
      tab.setAttribute('aria-selected', active)
      find('#' + tab.getAttribute('aria-controls')).hidden = !active
    })
    find('.qw-switch').hidden = view !== 'quota'
    find('.qw-ratios').hidden = view !== 'sessions'
    find('.qw-summary').hidden = view !== 'usage'
    find('.qw-charts').hidden = view !== 'quota'
    if (view !== 'sessions') put('.qw-note', view === 'usage' ? text.estimate : text[chart])
    displayReadings()
    update()
  }

  function showRefresh() {
    const button = find('[data-action="refresh"]')
    const busy = refreshState === 'busy'
    button.classList.toggle('qw-success', refreshState === 'updated')
    button.setAttribute('aria-busy', busy)
    button.setAttribute('aria-disabled', busy)
    button.innerHTML = svg(refreshState === 'updated' ? 'check' : 'refresh')
    put('.qw-update', busy ? text.busy + '…' : text.updated + ' ' + demoTime)
    all('.qw-identity time').forEach(el => { el.textContent = demoTime })
  }

  function refresh() {
    if (refreshState === 'busy') return
    clearTimeout(feedbackTimer)
    refreshState = 'busy'
    showRefresh()
    refreshTimer = setTimeout(() => {
      refreshState = 'updated'
      showRefresh()
      update()
      feedbackTimer = setTimeout(() => {
        refreshState = ''
        showRefresh()
      }, 1400)
    }, 650)
  }

  function applyState() {
    root.dataset.state = state
    const expanded = state === 'open'
    const trigger = find('.qw-trigger')
    trigger.hidden = expanded
    trigger.setAttribute('aria-expanded', expanded)
    find('.qw-panel').hidden = !expanded
    const pin = find('[data-action="pin"]')
    pin.setAttribute('aria-pressed', pinned)
    pin.title = pinned ? text.unpin : text.pin
    pin.setAttribute('aria-label', pin.title)
  }

  function open(key = 'quota', focus = true) {
    if (!root) return
    clearTimeout(hoverTimer)
    if (state !== 'open') {
      const active = document.activeElement
      returnTo = active !== document.body && !root.contains(active) ? active : find('.qw-trigger')
    }
    state = 'open'
    applyState()
    selectView(key)
    if (focus) find('#qw-tab-' + view).focus({ preventScroll: true })
  }

  function close(restore = true) {
    if (!root) return
    clearTimeout(hoverTimer)
    const focused = root.contains(document.activeElement)
    state = 'closed'
    pinned = false
    applyState()
    if (restore && focused) (returnTo?.isConnected ? returnTo : find('.qw-trigger')).focus({ preventScroll: true })
    returnTo = null
    update()
  }

  function setLanguage(lang) {
    const code = Object.hasOwn(labels, lang) ? lang : 'zh-CN'
    text = labels[code]
    formatter = new Intl.NumberFormat(code, { notation: 'compact', maximumFractionDigits: 2 })
    if (!root) return
    root.lang = code
    const focused = root.contains(document.activeElement) && (!embedded() || document.hasFocus())
    render()
    if (focused) find(state === 'open' ? '#qw-tab-' + view : '.qw-trigger').focus({ preventScroll: true })
  }

  let onScreen = false
  function foreground() {
    // Reading the embedded demo does not require clicking into its iframe.
    const active = !document.hidden && (embedded() ? onScreen : document.hasFocus())
    root.classList.toggle('qw-paused', !active)
    if (awake === active) return
    if (active) started = performance.now()
    else elapsed += performance.now() - started
    awake = active
    if (!active && state === 'preview' && !embedded()) close(false)
    else update()
  }

  function initialize(element, lang = 'zh-CN') {
    if (!element) return
    listeners?.abort()
    clearTimeout(timer)
    clearTimeout(hoverTimer)
    clearTimeout(refreshTimer)
    clearTimeout(feedbackTimer)
    root = element
    returnTo = null
    state = 'closed'
    mode = 'used'
    chart = 'ticks'
    view = 'quota'
    pinned = false
    refreshState = ''
    elapsed = 0
    awake = false
    root.classList.add('qw-paused')
    setLanguage(lang)
    listeners = new AbortController()
    const on = (target, name, handler) => target.addEventListener(name, handler, { signal: listeners.signal })
    on(root, 'pointerenter', event => {
      clearTimeout(hoverTimer)
      if (event.pointerType !== 'mouse' || state !== 'closed') return
      hoverTimer = setTimeout(() => { state = 'preview'; applyState() }, 85)
    })
    on(root, 'pointerleave', () => {
      clearTimeout(hoverTimer)
      if (state === 'preview') hoverTimer = setTimeout(() => close(false), 150)
    })
    on(root, 'click', event => {
      const button = event.target.closest('button')
      if (!button) return
      const { action, view: page, mode: type, chart: style } = button.dataset
      if (action === 'toggle') open()
      if (action === 'close') close()
      if (action === 'pin') { pinned = !pinned; applyState() }
      if (action === 'refresh') refresh()
      if (page) selectView(page)
      if (type) { mode = type; displayReadings() }
      if (style) { chart = style; displayReadings(); put('.qw-note', text[chart]) }
    })
    // An embedded demo is page content. Only explicit controls dismiss its panel.
    const outside = event => {
      if (embedded() || pinned || root.contains(event.target)) return
      if (state === 'open' || (state === 'preview' && event.type === 'pointerdown')) close(false)
    }
    on(document, 'pointerdown', outside)
    on(document, 'focusin', outside)
    on(document, 'keydown', event => {
      if (event.key === 'Escape' && state !== 'closed') {
        if (pinned && !root.contains(document.activeElement) && !root.matches(':hover')) return
        event.preventDefault()
        close()
        return
      }
      if (event.target.getAttribute('role') !== 'tab' || !root.contains(event.target)) return
      const index = views.indexOf(event.target.dataset.view)
      const next = { ArrowLeft: index + 2, ArrowRight: index + 1, Home: 0, End: 2 }[event.key]
      if (next === undefined) return
      event.preventDefault()
      find('#qw-tab-' + views[next % views.length]).focus()
    })
    if (embedded()) {
      const watch = new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting
        foreground()
      })
      watch.observe(root)
      window.addEventListener('pagehide', () => watch.disconnect(), {once:true})
      on(window,'pageshow',()=>watch.observe(root))
    }
    on(window, 'focus', foreground)
    on(window, 'blur', foreground)
    on(document, 'visibilitychange', foreground)
    foreground()
  }

  window.QWPeek = { initialize, setLanguage, open, close }
})()
