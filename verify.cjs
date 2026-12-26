// Run the engine suite first, then exercise both builds in an offline browser.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const build = require('./build.cjs')

async function verify() {
  const tests = fs.readdirSync(__dirname).filter(file => file.endsWith('.test.js'))
  execFileSync(process.execPath, ['--test', ...tests], { cwd: __dirname, stdio: 'inherit' })

  const verifyBrowser = require('./browser.cjs')
  const temp = fs.mkdtempSync(path.join(__dirname, '.verify-'))
  try {
    const output = path.join(temp, 'sunroom.html')
    fs.writeFileSync(output, build())
    await verifyBrowser([path.join(__dirname, 'index.html'), output])
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

verify().catch(error => {
  console.error(error)
  process.exitCode = 1
})
