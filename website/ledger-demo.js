// A local product sample. No account, storage, analytics or network access.
;(() => {
  'use strict'
  const copy = {
    'zh-CN': {
      demo: '示例数据',
      views: '用量与订阅',
      usage: '用量',
      value: '订阅价值',
      tokens: 'Token 总量',
      cost: 'API 等效费用',
      calls: '请求次数',
      period: '统计时段',
      week: '7 天',
      month: '30 天',
      tools: '按工具筛选',
      chart: '每日 Token 用量',
      hint: '用左右键逐日查看，按回车固定日期，按 Esc 返回合计。',
      reset: '还原',
      fee: '订阅月费',
      formula: 'API 等效费用 ÷ 订阅月费',
      ratio: '订阅价值',
    },
    en: {
      demo: 'Sample data',
      views: 'Usage and value',
      usage: 'Usage',
      value: 'Subscription value',
      tokens: 'Total tokens',
      cost: 'API equivalent',
      calls: 'Requests',
      period: 'Date range',
      week: '7 days',
      month: '30 days',
      tools: 'Filter by tool',
      chart: 'Daily tokens',
      hint: 'Use left or right to change days, Enter to pin a day and Escape for totals.',
      reset: 'Reset',
      fee: 'Monthly fee',
      formula: 'API equivalent ÷ monthly fee',
      ratio: 'Subscription value',
    },
    ja: {
      demo: 'サンプル',
      views: '使用量と価値',
      usage: '使用量',
      value: 'サブスクの価値',
      tokens: '合計トークン',
      cost: 'API 換算額',
      calls: 'リクエスト数',
      period: '集計期間',
      week: '7日',
      month: '30日',
      tools: 'ツールで絞り込む',
      chart: '日別トークン数',
      hint: '左右キーで日付を選び、Enter で固定、Esc で合計に戻ります。',
      reset: 'リセット',
      fee: '月額料金',
      formula: 'API 換算額 ÷ 月額料金',
      ratio: 'サブスクの価値',
    },
    ko: {
      demo: '예시 데이터',
      views: '사용량 및 가치',
      usage: '사용량',
      value: '구독 가치',
      tokens: '총 토큰',
      cost: 'API 환산 비용',
      calls: '요청 수',
      period: '집계 기간',
      week: '7일',
      month: '30일',
      tools: '도구별 필터',
      chart: '일별 토큰',
      hint: '좌우 키로 날짜를 확인하고 Enter로 고정하세요. Esc를 누르면 합계가 표시됩니다.',
      reset: '초기화',
      fee: '월 구독료',
      formula: 'API 환산 비용 ÷ 월 구독료',
      ratio: '구독 가치',
    },
  }

  // Two 30-day series in thousands of tokens. Each day's synthetic request
  // count and estimate (integer cents) are aggregated from exactly these rows.
  const samples = [
    [1550, 980],
    [2030, 1560],
    [1250, 790],
    [2730, 1950],
    [1320, 1810],
    [960, 510],
    [1580, 940],
    [2320, 1410],
    [2910, 2470],
    [2080, 1900],
    [1760, 1280],
    [880, 650],
    [1110, 1630],
    [2240, 2120],
    [3100, 2700],
    [1710, 1800],
    [1190, 1380],
    [2350, 1490],
    [2820, 2330],
    [1830, 1120],
    [880, 590],
    [1370, 990],
    [2710, 1830],
    [3180, 2440],
    [1250, 2040],
    [2140, 1870],
    [3920, 2790],
    [2830, 2280],
    [4080, 3390],
    [2470, 2530],
  ]
  const tools = ['claude', 'codex']
  const toolNames = ['Claude Code', 'Codex']
  function ledger() {
    const today = new Date()
    return samples.map((pair, i) => ({
      date: new Date(today.getFullYear(), today.getMonth(), today.getDate() + i - samples.length + 1),
      rows: pair.map((volume, index) => ({
        tokens: volume * 1000,
        cost: Math.round(volume * (index ? 0.15 : 0.24) + (i % 5) * 11),
        calls: Math.round(volume / (index ? 49 : 59)) + (i % 7),
      })),
    }))
  }

  const paths = {
    usage: 'M4 19V9m5 10V4m5 15v-6m5 6V7',
    value:
      'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M15 8.5h-4a1.75 1.75 0 0 0 0 3.5h2a1.75 1.75 0 0 1 0 3.5H9m3-9v2m0 7v2',
    reset: 'M3 5v6h6M3.6 11A8.5 8.5 0 1 1 6 18',
  }
  const icon = (key) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="' +
    paths[key] +
    '"/></svg>'
  const label = (key) => '<span data-qwl-text="' + key + '"></span>'

  function template() {
    return `<div class="qwl-card">
      <div class="qwl-head">
        <div class="qwl-tabs" role="tablist" data-qwl-label="views">
          ${['usage', 'value'].map((name) => `<button type="button" id="qwl-${name}-tab" role="tab" data-view="${name}" aria-controls="qwl-${name}">${icon(name)}${label(name)}</button>`).join('')}
        </div>
        <span class="qwl-sample" data-qwl-text="demo"></span>
      </div>
      <div class="qwl-body" role="tabpanel" id="qwl-usage" aria-labelledby="qwl-usage-tab">
        <div class="qwl-stats">
          ${['tokens', 'cost', 'calls'].map((name) => `<div class="qwl-stat">${label(name)}<output aria-live="off"></output></div>`).join('')}
        </div>
        <div class="qwl-plot">
          <div class="qwl-axis" aria-hidden="true"><span></span><span></span><span></span><span>0</span></div>
          <div class="qwl-graph">
            <div class="qwl-bars" role="group" data-qwl-label="chart" aria-describedby="qwl-hint"></div>
            <div class="qwl-dates" aria-hidden="true"></div>
          </div>
          <span id="qwl-hint" data-qwl-text="hint" hidden></span>
        </div>
        <div class="qwl-controls">
          <div class="qwl-tools" role="group" data-qwl-label="tools">
            ${tools.map((name, i) => `<button type="button" data-tool="${name}" aria-pressed="false"><span class="qwl-key" aria-hidden="true"></span>${toolNames[i]}<span class="qwl-share"></span></button>`).join('')}
          </div>
          <div class="qwl-days" role="group" data-qwl-label="period">
            <button type="button" data-days="7" data-qwl-text="week"></button>
            <button type="button" data-days="30" data-qwl-text="month"></button>
          </div>
        </div>
      </div>
      <div class="qwl-body" role="tabpanel" id="qwl-value" aria-labelledby="qwl-value-tab" hidden>
        <div class="qwl-comparison">
          <div class="qwl-meter">
            <svg viewBox="0 0 240 240" aria-hidden="true" fill="none" stroke="currentColor">
              <circle cx="120" cy="120" r="115" stroke-width="5" pathLength="300" stroke-dasharray="0.9 2.1"/>
              <g stroke-width="9" transform="rotate(-90 120 120)">
                <circle cx="120" cy="120" r="102"/><circle cx="120" cy="120" r="87"/>
                <circle cx="120" cy="120" r="102" class="qwl-outer" pathLength="100" stroke-dasharray="100"/>
                <circle cx="120" cy="120" r="87" class="qwl-inner" pathLength="100" stroke-dasharray="100"/>
              </g>
            </svg>
            <output id="multiple" for="subscription equivalent" data-qwl-label="ratio"></output>
            <span class="qwl-equation" aria-hidden="true"></span>
          </div>
          <div class="qwl-sliders">
            <div class="qwl-range">
              <label for="subscription" data-qwl-text="fee"></label><output id="monthly" for="subscription" aria-live="off"></output>
              <input type="range" id="subscription" min="5" max="200" step="5" value="20">
            </div>
            <div class="qwl-range">
              <label for="equivalent" data-qwl-text="cost"></label><output id="usage" for="equivalent" aria-live="off"></output>
              <input type="range" id="equivalent" min="0" max="600" step="5" value="60">
            </div>
          </div>
        </div>
        <div class="qwl-foot">
          ${label('formula')}
          <button class="qwl-reset" type="button">${icon('reset')}${label('reset')}</button>
        </div>
      </div>
    </div>`
  }

  // Each digit keeps its real text. The reel is painted only for motion-enabled views.
  function updateNumber(output, value, accessible = value) {
    if (output.getAttribute('aria-label') !== accessible) output.setAttribute('aria-label', accessible)
    if (output.textContent === value) return
    const chars = [...value]
    while (output.children.length < chars.length) {
      const span = document.createElement('span')
      span.setAttribute('aria-hidden', 'true')
      output.prepend(span)
    }
    while (output.children.length > chars.length) output.firstChild.remove()
    chars.forEach((ch, i) => {
      const span = output.children[i]
      if (span.textContent === ch) return
      span.textContent = ch
      span.className = /[0-9]/.test(ch) ? 'qwl-digit' : /[MKB万億亿만억]/.test(ch) ? 'qwl-unit' : ''
      if (span.className === 'qwl-digit') span.style.setProperty('--qw-ledger-digit', ch)
    })
  }

  function setup(root) {
    const find = (selector) => root.querySelector(selector)
    const all = (selector) => [...root.querySelectorAll(selector)]
    const data = ledger()
    const stats = all('.qwl-stat output')
    const bars = find('.qwl-bars')
    const dates = find('.qwl-dates')
    const shares = all('.qwl-share')
    const sliders = all('.qwl-range input')
    const tabs = all('[role=tab]')
    let lang, money, count, ratio, compact, fullDate
    let range = root.clientWidth && root.clientWidth < 400 ? 7 : 30
    let filter = null,
      pinned = null,
      hovered = null,
      keyboard = null
    let selected, activeView, days, points, aggregate
    let drag = null,
      suppressClick = false

    function summarize(day) {
      const rows = day == null ? days : [days[day]]
      const totals = [0, 0, 0]
      const split = [0, 0]
      for (const d of rows)
        d.rows.forEach((r, i) => {
          split[i] += r.tokens
          if (filter !== null && i !== filter) return
          totals[0] += r.tokens
          totals[1] += r.cost
          totals[2] += r.calls
        })
      return { totals, split }
    }

    function readout(force = false) {
      const day = hovered ?? keyboard ?? pinned
      if (day === selected && !force) return
      selected = day
      const { totals, split } = day == null ? aggregate : points[day]
      const claude = Math.round((100 * split[0]) / (split[0] + split[1]))
      const values = [compact.format(totals[0]), money.format(totals[1] / 100), count.format(totals[2])]
      stats.forEach((node, i) => {
        node.title = i === 0 ? count.format(totals[0]) : values[i]
        updateNumber(node, values[i], node.title)
      })
      shares[0].textContent = claude + '%'
      shares[1].textContent = 100 - claude + '%'
      bars.classList.toggle('qwl-scrub', day != null)
      // Keep Tab and Shift+Tab on a single stop even after Escape returns to totals.
      const focused = document.activeElement
      const cursor = focused?.parentElement === bars ? +focused.dataset.day : (day ?? 0)
      for (let i = 0; i < range; i++) {
        const key = bars.children[i]
        key.classList.toggle('qwl-hot', i === day)
        const pressed = String(i === pinned)
        if (key.getAttribute('aria-pressed') !== pressed) key.setAttribute('aria-pressed', pressed)
        if (key.tabIndex !== (i === cursor ? 0 : -1)) key.tabIndex = i === cursor ? 0 : -1
        dates.children[i].classList.toggle('qwl-hot', i === day)
      }
    }

    function draw() {
      days = data.slice(-range)
      points = days.map((_, i) => summarize(i))
      aggregate = summarize()
      const scale = Math.ceil(Math.max(...points.map((p) => p.totals[0])) / 1500000) * 1500000
      const text = copy[lang]
      all('.qwl-axis span').forEach((el, i) => {
        el.textContent = compact.format((scale * (3 - i)) / 3)
      })
      all('[data-days]').forEach((el) => el.setAttribute('aria-pressed', String(+el.dataset.days === range)))
      root.dataset.range = range
      root.dataset.solo = filter === null ? '' : tools[filter]
      all('[data-tool]').forEach((el, i) => el.setAttribute('aria-pressed', String(filter === i)))
      if (bars.children.length !== days.length) {
        bars.replaceChildren()
        dates.replaceChildren()
        for (let i = 0; i < days.length; i++) {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'qwl-bar'
          b.dataset.day = i
          b.innerHTML =
            '<span class="qwl-track" aria-hidden="true"><span class="qwl-stack"><span></span><span></span></span></span>'
          bars.append(b)
          dates.append(document.createElement('span'))
        }
      }
      points.forEach(({ totals, split }, i) => {
        const button = bars.children[i]
        const date = days[i].date
        const full = fullDate.format(date)
        const part = filter === null ? split[1] / totals[0] : filter
        const height = Math.round((totals[0] * 36) / scale)
        const codex = Math.round(height * part)
        const pieces = button.querySelector('.qwl-stack').children
        pieces[0].style.setProperty('--qw-ledger-blocks', codex)
        pieces[1].style.setProperty('--qw-ledger-blocks', height - codex)
        button.setAttribute(
          'aria-label',
          [
            full,
            text.tokens + ' ' + count.format(totals[0]),
            text.cost + ' ' + money.format(totals[1] / 100),
            text.calls + ' ' + count.format(totals[2]),
          ].join(', '),
        )
        const tick = dates.children[i]
        tick.textContent = date.getMonth() + 1 + '/' + date.getDate()
        tick.style.setProperty('--qw-ledger-x', ((i + 0.5) * 100) / range + '%')
      })
      readout(true)
    }

    // Pointer preview is transient. A click or Enter fixes the readout until a
    // second activation, Escape or a range change. Only one day is a Tab stop.
    function clear() {
      drag = null
      hovered = keyboard = pinned = null
      readout(true)
    }
    function dayAt(e) {
      return e.target.closest('.qwl-bar')?.dataset.day
    }
    // Native taps toggle a day. A horizontal drag pins its final date without
    // cancelling vertical page scrolling or a pinch gesture.
    bars.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary) return
      suppressClick = false
      if (e.pointerType === 'mouse') return
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, rect: bars.getBoundingClientRect(), moved: false }
    })
    bars.addEventListener('pointermove', (e) => {
      if (e.pointerId !== drag?.id) return
      const dx = Math.abs(e.clientX - drag.x)
      if (!drag.moved && (dx < 5 || dx < Math.abs(e.clientY - drag.y))) return
      drag.moved = true
      const day = Math.floor(((e.clientX - drag.rect.left) * range) / drag.rect.width)
      hovered = Math.max(0, Math.min(range - 1, day))
      keyboard = null
      readout()
    })
    bars.addEventListener('pointerup', (e) => {
      if (e.pointerId !== drag?.id) return
      if (drag.moved) {
        pinned = hovered
        hovered = null
        suppressClick = true
        readout(true)
      }
      drag = null
    })
    bars.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== drag?.id) return
      drag = null
      hovered = null
      readout()
    })
    bars.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return
      const i = dayAt(e)
      if (i == null) return
      keyboard = null
      hovered = +i
      readout()
    })
    bars.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return
      hovered = null
      readout()
    })
    bars.addEventListener('click', (e) => {
      if (suppressClick && e.detail) {
        suppressClick = false
        return
      }
      const i = dayAt(e)
      if (i == null) return
      pinned = pinned === +i ? null : +i
      hovered = keyboard = null
      readout(true)
    })
    bars.addEventListener('focusin', (e) => {
      if (!e.target.matches(':focus-visible')) return
      hovered = null
      keyboard = +dayAt(e)
      readout()
    })
    bars.addEventListener('focusout', (e) => {
      if (bars.contains(e.relatedTarget)) return
      keyboard = null
      readout()
    })
    bars.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        clear()
        return
      }
      const i = +dayAt(e)
      const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: range - 1 }[e.key]
      if (next == null) return
      e.preventDefault()
      hovered = null
      keyboard = Math.max(0, Math.min(range - 1, next))
      bars.children[keyboard].focus({ preventScroll: true })
      readout()
    })
    all('[data-days]').forEach((b) =>
      b.addEventListener('click', () => {
        if (range === +b.dataset.days) return
        range = +b.dataset.days
        drag = null
        hovered = keyboard = pinned = null
        draw()
      }),
    )
    all('[data-tool]').forEach((b, i) =>
      b.addEventListener('click', () => {
        filter = filter === i ? null : i
        draw()
      }),
    )

    function calculate() {
      const [fee, cost] = sliders.map((el) => el.valueAsNumber)
      const peak = Math.max(fee, cost)
      const factor = ratio.format(cost / fee) + '×'
      updateNumber(find('#multiple'), factor, copy[lang].ratio + ' ' + factor)
      find('#multiple').classList.toggle('qwl-compact', factor.length > 5)
      find('.qwl-equation').textContent = '$' + cost + ' ÷ $' + fee
      find('.qwl-outer').setAttribute('stroke-dashoffset', 100 * (1 - cost / peak))
      find('.qwl-inner').setAttribute('stroke-dashoffset', 100 * (1 - fee / peak))
      sliders.forEach((el, i) => {
        el.style.setProperty(
          '--qw-ledger-fill',
          (100 * (el.valueAsNumber - el.min)) / (el.max - el.min) + '%',
        )
        el.setAttribute('aria-valuetext', '$' + el.value)
        updateNumber(find(i ? '#usage' : '#monthly'), '$' + el.value)
      })
    }
    sliders.forEach((el) => el.addEventListener('input', calculate))
    find('.qwl-reset').addEventListener('click', () => {
      sliders[0].value = 20
      sliders[1].value = 60
      calculate()
    })

    function show(view) {
      const next = view === 'value' ? 'value' : 'usage'
      if (next === activeView) return
      const changed = !!activeView
      const moveFocus = changed && root.contains(document.activeElement)
      drag = hovered = keyboard = null
      readout()
      activeView = next
      root.dataset.page = next
      tabs.forEach((tab) => {
        const current = tab.dataset.view === next
        tab.setAttribute('aria-selected', String(current))
        tab.tabIndex = current ? 0 : -1
        find('#' + tab.getAttribute('aria-controls')).hidden = !current
      })
      if (moveFocus) tabs.find((tab) => tab.dataset.view === next).focus({ preventScroll: true })
      if (changed)
        root.dispatchEvent(new CustomEvent('qw-ledger-change', { bubbles: true, detail: { view: next } }))
    }
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => show(tab.dataset.view))
      tab.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
        e.preventDefault()
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : 1 - tabs.indexOf(tab)
        show(tabs[next].dataset.view)
        tabs[next].focus()
      })
    })
    function setLanguage(key) {
      if (lang === key) return
      lang = Object.prototype.hasOwnProperty.call(copy, key) ? key : 'zh-CN'
      root.lang = lang
      const t = copy[lang]
      all('[data-qwl-text]').forEach((el) => {
        el.textContent = t[el.dataset.qwlText]
      })
      all('[data-qwl-label]').forEach((el) => el.setAttribute('aria-label', t[el.dataset.qwlLabel]))
      count = new Intl.NumberFormat(lang)
      compact = new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 2 })
      fullDate = new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric' })
      money = new Intl.NumberFormat('en-US', { currency: 'USD', style: 'currency' })
      ratio = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 })
      draw()
      calculate()
    }
    return { root, setLanguage, show }
  }

  let instance
  window.QWLedger = {
    initialize(element, lang = 'zh-CN') {
      if (!element) return
      if (instance?.root.parentElement === element) return instance.setLanguage(lang)
      instance?.root.remove()
      const root = document.createElement('div')
      root.className = 'qwl'
      root.innerHTML = template()
      element.replaceChildren(root)
      instance = setup(root)
      instance.setLanguage(lang)
      instance.show('usage')
    },
    setLanguage(lang) {
      instance?.setLanguage(lang)
    },
    show(view) {
      instance?.show(view)
    },
  }
})()
