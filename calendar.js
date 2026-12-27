'use strict'

// Both panels read the same snapshots. All writes and event handling live in main.js.
// The templates below only render engine fixtures, numeric times and translations.
function createCalendar({ db, tr, time, branchName, dayLabel, weekday, num, first, describe, kind, stamp }) {
  const { branches, opening, closing } = Sunroom
  const byId = id => document.getElementById(id)
  const weekControls = `<div class="week">
    <button data-week="-1">‹</button><button data-week="1">›</button>
  </div>`
  const clockIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
  const countdown = slot => `<time data-until="${slot.hold.until}">${stamp(slot.hold.until)}</time>`

  function pendingView(owner, draft) {
    const slot = db.pending(owner)
    const row = byId('pending')
    row.hidden = !slot
    if (!slot) {
      row.replaceChildren()
      return
    }

    const held = slot.hold?.owner === owner
    const position = slot.waiting.indexOf(owner) + 1
    const badge = held
      ? tr('Held for ', '暫留給 ') + first(owner) + ' ' + countdown(slot)
      : tr('Waitlist', '候補') + ' #' + position + ' · ' + first(owner)
    const buttons = []
    if (held && draft?.key !== slot.key) {
      buttons.push(`<button id="reviewHold">${tr('Review', '查看')}</button>`)
    }
    if (slot.booking && !held) {
      buttons.push(`<button id="staffCancel">${tr('Staff · Cancel booking', '職員取消預約')}</button>`)
    }
    const withdraw = held ? tr('Release', '放棄暫留') : tr('Leave', '退出候補')
    buttons.push(`<button id="withdraw">${withdraw}</button>`)
    row.innerHTML = `<div><b>${badge}</b><span>${describe(slot)}</span></div>
      <div class="taskBtns">${buttons.join('')}</div>`
  }

  function message(notes) {
    if (!notes) return ''
    if (notes.expired) {
      return `<div class="note warn">${tr('Hold expired. Select an open time to try again.', '暫留已到期，請重新選取空檔。')}</div>`
    }
    if (notes.offered) {
      return `<div class="note">${tr('Cancelled. The next guest has 60 seconds to confirm.', '預約已取消，下一位候補顧客有 60 秒確認。')}</div>`
    }
    if (notes.canceled) {
      return `<div class="note">${tr('Booking cancelled. This time is available again.', '預約已取消，時段重新開放。')}</div>`
    }
    const reason = notes.rolledBack
      ? tr(' could not be saved. The change was rolled back.', ' 未能儲存，變更已回滾。')
      : tr(' was just taken.', ' 已被預約。')
    const next = notes.rolledBack
      ? tr(' Check the latest availability.', '請查看最新時段。')
      : tr(' Choose another time.', '請選擇其他時段。')
    const kept = notes.kept ? tr(' Your original booking is safe.', '你原本的預約已保留。') : ''
    return `<div class="note warn" role="alert"><b>${time(notes.hour)}${reason}</b>${next}${kept}</div>`
  }

  function confirmation({ booking, day, hour, branch }) {
    const date = tr(dayLabel(day) + ' 2026', '2026 年 ' + dayLabel(day))
    return `<div class="success" role="status">
      <h3><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="m7 12 4 4 6-8"/></svg>
        ${tr('Booking confirmed', '預約已確認')}</h3>
      <p>${date}<br><b>${time(hour)} – ${time(hour + 1)} HKT</b></p>
      <p>${booking.name} / ${branchName(branch)}</p>
    </div>
    <button class="primary" id="move">${tr('Change time or branch', '更改時間或分店')}</button>
    <button class="quiet danger" id="cancel">${tr('Cancel booking', '取消預約')}</button>`
  }

  function guestView({ owner, branch, day, draft, editing, notes }) {
    const booking = db.current(owner)
    byId('studio').textContent = branches[branch].studio
    byId('price').textContent = 'HK$' + branches[branch].price
    byId('hero').dataset.branch = branch
    if (booking && !editing) {
      byId('guest').innerHTML = confirmation(booking)
      return
    }

    const start = day - day % 7
    const dates = []
    const times = []
    let count = 0
    for (let d = start; d < start + 7; d++) {
      dates.push(`<button data-day="${d}" aria-pressed="${d === day}"><small>${weekday(d)}</small>${num(d)}</button>`)
    }
    for (let hour = opening; hour < closing; hour++) {
      const slot = db.read(branch, day, hour)
      const held = slot.hold?.owner === owner
      const booked = slot.booking?.owner === owner
      const open = !slot.booking && (!slot.hold || held)
      if (open) count++
      let label = time(hour)
      if (booked) label += tr(' · Your booking', ' · 你的預約')
      else if (held) label += tr(' · On hold for you', ' · 已為你暫留')
      else if (!open) label += tr(' · Waitlist', ' · 候補')
      const style = held ? 'heldTime' : open ? '' : 'taken'
      const marker = held ? clockIcon : !open && !booked ? '<span>+</span>' : ''
      times.push(`<button aria-label="${label}" title="${label}" class="${style}" ${booked ? 'disabled' : ''}
        data-hour="${hour}" aria-pressed="${draft?.hour === hour}">${time(hour)}${marker}</button>`)
    }

    const selectTime = tr('Select a time', '選擇時段')
    let action = count ? selectTime : tr('Choose another day', '選擇其他日期')
    if (draft) {
      const verb = editing ? tr('Move booking to ', '改期至 ') : draft.hold ? tr('Confirm ', '確認 ') : tr('Book ', '預約 ')
      action = verb + time(draft.hour)
    }
    const previous = editing && booking
      ? `<div class="note">${tr('Current booking', '目前預約')}<br><b>${describe(booking)}</b></div>`
      : ''
    const disabled = draft ? '' : 'disabled'
    const hold = db.pending(owner) ? '' : `<button id="hold" ${disabled}>${clockIcon}${tr('Hold 60s', '暫留 60 秒')}</button>`
    const keep = editing ? `<button class="quiet" id="keep">${tr('Keep current booking', '保留目前預約')}</button>` : ''
    byId('guest').innerHTML = `${previous}
      <div class="row">${tr('Sample week · Dec 2026', '示範週 · 2026 年 12 月')}${weekControls}</div>
      <div class="days">${dates.join('')}</div>
      <div>
        <div class="row">${selectTime}<small>${count}${tr(' available', ' 個空檔')}</small></div>
        <div class="slots">${times.join('')}</div>
        <p class="queueHint">${tr('Tap a time marked + to join the waitlist.', '點選有 + 的時段加入候補。')}</p>
      </div>
      ${message(notes)}
      <div class="bookBtns">${hold}<button class="primary" id="book" ${disabled}>${action}</button></div>
      ${keep}`
  }

  function staffCell(slot, { draft, moving, owner }) {
    const { booking, hold, waiting, key, day, hour } = slot
    let style = 'free'
    let content = '+'
    let status = tr('Available', '可預約')
    if (booking) {
      style = 'c' + booking.colour
      status = booking.name + ' ' + kind(booking.kind)
      content = `<span>${booking.name}</span><small>${kind(booking.kind)}</small>`
    } else if (hold) {
      style = 'onHold'
      status = tr('Held for ', '暫留給 ') + first(hold.owner)
      content = `<span>${first(hold.owner)}</span><small>${countdown(slot)}</small>`
    } else if (draft?.key === key) {
      style = 'preview'
      const selected = tr('Selected', '已選取')
      status = selected + ' ' + first(owner)
      content = `<span>${selected}</span><small>${first(owner)}</small>`
    }
    if (waiting.length) {
      status += tr(' · Waiting ', ' · 候補 ') + waiting.length
      content += `<i class="qBadge">${waiting.length}</i>`
    }
    const label = describe(slot) + ' / ' + status
    const origin = moving?.key === key ? 'origin ' : ''
    return `<td><button draggable="${!!booking}" data-cell="${day},${hour}" aria-label="${label}"
      title="${label}" class="${origin}${style}">${content}</button></td>`
  }

  function staffView(state) {
    const { branch, day, moving } = state
    const start = day - day % 7
    const dates = Array.from({ length: 7 }, (_, i) => start + i)
    byId('range').textContent = tr(
      num(start) + ' – ' + num(start + 6) + ' Dec 2026',
      '2026 年 12 月 ' + num(start) + '–' + num(start + 6) + ' 日'
    )
    const tip = byId('moveTip')
    tip.className = moving ? 'picking' : ''
    tip.innerHTML = moving
      ? `<b>${moving.booking.name} · ${tr('Choose an open time', '選擇空檔')}</b>
         <button id="stopMove">${tr('Cancel move', '取消改期')}</button>`
      : `<svg viewBox="0 0 24 24" aria-hidden="true">
           <path d="m9 5 3-3 3 3M12 2v20M9 19l3 3 3-3M5 9l-3 3 3 3M2 12h20M19 9l3 3-3 3"/>
         </svg>${tr('Drag a booking to reschedule, or select it to move or cancel.', '拖動預約即可改期，也可點選預約更改時段或取消。')}`

    const columns = dates.map(d => `<th scope="col" class="${d === day ? 'today' : ''}">
      <button data-day="${d}"><small>${weekday(d)}</small>${num(d)}</button></th>`)
    const rows = []
    for (let hour = opening; hour < closing; hour++) {
      const cells = dates.map(d => staffCell(db.read(branch, d, hour), state))
      rows.push(`<tr><th scope="row">${time(hour)}</th>${cells.join('')}</tr>`)
    }
    const week = byId('week')
    week.innerHTML = `<thead><tr><th scope="col">HKT</th>${columns.join('')}</tr></thead><tbody>${rows.join('')}</tbody>`
    const wrap = byId('tablewrap')
    if (wrap.clientWidth < week.offsetWidth) {
      const box = wrap.getBoundingClientRect()
      const cell = week.querySelector('.today').getBoundingClientRect()
      wrap.scrollLeft += cell.x + cell.width / 2 - box.x - box.width / 2
    }
  }

  return function renderCalendar(state) {
    pendingView(state.owner, state.draft)
    guestView(state)
    staffView(state)
  }
}
