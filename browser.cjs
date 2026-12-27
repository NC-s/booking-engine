const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { chromium } = require('playwright')

const cases = [
  { width: 1320, lang: 'en' },
  { width: 390, lang: 'zh-Hant' },
  { width: 320, lang: 'en' }
]

async function checkLayout(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(overflow <= 1, `Unexpected horizontal overflow of ${overflow}px`)
}

async function checkHandover(page) {
  // One confirmed reservation, even after a retry with the original key.
  assert.equal(await page.locator('.ledger .accept').count(), 1)
  assert.equal(await page.locator('.ledger .reject').count(), 2)
  await page.click('#replay')
  assert.match(await page.innerText('#receipt'), /Same receipt|收據相同/)

  // The next guest receives a timed offer only after staff cancel the booking.
  await page.click('#queueLost')
  await checkLayout(page)
  assert.equal(await page.locator('#pending time').count(), 0)
  await page.click('#staffCancel')
  await page.click('#proceed')
  await checkLayout(page)
  assert.equal(await page.locator('#pending time').count(), 1)
  await page.click('#reviewHold')
  await page.click('#book')
  await page.waitForSelector('.success')
  assert.match(await page.innerText('.success'), /Alex Chan/)
  assert.match(await page.innerText('[data-cell="9,14"]'), /Alex Chan/)
  assert.equal(await page.locator('#pending time').count(), 0)
  await checkLayout(page)

  await page.click('#showAudit')
  assert.match(await page.innerText('#auditPanel'), /Offered|輪候成功/)
  await page.click('#showSchema')
  const model = await page.locator('#schemaPanel .trail .entity code').allTextContents()
  assert.match(model[0], /guest_id \+ request_key/)
  assert.match(model[1], /guest_id, request_key/)
  assert.match(await page.innerText('#schemaPanel'), /Two guests|兩位顧客/)
  await checkLayout(page)
  await page.click('#showConflict')
}

async function checkRollback(page) {
  await page.click('#reset')
  await page.click('#proceed')
  await page.selectOption('#guests', '8')
  await page.selectOption('#order', 'guest')
  await page.check('#inject')
  await page.click('#race')
  assert.equal(await page.locator('.ledger .undo').count(), 1)
  assert.equal(await page.locator('.ledger .accept').count(), 1)
  assert.equal(await page.locator('.ledger .reject').count(), 6)
  assert.match(await page.innerText('#guest .note'), /rolled back|已回滾/)
  await checkLayout(page)
}

async function runCase(browser, file, { width, lang }) {
  const page = await browser.newPage({
    viewport: { width, height: 890 },
    reducedMotion: 'reduce',
    offline: true
  })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (/^https?:/.test(request.url())) errors.push('Unexpected network dependency ' + request.url())
  })
  try {
    const url = pathToFileURL(file)
    url.searchParams.set('lang', lang)
    url.hash = 'conflict'
    await page.goto(url.href)
    await checkLayout(page)
    const sample = lang === 'en' ? /Sample week/ : /示範週/
    assert.match(await page.innerText('#guest'), sample)
    assert.match(await page.innerText('#timezone'), sample)
    assert.match(await page.innerText('#slotLabel'), /Sample slot|示範時段/)
    await checkHandover(page)
    await checkRollback(page)

    await page.click('#lang')
    const nextLang = lang === 'en' ? 'zh-Hant' : 'en'
    assert.equal(await page.getAttribute('html', 'lang'), nextLang)
    assert.match(await page.innerText('#timezone'), nextLang === 'en' ? /Sample week/ : /示範週/)
    assert.equal(await page.getAttribute('#film', 'href'),
      'https://nc-s.github.io/booking-engine/film.html?lang=' + nextLang)
    assert.equal(await page.locator('.ledger li').count(), 8)
    await checkLayout(page)
    assert.deepEqual(errors, [])
    console.log('PASS', path.basename(file), width, lang)
  } finally {
    await page.close()
  }
}

async function verifyBrowser(files) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    args: ['--disable-dev-shm-usage']
  })
  try {
    console.log('Chromium', browser.version(), 'Playwright', require('playwright/package.json').version)
    for (const file of files) await Promise.all(cases.map(view => runCase(browser, file, view)))
  } finally {
    await browser.close()
  }
}

if (require.main === module) verifyBrowser([path.resolve(process.argv[2] || 'index.html')])
module.exports = verifyBrowser
