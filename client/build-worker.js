import { readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const dist = new URL('./dist/', import.meta.url)
const assets = (await readdir(new URL('assets/', dist))).map(name => '/assets/' + name)
const files = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', ...assets]
const worker = await readFile(new URL('./worker.js', import.meta.url), 'utf8')
const hash = createHash('sha256').update(worker)
for (const file of files) hash.update(await readFile(new URL(file.slice(1) || 'index.html', dist)))
const version = 'krikbuzz-' + hash.digest('hex').slice(0,16)
await writeFile(new URL('sw.js', dist),
  'const version = '+JSON.stringify(version)+'\nconst files = '+JSON.stringify(files)+'\n'+worker)
