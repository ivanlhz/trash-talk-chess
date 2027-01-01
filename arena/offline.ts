import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, 'dist')
const read = (file: string) => readFileSync(join(root, file), 'utf8')
const embed = (file: string, type: string) => 'data:' + type + ';base64,' + readFileSync(join(root, file)).toString('base64')
const files = Object.fromEntries(readdirSync(join(root, 'resultados')).map(file => [file, read('resultados/' + file).trim()]))
const payload = JSON.stringify({ viewer: read('watch.html'), files }).replaceAll('<', '\\u003c')
const html = read('index.html')
  .replace(/<script [^>]*src="([^"]+)"><\/script>/, (_, src) =>
    '<script type="application/json" id="offline">' + payload + '</script><script type="module">' +
    read(src).replace(/<\/script/gi, '<\\/script') + '</script>')
  .replace(/<link rel="stylesheet" [^>]*href="([^"]+)">/, (_, href) =>
    '<style>' + read(href).replace(/url\(["']?(?:\.\/)?(archivo-[\w.-]+\.woff2)["']?\)/g,
      (_, file) => 'url(' + embed('assets/' + file, 'font/woff2') + ')') + '</style>')
  .replace(/"\.\/assets\/([\w.-]+\.(png|svg))"/g, (_, file, ext) =>
    '"' + embed('assets/' + file, ext === 'svg' ? 'image/svg+xml' : 'image/png') + '"')
writeFileSync(join(import.meta.dirname, 'local.html'), html)
