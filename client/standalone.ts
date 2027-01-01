// Una sola página para alojar el visor o enviar una partida como archivo.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dist = join(import.meta.dirname, 'dist')
const read = (file: string) => readFileSync(join(dist, file), 'utf8')
const index = read('index.html')
const script = index.match(/<script [^>]*src="([^"]+)"><\/script>/)!
const style = index.match(/<link rel="stylesheet" [^>]*href="([^"]+)">/)!
const css = read(style[1]!).replace(/url\(["']?(\/assets\/[\w.-]+\.woff2)["']?\)/g,
  (_, file) => 'url(data:font/woff2;base64,' + readFileSync(join(dist, file)).toString('base64') + ')')
const js = read(script[1]!).replace(/<\/script/gi, '<\\/script')
const page = index.replace('<html lang="es">', '<html lang="es" data-replay="">')
  .replace(style[0], () => '<style>' + css + '</style>')
  .replace(script[0], () => '<script type="module">' + js + '</script>')
writeFileSync(join(dist, 'watch.html'), page)
