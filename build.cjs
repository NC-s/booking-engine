// Build a single deployable, offline-safe page from the runtime allowlist.
const fs = require('node:fs')
const read = file => fs.readFileSync(__dirname + '/' + file, 'utf8')
let html = read('index.html')
const inline = file => '<script>\n' + read(file).replace(/<\/script/ig, '<\\/script') + '\n</script>'
html = html.replace('<script src="./language.js?v=2"></script>', () => inline('language.js'))
  .replace('<link rel="stylesheet" href="style.css?v=4">', () => '<style>\n' + read('style.css') + '\n</style>')
  .replace(/<script defer src="(?:engine|main)\.js\?v=4"><\/script>\s*/g, '')
  .replace('</body>', () => inline('engine.js') + '\n' + inline('main.js') + '\n</body>')
  .replaceAll(/"(sun|studio)\.svg"/g, (_, stem) => '"data:image/svg+xml;base64,' + Buffer.from(read(stem + '.svg')).toString('base64') + '"')
if (/<script[^>]+src=|<link rel="stylesheet"/.test(html)) throw Error('Unexpected external dependency')
process.stdout.write(html)
