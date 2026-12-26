// Inline the runtime allowlist in the same order as the modular development page.
const fs = require('node:fs')
const path = require('node:path')
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8')

function script(file) {
  const contents = read(file).replace(/<\/script/ig, '<\\/script')
  return `<script>\n${contents}\n</script>`
}

function build() {
  const files = ['engine.js', 'calendar.js', 'main.js']
  const runtime = []
  const html = read('index.html')
    .replace(/<script src="\.\/language\.js\?v=\d+"><\/script>/, () => script('language.js'))
    .replace(/<link rel="stylesheet" href="style\.css\?v=\d+">/, () => `<style>\n${read('style.css')}\n</style>`)
    .replace(/<script defer src="([\w.-]+\.js)\?v=\d+"><\/script>\s*/g, (_, file) => {
      if (files[runtime.length] !== file) throw Error('Unexpected script or order: ' + file)
      runtime.push(script(file))
      return ''
    })
    .replace('</body>', () => runtime.join('\n') + '\n</body>')
    .replaceAll(/"(sun|studio)\.svg"/g, (_, stem) => {
      const data = Buffer.from(read(stem + '.svg')).toString('base64')
      return `"data:image/svg+xml;base64,${data}"`
    })

  if (runtime.length !== files.length || /<script[^>]+src=|<link rel="stylesheet"/.test(html)) {
    throw Error('Incomplete page or unexpected external dependency')
  }
  return html
}

if (require.main === module) process.stdout.write(build())
module.exports = build
