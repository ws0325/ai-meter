(() => {
  'use strict';

  // Only the sample account changes here. Reaching a deadline is a separate
  // event from both a public confirmation and an updated account reading.
  const copy = {
    'zh-CN': {
      title: 'One Reset 互动演示', stages: ['公开预告', '确认重置', '账号刷新'],
      until: '距预告截止', pending: '等待平台确认', confirmed: '公开重置已确认',
      account: '演示账号', used: '已用 72%', usage: '演示账号使用率', restored: '额度已恢复',
      resume: '继续倒计时', result: '演示账号已刷新，已用比例从 72% 降至 0%，额度已恢复。',
      seek: '拖动演示时间轴', pause: '暂停', play: '播放演示', replay: '重新演示',
    },
    en: {
      title: 'Interactive One Reset demo', stages: ['Announced', 'Confirmed', 'Refreshed'],
      until: 'Until deadline', pending: 'Awaiting confirmation', confirmed: 'Public reset confirmed',
      account: 'Demo account', used: '72% used', usage: 'Demo account usage', restored: 'Quota restored',
      resume: 'Resume countdown', result: 'Demo account refreshed. Usage dropped from 72% to 0%. Quota restored.',
      seek: 'Scrub the demo timeline', pause: 'Pause', play: 'Play demo', replay: 'Replay demo',
    },
    ja: {
      title: 'One Reset のデモ', stages: ['予告', '実施確認', '使用枠更新'],
      until: '予告期限まで', pending: '公式の確認待ち', confirmed: 'リセット実施を確認',
      account: 'デモアカウント', used: '72% 使用', usage: 'デモアカウントの使用率', restored: '使用枠が回復しました',
      resume: 'カウントダウンを再開', result: 'デモアカウントの更新後、使用率が 72% から 0% に下がり、使用枠が回復しました。',
      seek: 'デモの時間を調整', pause: '一時停止', play: 'デモを再生', replay: 'もう一度再生',
    },
    ko: {
      title: 'One Reset 체험', stages: ['공개 예고', '초기화 확인', '계정 갱신'],
      until: '예고 기한까지', pending: '공식 확인 대기 중', confirmed: '공개 초기화 확인',
      account: '데모 계정', used: '72% 사용', usage: '데모 계정 사용률', restored: '한도가 복구되었습니다',
      resume: '카운트다운 계속', result: '데모 계정을 새로 고친 후 사용률이 72%에서 0%로 낮아지고 한도가 복구되었습니다.',
      seek: '데모 시간 조절', pause: '일시 정지', play: '데모 재생', replay: '다시 재생',
    },
  };
  const duration = 15 * 3600 + 11 * 60 + 52;
  const due = 400, confirmed = 500, refreshed = 1000;
  const stops = [0, confirmed, refreshed];
  const milestones = [0, due, confirmed, refreshed];
  const phase = pos => pos < due ? 'announced' : pos < confirmed ? 'pending' :
    pos < refreshed ? 'confirmed' : 'refreshed';
  const clock = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map(n => String(n).padStart(2, '0')).join(':');

  // The product clock uses 72 marks for remaining time and a separate
  // seconds hand. Keep the engravings static and clip only the lit arc.
  function point(degrees, radius) {
    const angle = degrees * Math.PI / 180;
    return (Math.sin(angle) * radius).toFixed(2) + ' ' + (-Math.cos(angle) * radius).toFixed(2);
  }
  function ticks(count, inner, outer, major) {
    return Array.from({length: count}, (_, i) => {
      const angle = i * 360 / count;
      return 'M' + point(angle, inner - (i % 6 === 0 ? major : 0)) + 'L' + point(angle, outer);
    }).join('');
  }
  function dial() {
    // CSS rotates the sweep around the viewport center. Translate the
    // drawing inside it, so the 201-unit orbit is independent of SVG zoom.
    return `<svg class="qw-graduations" viewBox="0 0 450 450" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="qw-brass" x1="86%" y1="0%" x2="8%" y2="82%">
          <stop stop-color="var(--qw-reset-rim-gold)"/><stop offset=".25" stop-color="var(--qw-reset-gold-body)"/>
          <stop offset=".52" stop-color="var(--qw-reset-gold-mid)"/><stop offset=".77" stop-color="var(--qw-reset-gold-lit)"/>
          <stop offset="1" stop-color="var(--qw-reset-gold-ray)"/>
        </linearGradient>
        <linearGradient id="qw-engraved" x2="0%" y2="100%">
          <stop stop-color="var(--qw-reset-shadow-warm)"/><stop offset=".3" stop-color="var(--qw-reset-shadow-umber)"/>
          <stop offset=".66" stop-color="var(--qw-reset-shadow-mid)"/><stop offset="1" stop-color="var(--qw-reset-shadow-edge)"/>
        </linearGradient>
        <path id="qw-marks" d="${ticks(72, 158, 182, 6)}"/>
        <clipPath id="qw-lit"><path/></clipPath>
        <linearGradient id="qw-blade" x2="100%" y2="0%">
          <stop stop-color="var(--qw-reset-needle)"/><stop offset=".53" stop-color="var(--qw-reset-needle-core)"/>
          <stop offset="1" stop-color="var(--qw-reset-needle-shadow)"/>
        </linearGradient>
        <linearGradient id="qw-comet" gradientUnits="userSpaceOnUse" x1="-113" y1="-166" x2="0" y2="-201">
          <stop stop-color="var(--qw-reset-comet-tail)" stop-opacity="0"/><stop offset="1" stop-color="var(--qw-reset-comet)"/>
        </linearGradient>
      </defs>
      <g transform="translate(225 225)">
        <circle r="209" stroke="var(--qw-reset-track)" stroke-opacity=".2" stroke-width=".8"/>
        <path d="${ticks(120, 201, 205, 4)}" stroke="var(--qw-reset-minute)" stroke-opacity=".55" stroke-width="1"/>
        <path d="${ticks(20, 196, 205, 0)}" stroke="var(--qw-reset-minute-bold)" stroke-width="1.7"/>
        <circle r="191" stroke="var(--qw-reset-recess)" stroke-width="2"/>
        <circle r="190" stroke="var(--qw-reset-track-gold)" stroke-opacity=".32"/>
        <g stroke-linecap="round">
          <use href="#qw-marks" stroke="var(--qw-reset-slot)" stroke-width="6.8"/>
          <use href="#qw-marks" stroke="url(#qw-engraved)" stroke-opacity=".58" stroke-width="4.5"/>
          <g clip-path="url(#qw-lit)">
            <use href="#qw-marks" stroke="url(#qw-brass)" stroke-width="4.6"/>
            <use href="#qw-marks" stroke="var(--qw-reset-etching)" stroke-opacity=".38" stroke-width=".85" transform="rotate(-.48)"/>
          </g>
        </g>
        <g class="qw-pointer">
          <path d="M-4 -185H4L2 -151L0 -144L-2 -151Z" fill="url(#qw-blade)" stroke="var(--qw-reset-needle-edge)" stroke-width=".8"/>
          <path d="M0 -183V-151" stroke="var(--qw-reset-white)" stroke-width="1.6"/>
        </g>
      </g>
      <g class="qw-sweep">
        <g transform="translate(225 225)">
          <path d="M-113 -166.2A201 201 0 0 1 0 -201" stroke="url(#qw-comet)" stroke-width="1.6"/>
          <circle cy="-201" r="4.2" fill="var(--qw-reset-pin)" stroke="var(--qw-reset-pin-edge)" stroke-width="1.5"/>
        </g>
      </g>
    </svg>`;
  }
  const symbols = {
    pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
    play: '<path d="M7 4l12 8-12 8Z" fill="currentColor"/>',
    replay: '<path d="M4 4v6h6M4 10a8 8 0 1 1 1.6 7"/>',
    bell: '<path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 6-2.5 8.5h17C20.5 15 18 15 18 9ZM10 21h4M2 7l1-2M22 7l-1-2"/>',
    check: '<path d="M5 12l5 5 10-11"/>',
    arrow: '<path d="M3 12h18M14 5l7 7-7 7"/>',
  };
  const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-linecap="round" stroke-linejoin="round" stroke-width="2">${symbols[name]}</svg>`;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let demo;

  function create(root, language) {
    root.setAttribute('role', 'group');
    root.innerHTML = `
      <div class="qw-clock">
        <div class="qw-bezel"></div>
        ${dial()}
        <div class="qw-rim" aria-hidden="true"></div>
        <div class="qw-face">
          <div class="qw-caption" aria-hidden="true"></div>
          <div class="qw-time" role="timer" aria-live="off"></div>
          <div class="qw-change" aria-hidden="true" hidden>72%${icon('arrow')}<strong>0%</strong></div>
          <div class="qw-note" aria-hidden="true"></div>
          <span class="qw-live" role="status" aria-atomic="true"></span>
        </div>
      </div>
      <div class="qw-timeline">
        <button class="qw-toggle" type="button"></button>
        <div class="qw-track">
          <input type="range" min="0" max="1000" step="1" value="0">
          <div class="qw-stops">${stops.map(() => '<button type="button"></button>').join('')}</div>
        </div>
      </div>`;
    const find = selector => root.querySelector(selector);
    const timer = find('.qw-time'), change = find('.qw-change'), caption = find('.qw-caption');
    const range = find('input'), toggle = find('.qw-toggle'), note = find('.qw-note');
    const arc = find('#qw-lit path'), pointer = find('.qw-pointer'), live = find('.qw-live');
    const buttons = [...root.querySelectorAll('.qw-stops button')];
    const listeners = new AbortController();
    const {signal} = listeners;
    let labels, pos = 0, running = !motion.matches, fast = motion.matches;
    let visible = false, frame, timeout, previous, current, lastSecond;

    function controls() {
      const action = running ? 'pause' : pos === refreshed ? 'replay' : 'play';
      if (toggle.dataset.action !== action) {
        toggle.dataset.action = action;
        toggle.innerHTML = icon(action);
      }
      toggle.title = action === 'play' && !fast ? labels.resume : labels[action];
      toggle.setAttribute('aria-label', toggle.title);
      root.dataset.visible = String(visible && !document.hidden);
      root.dataset.running = String(running && visible && !document.hidden);
    }
    function render() {
      const stage = phase(pos);
      const seconds = Math.ceil(Math.max(0, (1 - pos / due) * duration));
      if (stage !== current) {
        current = root.dataset.phase = stage;
        const done = stage === 'refreshed';
        timer.hidden = done;
        change.hidden = !done;
        caption.innerHTML = stage === 'announced' ? 'Codex · ' + labels.until :
          done ? labels.usage : stage === 'confirmed' ? icon('check') + labels.confirmed : labels.pending;
        note.innerHTML = done ? icon('bell') + labels.restored :
          labels.account + ' · ' + labels.used;
        // Announce a phase once. In particular, the visual arrow must be
        // understandable without seeing the changed numbers or the bell.
        live.textContent = done ? labels.result : caption.textContent + '. ' + note.textContent;
        range.setAttribute('aria-valuetext', live.textContent);
        buttons.forEach((button, i) => {
          if (i === (done ? 2 : stage === 'confirmed' ? 1 : 0)) button.setAttribute('aria-current', 'step');
          else button.removeAttribute('aria-current');
        });
        controls();
      }
      if (seconds !== lastSecond) {
        timer.textContent = clock(seconds);
        lastSecond = seconds;
      }
      const angle = pos >= confirmed ? 360 : seconds / (20 * 3600) * 360;
      arc.setAttribute('d', angle === 360 ? 'M-190 -190h380v380h-380Z' :
        `M0 0L${point(-2.5, 190)}A190 190 0 ${angle > 177.5 ? 1 : 0} 1 ${point(angle, 190)}Z`);
      pointer.setAttribute('transform', 'rotate(' + angle + ')');
      range.value = String(Math.round(pos));
      range.style.setProperty('--qw-reset-fill', pos / 10 + '%');
      if (!running && stage === 'announced') {
        range.setAttribute('aria-valuetext', caption.textContent + ' ' + timer.textContent + '. ' + note.textContent);
      }
    }
    function setLanguage(lang) {
      root.lang = Object.hasOwn(copy, lang) ? lang : 'zh-CN';
      labels = copy[root.lang];
      root.setAttribute('aria-label', labels.title);
      timer.setAttribute('aria-label', labels.until);
      range.setAttribute('aria-label', labels.seek);
      range.title = labels.seek;
      buttons.forEach((button, i) => { button.textContent = labels.stages[i]; });
      current = null;
      render();
    }

    // A live second lasts a second until the visitor starts the short demo.
    // Leave a distinct pause at zero before the simulated confirmation arrives.
    function tick() {
      const now = performance.now();
      const elapsed = now - previous;
      previous = now;
      const end = milestones.find(at => at > pos);
      const rate = pos < due ? due / (fast ? 2400 : duration * 1000) :
        pos < confirmed ? (confirmed - due) / 1300 : (refreshed - confirmed) / 2200;
      pos = motion.matches ? end : Math.min(end, pos + rate * elapsed);
      if (pos === refreshed) running = false;
      render();
      schedule();
    }
    function schedule() {
      if (!visible || document.hidden || !running) return;
      // Reduced motion uses four stills, with no spinning hand, scrubbing
      // motion or rapidly changing digits between them.
      if (motion.matches) timeout = setTimeout(tick, pos < due ? 2400 : pos < confirmed ? 1300 : 2200);
      else if (fast) frame = requestAnimationFrame(tick);
      else timeout = setTimeout(tick, 1000);
    }
    function resume() {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      controls();
      previous = performance.now();
      schedule();
    }
    function move(next, play = false) {
      fast = true;
      running = play;
      pos = next;
      render();
      resume();
    }
    function pause() {
      if (!running) return;
      running = false;
      render();
      resume();
    }
    function playPause() {
      if (pos === refreshed) move(0, true);
      else if (running) pause();
      else {
        running = true;
        resume();
      }
    }
    toggle.addEventListener('click', playPause, {signal});
    buttons.forEach((button, i) => button.addEventListener('click', () => move(stops[i]), {signal}));
    // Touch ranges can emit input before the browser recognises a vertical
    // scroll. Only announce a seek on a tap or an intentional horizontal drag.
    let touch;
    range.addEventListener('pointerdown', event => {
      if (!event.isPrimary) return;
      if (event.pointerType === 'touch') {
        touch = {id: event.pointerId, x: event.clientX, y: event.clientY, pos, running, fast};
      }
      pause();
    }, {signal});
    range.addEventListener('pointermove', event => {
      if (event.pointerId !== touch?.id || touch.horizontal) return;
      const dx = Math.abs(event.clientX - touch.x);
      touch.horizontal = dx > 5 && dx > Math.abs(event.clientY - touch.y);
    }, {signal});
    range.addEventListener('pointerup', event => {
      if (event.pointerId !== touch?.id) return;
      touch = null;
      if (range.valueAsNumber !== Math.round(pos)) move(range.valueAsNumber);
    }, {signal});
    range.addEventListener('pointercancel', event => {
      if (event.pointerId !== touch?.id) return;
      ({pos, running, fast} = touch);
      touch = null;
      render();
      resume();
    }, {signal});
    range.addEventListener('focus', pause, {signal});
    range.addEventListener('input', () => {
      if (!touch || touch.horizontal) move(range.valueAsNumber);
    }, {signal});
    range.addEventListener('keydown', event => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === ' ') {
        event.preventDefault();
        if (!event.repeat) playPause();
      } else if (event.key === 'PageUp' || event.key === 'PageDown') {
        event.preventDefault();
        move(event.key === 'PageUp' ? milestones.find(t => t > pos) ?? refreshed :
          milestones.findLast(t => t < pos) ?? 0);
      } else if (/^(Home|End|Arrow)/.test(event.key)) pause();
    }, {signal});
    const observer = new IntersectionObserver(entries => {
      if (signal.aborted) return;
      visible = entries.at(-1).isIntersecting;
      resume();
    });
    setLanguage(language);
    observer.observe(root);
    document.addEventListener('visibilitychange', resume, {signal});
    motion.addEventListener('change', () => {
      if (motion.matches) {
        fast = true;
        pause();
      }
      resume();
    }, {signal});
    return {
      setLanguage, simulate: () => move(0, true),
      destroy() {
        listeners.abort();
        cancelAnimationFrame(frame);
        clearTimeout(timeout);
        observer.disconnect();
      },
    };
  }

  window.QWReset = {
    initialize(element, lang) {
      demo?.destroy();
      demo = create(element, lang);
    },
    setLanguage(lang) { demo?.setLanguage(lang); },
    simulate() { demo?.simulate(); },
  };
})();
