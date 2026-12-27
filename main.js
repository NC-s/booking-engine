(() => {
  'use strict';

  // The engine owns the shared calendar. Only transient view state lives here.
  const {
    createEngine,
    branches,
    days,
    opening,
    closing
  } = Sunroom;
  const db = createEngine();
  const $ = id => document.getElementById(id);
  const time = n => String(n).padStart(2, '0') + ':00';
  const num = d => d + 7;
  const people = Sunroom.guests;
  const first = owner => people[owner].split(' ')[0];
  let replays = 0;
  let zh = window.NCSLang?.zh ?? new URLSearchParams(location.search).get('lang')?.startsWith('zh') ?? false;
  const tr = (en, tc) => zh ? tc : en;
  const branchName = b => tr(branches[b].name, ['上環', '灣仔', '大坑'][b]);
  const weekday = d => tr(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d % 7], '週' + '一二三四五六日'[d % 7]);
  const dayLabel = d => tr(weekday(d) + ' ' + num(d) + ' Dec', '12 月 ' + num(d) + ' 日（' + weekday(d) + '）');
  const describe = s => branchName(s.branch) + ' / ' + dayLabel(s.day) + ' ' + time(s.hour);
  const kind = k => tr(k, {
    Portrait: '人像',
    Product: '產品',
    Editorial: '雜誌',
    Lookbook: '造型',
    Guest: '網上預約',
    'Walk-in': '即場預約'
  }[k]);

  // A draft is a snapshot. It can become stale before a guest confirms.
  let owner, branch, day, draft, editing, notes;
  let events, expanded, race;
  const current = () => db.current(owner);
  const aria = (id, title) => $(id).setAttribute('aria-label', title);
  const slotOf = key => db.read(...key.split('/').map(Number));
  const isMine = (s, id = owner) => s?.hold?.owner === id;
  const available = s => !s.booking && (!s.hold || isMine(s));
  const stamp = until => {
    const n = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    return '0' + Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
  };
  const countdown = s => '<time data-until="' + s.hold.until + '">' + stamp(s.hold.until) + '</time>';
  let moving = null,
    dragging = null;
  const renderCalendar = createCalendar({
    db,
    tr,
    time,
    branchName,
    dayLabel,
    weekday,
    num,
    first,
    describe,
    kind,
    stamp
  });

  // Consume hold and waitlist changes before drawing either panel.
  function handleUpdates() {
    const labels = {
      offered: ['Waitlist offer', '輪候成功'],
      held: ['Held', '已暫留'],
      expired: ['Hold expired', '暫留到期'],
      joined: ['Waitlisted', '加入候補'],
      released: ['Hold released', '暫留已釋出'],
      left: ['Left waitlist', '退出候補']
    };
    for (const u of db.drain()) {
      const [en, tc] = labels[u.event];
      log(en, tc, () => people[u.id] + ' / ' + describe(u.slot) + (['held', 'offered'].includes(u.event) ? tr(' · 60 seconds', ' · 60 秒') : ''), u.event === 'expired');
      if (u.id === owner && u.event === 'expired') notes = {
        expired: true
      };
      if (u.id === owner && u.event === 'offered') notes = null;
    }
    if (draft) {
      const fresh = slotOf(draft.key);
      if (fresh.version !== draft.version) draft = available(fresh) && (!draft.hold || fresh.hold || !notes?.expired) ? fresh : null;
    }
  }

  function tick() {
    if (db.expire()) {
      const focus = document.activeElement?.dataset?.cell;
      render();
      if (focus) $('week').querySelector('[data-cell="' + focus + '"]')?.focus({ preventScroll: true });
      return;
    }
    document.querySelectorAll('[data-until]').forEach(el => {
      const display = stamp(+el.dataset.until);
      if (el.textContent !== display) el.textContent = display;
    });
  }
  let ticker = null;

  function updateClock() {
    const running = ['guest', 'robin'].some(id => isMine(db.pending(id), id));
    if (running && !ticker) ticker = setInterval(tick, 250);
    else if (!running && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  }

  function join(s, id = owner) {
    const ok = db.request(s, id, true);
    if (!ok) log('Changed', '已變更', () => tr('That place is no longer available.', '該時段的候補情況已變更。'), true);
    else if (id === owner) notes = null;
    render();
  }

  function occupied(s, staff = false) {
    const person = s.booking?.name || people[s.hold.owner],
      me = db.pending(owner);
    const q = s.waiting,
      already = me?.key === s.key;
    const joinable = (s.booking || s.hold).owner !== owner && !me;
    let text = '<p>' + describe(s) + ' HKT<br>' + person + ' · ' + (s.booking ? kind(s.booking.kind) : tr('Held ', '暫留 ') + countdown(s)) + '</p>';
    if (q.length) text += '<p>' + tr('Waitlist', '候補名單') + ' · ' + q.map(first).join(' → ') + '</p>';
    if (joinable) text += '<p>' + tr('When the time opens, the next guest has 60 seconds to confirm. Any existing booking stays in place until then.', '時段釋出後，下一位候補顧客有 60 秒確認，原有預約在確認前不受影響。') + '</p>';
    if (me && !already) text += '<p>' + tr('Release your hold or leave your waitlist before joining another.', '請先放棄暫留或退出原有候補名單。') + '</p>';
    if (staff && s.booking) text += '<div class="staffOps"><button id="moveFrom">' + tr('Move booking', '更改時段') + '</button><button class="danger" id="releaseFrom">' + tr('Cancel booking', '取消預約') + '</button></div>';
    const myTurn = isMine(s);
    let label = '';
    let handleAction;
    if (joinable) {
      label = tr('Join waitlist · ', '加入候補 · ') + first(owner);
      handleAction = () => join(s);
    } else if (already) {
      label = myTurn ? tr('Review hold', '查看暫留') : tr('Leave waitlist', '退出候補');
      handleAction = () => {
        db.expire();
        const active = db.pending(owner);
        // A hold may have changed while the confirmation dialog was open.
        if (active?.key !== s.key || active.version !== s.version || isMine(active) !== myTurn) {
          render();
          return;
        }
        if (myTurn) showHold(active);
        else {
          db.withdraw(owner);
          render();
        }
      };
    }
    dialog(tr('Studio time', '攝影室時段'), text, label, handleAction);
    if (staff && s.booking) {
      $('moveFrom').onclick = () => {
        $('modal').close();
        moving = s;
        render();
        $('week').querySelector('[data-cell="' + s.day + ',' + s.hour + '"]')?.focus({ preventScroll: true });
      };
      $('releaseFrom').onclick = () => {
        $('modal').close();
        details(s);
      };
    }
  }

  function showHold(s) {
    if (db.expire()) {
      render();
      return;
    }
    if (!s || !isMine(s)) return;
    changeView(s.branch, s.day, s.hour);
    $('book')?.focus({ preventScroll: true });
    $('book')?.scrollIntoView({ block: 'nearest' });
  }

  function moveTo(s, target) {
    moving = null;
    if (s.key === target.key) {
      render();
      return;
    }
    const full = s.booking.name;
    if (!db.move(s, target)) {
      log('Move blocked', '改期失敗', () => full + ' / ' + describe(target), true);
      render();
      dialog(tr('Time unavailable', '未能更改時段'), '<p>' + tr('That time is booked or held. The original booking is unchanged.', '該時段已被預約或暫留，原來的預約維持不變。') + '</p>');
      return;
    }
    log('Moved', '已改期', () => full + ' / ' + describe(s) + ' → ' + describe(target));
    if (s.booking.owner === owner) {
      existing();
    } else {
      notes = null;
      render();
    }
    $('week').querySelector('[data-cell="' + target.day + ',' + target.hour + '"]')?.focus({ preventScroll: true });
  }

  // Drag and keyboard interactions share the same staff move operation.
  function restoreDrag() {
    dragging = null;
    $('week').classList.remove('dragging');
    $('week').querySelectorAll('.destination,.origin').forEach(el => el.classList.remove('destination', 'origin'));
  }
  const targetCell = e => e.target.closest('[data-cell]');
  const fromButton = button => db.read(branch, ...button.dataset.cell.split(',').map(Number));
  $('week').addEventListener('dragstart', e => {
    const button = targetCell(e);
    if (!button || !fromButton(button).booking) {
      e.preventDefault();
      return;
    }
    dragging = fromButton(button);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'Sunroom');
    button.classList.add('origin');
    $('week').classList.add('dragging');
  });
  $('week').addEventListener('dragover', e => {
    const button = targetCell(e);
    if (!dragging || !button) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const old = $('week').querySelector('.destination');
    if (old !== button) {
      old?.classList.remove('destination');
      button.classList.add('destination');
    }
  });
  $('week').addEventListener('dragleave', e => {
    if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget)) $('week').querySelector('.destination')?.classList.remove('destination');
  });
  $('week').addEventListener('drop', e => {
    const button = targetCell(e);
    if (!dragging || !button) return;
    e.preventDefault();
    const from = dragging;
    restoreDrag();
    moveTo(from, fromButton(button));
  });
  document.addEventListener('dragend', restoreDrag);
  document.addEventListener('keydown', e => {
    if (moving && e.key === 'Escape' && !$('modal').open) {
      const active = targetCell(e)?.dataset.cell;
      moving = null;
      render();
      if (active) $('week').querySelector('[data-cell="' + active + '"]')?.focus({ preventScroll: true });
    }
  });
  document.addEventListener('visibilitychange', tick);
  $('week').addEventListener('keydown', e => {
    const delta = {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0]
    }[e.key];
    const active = targetCell(e);
    if (!active || !delta || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const slot = fromButton(active),
      dayStep = slot.day + delta[0],
      hourStep = slot.hour + delta[1];
    const button = $('week').querySelector('[data-cell="' + dayStep + ',' + hourStep + '"]');
    if (button) {
      button.focus({ preventScroll: true });
      button.scrollIntoView({
        inline: 'center',
        block: 'nearest'
      });
    }
  });

  // Switching language preserves pending offers, request IDs and receipts.
  function language() {
    document.documentElement.lang = tr('en', 'zh-Hant');
    document.title = tr('Sunroom · Booking Engine · NC-s', 'Sunroom · 預約系統 · NC-s');
    const labels = {
      brandTitle: tr('Booking Engine', '預約系統'),
      projectLabel: tr('Projects', '作品'),
      sim: tr('Local simulation', '本機模擬'),
      guestLabel: tr('Guest booking', '顧客預約'),
      staffLabel: tr('Staff calendar', '員工日曆'),
      timezone: tr('Sample week · HKT', '示範週 · 香港時間'),
      studioLabel: tr('Private studio rental', '私人攝影室租用'),
      duration: tr('60 minutes', '60 分鐘'),
      lang: tr('繁中', 'EN'),
      helpLabel: tr('How it works', '使用說明'),
      resetLabel: tr('Reset', '重設'),
      logLabel: tr('Activity log', '操作紀錄'),
      showConflict: tr('Conflict test', '搶位測試'),
      showAudit: tr('Audit log', '審計紀錄'),
      showSchema: tr('Data model', '資料模型'),
      injectText: tr('Fail first write', '首筆回滾')
    };
    for (const [id, value] of Object.entries(labels)) $(id).textContent = value;
    $('fiction').textContent = tr('Fictional guests and bookings · Hong Kong time', '顧客及預約均為虛構 · 香港時間');
    $('film').textContent = tr('Watch walkthrough ↗', '觀看示範影片 ↗');
    $('film').href = 'https://nc-s.github.io/booking-engine/film.html?lang=' + document.documentElement.lang;
    const back = document.querySelector('.projects');
    back.href = 'https://nc-s.github.io/?lang=' + document.documentElement.lang + '#projects';
    back.title = tr('Back to NC-s projects', '返回 NC-s 作品集');
    back.setAttribute('aria-label', back.title);
    $('lang').lang = tr('zh-Hant', 'en');
    aria('lang', tr('切換至繁體中文', 'Switch to English'));
    aria('location', tr('Guest branch', '顧客分店'));
    aria('office', tr('Staff branch', '員工分店'));
    aria('clients', tr('Switch guest', '切換顧客'));
    aria('help', labels.helpLabel);
    aria('reset', labels.resetLabel);
    aria('order', tr('Whose request arrives first?', '誰的預約會先處理？'));
    aria('modePicker', tr('Booking tools', '預約工具'));
    aria('guests', tr('Number of guests', '顧客人數'));
    for (const item of $('guests').options) item.textContent = item.value + tr(' guests', ' 位顧客');
    $('inject').title = tr('Roll back the first request just before it commits.', '模擬首筆請求在提交前失敗並回滾。');
    refreshOrder();
    document.querySelector('#hero img').alt = tr('An orange sofa and studio lights in front of the Hong Kong skyline', '攝影室裡的橙色梳化、燈具和窗外的香港天際線');
    for (const id of ['location', 'office']) {
      $(id).innerHTML = branches.map((b, i) => '<option value="' + i + '">' + branchName(i) + '</option>').join('');
      $(id).onchange = () => changeView(+$(id).value, day);
    }
  }

  $('lang').onclick = () => {
    zh = !zh;
    window.NCSLang?.set(zh);
    language();
    render();
    $('announce').textContent = tr('English selected.', '已切換至繁體中文。');
  };

  function log(en, tc, text, warn = false) {
    events.unshift({
      en,
      tc,
      text,
      warn
    });
    $('announce').textContent = tr(en, tc) + ' · ' + text();
  }

  function drawLog() {
    const visible = events.slice(0, expanded ? events.length : 3);
    $('log').innerHTML = visible.map((event, index) => {
      const number = String(events.length - index).padStart(2, '0');
      return `<li class="${event.warn ? 'warn' : ''}">
        <span>#${number}</span><b>${tr(event.en, event.tc)}</b><div>${event.text()}</div>
      </li>`;
    }).join('');
    $('more').hidden = events.length <= 3;
    $('more').textContent = expanded ? tr('Show latest', '顯示最近紀錄') : tr('Show all', '顯示全部') + ' (' + events.length + ')';
  }

  $('more').onclick = () => {
    expanded = !expanded;
    drawLog();
  };

  function reset() {
    moving = null;
    dragging = null;
    db.reset();
    owner = 'guest';
    branch = 0;
    day = 9;
    draft = db.read(branch, day, 14);
    editing = false;
    notes = null;
    race = null;
    events = [];
    expanded = false;
    $('guests').value = '2';
    $('inject').checked = false;
    refreshOrder();
    $('order').value = 'robin';
    replays = 0;
    log('Ready', '準備就緒', () => tr('Three fictional studios share one calendar. No real reservations or payments.', '三間虛構攝影室共用同一套日曆。所有預約及付款均為模擬。'));
    render();
  }

  function dialog(title, body, label, fn) {
    $('modalTitle').textContent = title;
    $('modalContent').innerHTML = body;
    $('back').textContent = fn ? tr('Go back', '返回') : tr('Close', '關閉');
    $('proceed').hidden = !fn;
    $('proceed').textContent = label || '';
    $('proceed').onclick = () => {
      $('modal').close();
      if (fn) fn();
    };
    $('modal').showModal();
  }

  $('back').onclick = () => $('modal').close();
  $('help').onclick=()=>dialog(tr('How it works','使用說明'),tr(
    '<p>This local simulation uses fictional guests, studios and reservations for 7–27 December 2026, Hong Kong time (UTC+8). All changes stay in this tab.</p>'+
    '<p><b>Switch guests.</b> Alex and Robin can each hold one booking. Select a studio, date and time to book or reschedule. Their bookings also appear in the staff calendar.</p>'+
    '<p><b>Test a conflict.</b> Choose an open time and who goes first. Up to eight guests read the same slot version. The first valid write wins. Select Fail first write to restore the previous state just before commit, then let the next guest try. Resend the winning request to reuse its receipt. Open Audit log for a history of the requests.</p>'+
    '<p><b>Hold or wait.</b> Hold an open time for 60 seconds or select a booked time to join its waitlist. Each guest can have one pending request. When the slot opens, the first in line gets 60 seconds to book it before it passes to the next person. Check the guest tabs for offers.</p>'+
    '<p><b>Manage the calendar.</b> Drag a reservation to an open time, or select it and choose Move booking, then pick a time. Use arrow keys to navigate, Enter to select or Esc to stop moving. On phones, swipe the calendar sideways. Reset or reload to start over.</p>',
    '<p>這是本機模擬，顧客、攝影室及預約均為虛構。示範日期為 2026 年 12 月 7 至 27 日，使用香港時間（UTC+8）。所有變更只限本分頁。</p>'+
    '<p><b>切換顧客。</b>Alex 和 Robin 各可持有一個預約。選擇分店、日期和時段，即可預約或改期，員工日曆會同步更新。</p>'+
    '<p><b>模擬搶位。</b>選擇空檔和處理次序。最多八人同時讀取一個空檔，只有首筆成功寫入的預約會生效。勾選「首筆回滾」，模擬首筆預約在提交前失敗，自動還原資料，再交給下一位顧客。重送成功的請求可沿用原有收據。在「審計紀錄」可查看處理過程。</p>'+
    '<p><b>暫留及候補。</b>顧客可暫留空檔 60 秒，或點選已被預約的時段加入候補。每位顧客只可有一個暫留或候補時段。時段一旦釋出，首位候補顧客可於 60 秒內確認，逾時再輪到下一位。切換顧客可查看候補結果。</p>'+
    '<p><b>管理日曆。</b>拖動預約至空檔，或點選預約並按「更改時段」，再選空檔。用方向鍵移動、Enter 選取、Esc 中止操作。手機版日曆可左右滑動。按「重設」或重新載入即可復原。</p>'));
  $('reset').onclick=()=>dialog(tr('Reset the simulation?','重設模擬？'),tr('<p>Restore the sample bookings and clear guest changes, request receipts and both logs.</p>', '<p>還原範例預約，清除所有顧客的變更、請求收據及兩份紀錄。</p>'), tr('Reset','重設'),reset);

  function changeView(b, d, h = null) {
    if (d < 0 || d >= days) return;
    moving = null;
    branch = b;
    day = d;
    editing = !!current();
    draft = h === null ? null : db.read(b, d, h);
    notes = null;
    render();
  }

  function existing() {
    const s = current();
    if (s) {
      branch = s.branch;
      day = s.day;
    }
    editing = false;
    draft = null;
    notes = null;
    render();
  }

  function changeOwner(next) {
    if (next === owner || !people[next]) return;
    moving = null;
    owner = next;
    $('order').value = owner === 'guest' ? 'robin' : 'guest';
    const task = db.pending(owner);
    if (isMine(task)) {
      showHold(task);
      return;
    }
    if (current()) {
      existing();
      return;
    }
    if (draft && !available(draft)) draft = null;
    notes = null;
    editing = false;
    render();
  }

  function cancel(s) {
    if (!db.cancel(s).ok) {
      log('Changed', '已變更', () => tr('The reservation has already changed.', '預約已變更。'), true);
      render();
      return;
    }
    log('Cancelled', '已取消', () => s.booking.name + ' / ' + describe(s));
    if (s.booking.owner === owner) {
      editing = false;
      branch = s.branch;
      day = s.day;
      draft = db.read(branch, day, s.hour);
      if (!available(draft)) draft = null;
      notes = {
        canceled: true,
        offered: !draft
      };
    } else notes = null;
    render();
    if (isMine(db.pending(owner))) {
      const next = $('reviewHold') || $('book');
      next?.focus({ preventScroll: true });
      $('pending').scrollIntoView({ block: 'nearest' });
    }
  }

  function details(s) {
    const r = s.booking,
      own = owner === r.owner;
    const question = own
      ? tr('Cancel your booking?', '取消你的預約？')
      : tr('Cancel booking for ' + r.name + '?', '取消 ' + r.name + ' 的預約？');
    const action = own ? tr('Cancel booking', '取消預約') : tr('Release slot', '釋出時段');
    const hint = tr('If someone is waiting, they will have 60 seconds to take this time.',
      '如有顧客輪候，首位候補顧客將有 60 秒確認時段。');
    dialog(question,
      `<p>${branches[s.branch].studio} · ${branchName(s.branch)}</p>
       <p>${dayLabel(s.day)} ${time(s.hour)} – ${time(s.hour + 1)} HKT</p>
       <p>${hint}</p>`,
      action, () => cancel(s));
  }

  function record(a) {
    const {
      owner: id,
      draft: slot,
      old,
      result
    } = a;
    if (result.ok) {
      const text = () => people[id] + ' / ' + (old ? describe(old) + ' → ' : '') + describe(slot);
      if (old) log('Rescheduled', '已改期', text);
      else log('Confirmed', '已確認', text);
    } else if (result.reason === 'rollback') {
      log('Rollback', '已回滾', () => people[id] + ' / ' + describe(slot) + ' · ' + tr('No change committed.', '未提交變更。'), true);
    } else log('Conflict', '時段衝突', () => people[id] + ' / ' + describe(slot) + ' · ' + tr('Already taken. No duplicate booking created.', '時段已被預約，沒有重複訂位。'), true);
  }

  // An ordinary guest submission and a reproducible race share one write path.
  function submit(test, showResult = true) {
    if (db.expire()) {
      render();
      return;
    }
    if (!draft || test && draft.hold) return;
    moving = null;
    const old = current(),
      item = draft;
    let result;
    if (test) {
      const attempts = db.compete(item, $('order').value, Number($('guests').value), $('inject').checked);
      if (attempts) {
        race = attempts;
        replays = 0;
        attempts.forEach(record);
        result = attempts.find(a => a.owner === owner).result;
      }
    } else {
      result = db.reserve(item, owner, old);
      record({
        owner,
        draft: item,
        result,
        old
      });
    }
    if (result?.ok) existing();
    else {
      draft = null;
      notes = {
        hour: item.hour,
        kept: !!old,
        rolledBack: result?.reason === 'rollback'
      };
      render();
    }
    if (test && race && showResult) {
      $('outcome').focus({ preventScroll: true });
      if (document.querySelector('.console').getBoundingClientRect().top < 0) document.querySelector('.console').scrollIntoView({ block: 'start' });
    }
  }

  // Keep the race reproducible. When guests rerun it without a new selection,
  // use the first open time following the previous experiment.
  function nextOpening(s) {
    const slotsPerDay = closing - opening;
    for (let n = 1; n <= days * slotsPerDay; n++) {
      const i = (s.day * slotsPerDay + s.hour - opening + n) % (days * slotsPerDay);
      const slot = db.read(s.branch, Math.floor(i / slotsPerDay), i % slotsPerDay + opening);
      if (!slot.booking && !slot.hold) return slot;
    }
    return null;
  }

  function target() {
    if (draft) return draft.hold ? null : draft;
    if (!race) return null;
    const prev = race[0].draft;
    return nextOpening({
      branch,
      day,
      hour: prev.hour
    });
  }

  function runTest(showResult = true) {
    const slot = target();
    if (!slot) return;
    if (!draft) {
      day = slot.day;
      branch = slot.branch;
      draft = slot;
      notes = null;
    }
    submit(true, showResult);
  }

  function refreshOrder() {
    const selected = $('order').value;
    const ids = Object.keys(people).slice(0, Number($('guests').value));
    $('order').replaceChildren(...ids.map(id => new Option(first(id) + tr(' first', ' 優先'), id)));
    $('order').value = ids.includes(selected) ? selected : 'robin';
  }

  $('guests').onchange = refreshOrder;
  $('race').onclick = () => runTest();

  // Replay the exact request, including its stale version, rather than looking up
  // availability again. A replay must never produce a new calendar entry.
  function repeatWinner(winner) {
    const {
      requestId
    } = winner.result;
    const reply = db.reserve(winner.draft, winner.owner, winner.old, {
      requestId
    });
    if (!reply.replayed) return;
    replays++;
    log('Replayed', '已重送', () => requestId + ' / ' + people[winner.owner] + ' · ' + tr('Same receipt, no new write.', '沿用原有收據，沒有再次寫入。'));
    historyView();
    drawLog();
    $('replay').focus({ preventScroll: true });
  }

  function historyView() {
    const box = $('outcome');
    box.hidden = !race;
    if (!race) {
      box.replaceChildren();
      return;
    }
    const winner = race.find(a => a.result.ok);
    const other = race.find(a => !a.result.ok && ['guest', 'robin'].includes(a.owner));
    const slot = slotOf(winner.draft.key);
    const same = winner.result.slot.version === slot.version;
    const v = winner.draft.version;
    const won = first(winner.owner),
      lost = first(other.owner);
    const rollback = race[0].result.reason === 'rollback';
    const failed = race.length - 1 - Number(rollback);
    const summary = tr('1 confirmed', '1 筆確認') + (failed ? ' · ' + failed + tr(' blocked', ' 筆衝突') : '') + (rollback ? tr(' · 1 rollback', ' · 1 筆回滾') : '');
    const countLabel = race.length === 2 ? 'Both' : 'All ' + race.length;
    const common = tr(countLabel + ' guests read the same free slot at v' + v + '.', race.length + ' 位顧客均讀取了版本 v' + v + ' 的同一空檔。');
    const detail = rollback ? tr(first(race[0].owner) + '’s write failed before commit. The slot and any prior booking were restored. ', first(race[0].owner) + ' 在提交前寫入失敗，時段及原有預約已復原。') : '';
    let explanation = detail;
    explanation += winner.old
      ? tr(won + ' moved from ' + describe(winner.old) + '. ', won + ' 從 ' + describe(winner.old) + ' 改期。')
      : tr(won + ' booked the slot. ', won + ' 成功預約。');
    if (failed) {
      explanation += tr('Requests with the old version could no longer claim it.', '舊版本的申請無法再預約此時段。');
    }
    if (other.old) {
      explanation += tr(' ' + lost + ' kept the original booking at ', '已保留 ' + lost + ' 的原預約時段 ') + describe(other.old);
    }
    const rows = race.map(a => {
      const ok = a.result.ok,
        undone = a.result.reason === 'rollback';
      const badge = ok ? tr(' confirmed', ' 預約成功') : undone ? tr(' rolled back', ' 已回滾') : tr(' blocked', ' 預約失敗');
      const status = ok ? 'accept' : undone ? 'undo' : 'reject';
      const rev = 'v' + v + (ok ? ' → v' : undone ? ' ↩ v' : ' ≠ v') + a.after;
      return '<li class="' + status + '"><code>' + a.result.requestId + '</code><b>' + first(a.owner) + badge + '</b><code>' + rev + '</code></li>';
    });
    const buttons = ['<button id="replay">' + tr('Resend ', '重送 ') + winner.result.requestId + '</button>'];
    if (same && !db.pending(other.owner)) buttons.push('<button id="queueLost">' + tr('Join waitlist · ', '加入候補 · ') + lost + '</button>');
    if (same) buttons.push('<button id="retry">' + tr('Find another time · ', '另選空檔 · ') + lost + '</button>');
    const receipt = replays
      ? tr(`Replayed ${replays}×. Same receipt, no new write. Current slot version is v${slot.version}.`,
           `已重送 ${replays} 次。收據相同，沒有再次寫入。時段現為 v${slot.version}。`)
      : tr('Resend the winning request to test idempotency.', '重送成功的請求，測試冪等性。');
    box.innerHTML = `<div class="report">
      <div class="reading">
        <span>${describe(winner.draft)}</span>
        <h3>${summary}</h3><p>${common} ${explanation}</p>
      </div>
      <ol class="ledger">${rows.join('')}</ol>
    </div>
    <div class="raceTools"><p id="receipt">${receipt}</p>${buttons.join('')}</div>`;
    $('replay').onclick = () => repeatWinner(winner);
    if ($('queueLost')) $('queueLost').onclick = () => {
      join(slot, other.owner);
      if (owner !== other.owner) changeOwner(other.owner);
      $('withdraw')?.focus({ preventScroll: true });
      $('pending').scrollIntoView({ block: 'nearest' });
    };
    if ($('retry')) $('retry').onclick = () => {
      const free = nextOpening(winner.draft);
      if (free) {
        changeOwner(other.owner);
        changeView(free.branch, free.day, free.hour);
        $('book').focus();
        return;
      }
      dialog(tr('No openings', '沒有空檔'), '<p>' + tr('Please try another studio.', '請選擇其他分店。') + '</p>');
    };
  }

  function scenarioView() {
    const next = target();
    $('race').disabled = !next;
    $('slotLabel').textContent = next ? tr('Sample slot · ', '示範時段 · ') + describe(next) + ' HKT' : tr('Choose a free time', '請選擇空檔');
    let hint = tr('Select an open time in the calendar below.', '請在下方日曆選取可預約的時段。');
    if (draft?.hold) {
      hint = tr('Release your hold to test competing requests.', '請先放棄暫留，再模擬預約衝突。');
    } else if (next) {
      hint = tr('Guests compete for one slot. Choose who writes first.', '多位顧客同時搶位，選擇先處理哪一筆申請。');
    }
    $('hint').textContent = hint;
    $('race').textContent = !draft && next ? tr('Run again', '再試一次') : tr('Run test', '測試搶位');
  }

  // Audit and data model tabs are read-only views of the same engine.
  const auditLabels = {
    confirmed: ['Confirmed', '已預約'],
    moved: ['Moved', '已改期'],
    cancelled: ['Cancelled', '已取消'],
    blocked: ['Conflict', '預約衝突'],
    rollback: ['Rollback', '已回滾'],
    replayed: ['Replay', '沿用收據'],
    mismatch: ['Key rejected', '冪等鍵不符'],
    offered: ['Offered', '輪候成功'],
    held: ['Hold', '已暫留'],
    expired: ['Expired', '已過期'],
    joined: ['Waitlisted', '加入候補'],
    released: ['Released', '釋出時段'],
    left: ['Left queue', '退出候補']
  };
  const timestamp = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Hong_Kong',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

  function auditView() {
    const entries = db.audit().reverse();
    const intro = tr('Newest first. Versions show what each request read and the slot state after processing. Reset clears the log.', '最新紀錄在最上方。版本分別表示請求讀取的版本和處理後的時段版本。重設會清除紀錄。');
    const rows = entries.map(a => {
      const label = tr(...auditLabels[a.event]);
      const category = ['rollback', 'blocked', 'mismatch'].includes(a.event) ? 'warn' : 'ok';
      const actor = a.owner === 'staff' ? tr('Staff', '職員') : first(a.owner);
      const request = a.requestId ? ' · ' + a.requestId : '';
      const prior = a.source ? describe(a.source) + ' → ' : '';
      return `<li>
        <span class="stamp">#${a.sequence} · ${timestamp.format(a.at)} HKT</span>
        <b class="${category}">${label}</b><span>${actor}${request}</span>
        <span class="moment">${prior}${describe(a.slot)}</span>
        <code>v${a.expected} → v${a.actual}</code>
      </li>`;
    });
    $('auditPanel').innerHTML = rows.length
      ? `<p>${intro}</p><ol tabindex="0" aria-label="${tr('Audit events', '審計事件')}">${rows.join('')}</ol>`
      : `<p>${tr('Run a conflict test or book a studio to see the first event.', '試一次搶位測試或預約攝影室，便可看到第一筆紀錄。')}</p>`;
  }

  function schemaView() {
    const entity = (key, title, columns) =>
      '<div class="entity"><strong>' + tr(key,title) + '</strong><code>' + columns + '</code></div>'
    const line = name => '<div class="join"><span>' + name + '</span></div>'
    const cells = [
      entity('Booking','預約','slot_id · PK / FK<br>guest_id · unique'),
      entity('Hold','暫留','slot_id · PK / FK<br>guest_id, expires_at'),
      entity('Waitlist','候補名單','slot_id · FK<br>position, guest_id')
    ]
    $('schemaPanel').innerHTML =
      '<p>' + tr('Conceptual entity relationships. The simulator uses in-memory maps in this tab.', '實體關聯示意圖。模擬器使用目前分頁的記憶體資料。') + '</p>' +
      '<div class="erd"><div class="spine">' + entity('Studio','攝影室','studio_id · PK') +
      line('1 → N') + entity('Slot','時段','slot_id · PK<br>studio_id · FK<br>day, hour, version') +
      '</div><div class="leaves">' + cells.map((card,i) => '<div>' + line(i === 2 ? '1 → N' : '1 → 0..1') + card + '</div>').join('') +
      '</div><div class="trail">' + entity('Request','請求','guest_id + request_key · PK<br>slot_id · FK<br>payload, receipt') +
      line('0..1 → N') + entity('Audit event','審計事件','sequence · PK<br>slot_id · FK<br>guest_id, request_key?<br>event') +
      '</div></div><p>' + tr('Each studio has one slot per date and hour. A slot can have one booking or one hold. Queue positions are unique per slot. Match a saved request by guest_id and request_key together. Two guests can use the same key. A rollback can leave an event without a saved receipt.',
      '每間攝影室按日期和小時分配時段，每個時段最多有一筆預約或暫留。每個候補名次只屬一人。兩位顧客可用相同的請求編號，須同時核對 guest_id 和 request_key 才能找到已保存的請求。回滾後可有審計紀錄而沒有收據。') + '</p>'
  }

  let consoleMode = 'conflict';
  const modes = {
    conflict: ['showConflict', 'scenarioPanel', 'Test a booking conflict', '模擬預約衝突'],
    audit: ['showAudit', 'auditPanel', 'Audit log', '審計紀錄'],
    schema: ['showSchema', 'schemaPanel', 'Entity relationships', '資料關聯圖']
  };

  function panel(mode) {
    consoleMode = Object.hasOwn(modes, mode) ? mode : 'conflict';
    $('scenarioTitle').textContent = tr(...modes[consoleMode].slice(2));
    for (const [key, [button, body]] of Object.entries(modes)) {
      $(button).setAttribute('aria-pressed', String(key === consoleMode));
      $(body).hidden = key !== consoleMode;
    }
    if (consoleMode === 'audit') auditView();
    if (consoleMode === 'schema') schemaView();
  }

  for (const [mode, [button]] of Object.entries(modes)) {
    $(button).onclick = () => {
      panel(mode);
      history.replaceState(history.state, '', '#' + mode);
    };
  }

  function route() {
    const page = location.hash.slice(1);
    panel(page);
    if (page === 'conflict' && !race && draft && !draft.hold) {
      $('guests').value = '3';
      refreshOrder();
      runTest(false);
    }
  }
  window.addEventListener('hashchange', route);

  // One render pass after every gesture keeps both views on the same version.
  function render() {
    for (const id of ['location', 'office']) $(id).value = branch;
    handleUpdates();
    renderCalendar({
      owner,
      branch,
      day,
      draft,
      editing,
      notes,
      moving
    });
    scenarioView();
    historyView();
    drawLog();
    updateClock();
    panel(consoleMode);
    document.querySelectorAll('[data-week]').forEach(el => {
      const n = day + +el.dataset.week * 7;
      el.disabled = n < 0 || n >= days;
      el.title = +el.dataset.week < 0 ? tr('Previous week', '上一週') : tr('Next week', '下一週');
      el.setAttribute('aria-label', el.title);
    });
    document.querySelectorAll('[data-owner]').forEach(el => {
      const id = el.dataset.owner,
        s = db.current(id);
      el.setAttribute('aria-pressed', String(owner === id));
      const task = db.pending(id);
      el.dataset.pending = task ? isMine(task, id) ? 'hold' : 'waiting' : '';
      el.title = people[id] + ' · ' + (s ? describe(s) : tr('No booking', '沒有預約')) + (task ? ' · ' + (isMine(task, id) ? tr('Held', '暫留') : tr('Waitlisted', '候補')) + ' ' + describe(task) : '');
      el.setAttribute('aria-label', el.title);
    });
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const {
      week,
      day: d,
      hour,
      cell,
      owner: next
    } = button.dataset;
    const container = button.closest('.client,.staff');
    let query = '';
    if (next) {
      changeOwner(next);
      return;
    }
    if (week) {
      changeView(branch, day + 7 * Number(week));
      query = '[data-week="' + week + '"]';
    } else if (d) {
      changeView(branch, +d);
      query = '[data-day="' + d + '"]';
    } else if (hour) {
      const selected = db.read(branch, day, +hour);
      if (!available(selected)) {
        occupied(selected);
        return;
      }
      changeView(branch, day, +hour);
      query = '[data-hour="' + hour + '"]';
    } else if (cell) {
      const [n, h] = cell.split(',').map(Number);
      const s = db.read(branch, n, h);
      if (moving) {
        moveTo(moving, s);
        return;
      }
      if (s.booking || s.hold) occupied(s, true);
      else {
        changeView(branch, n, h);
        query = '[data-cell="' + cell + '"]';
      }
    } else if (button.id === 'hold' && draft) {
      db.request(draft, owner);
      notes = null;
      render();
      query = '#book';
    } else if (button.id === 'reviewHold') {
      showHold(db.pending(owner));
    } else if (button.id === 'staffCancel') {
      const pending = db.pending(owner);
      if (pending?.booking) details(pending);
    } else if (button.id === 'withdraw') {
      db.withdraw(owner);
      render();
      query = '#hold';
    } else if (button.id === 'stopMove') {
      moving = null;
      render();
    } else if (button.id === 'book') {
      submit(false);
      query = '#move';
    } else if (button.id === 'move') {
      changeView(branch, day);
      query = '[data-day="' + day + '"]';
    } else if (button.id === 'keep') {
      existing();
      query = '#move';
    } else if (button.id === 'cancel') details(current());
    if (query) container?.querySelector(query)?.focus({ preventScroll: true });
  });
  $('outcome').tabIndex = -1;
  language();
  reset();
  route();
})();
