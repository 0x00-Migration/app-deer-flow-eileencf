// What src/window/desktop.js does with files and folders handed to DeerFlow, without the package and
// without a browser: the page's scripts (word.js for the zip, desktop.js) run as they are, with what a
// Dopame window gives them stood in for: acde:fs (文档 and a folder lent with 打开方式, in memory),
// acde:window (the open-file / open-folder requests, the window menu), and of the page only the
// message box (its file input and the attachments it shows) and the corner notes.
//
//   bun e2e/desktop.ts
//
// Checks: a folder dragged from the file manager (application/x-dopame-files) goes in as one zip that
// keeps its subfolders, hidden files and node_modules left out; a small flat folder as its files; a
// file dragged from there; names that would leave the folder are dropped; a folder dropped as a
// directory handle (a drop with no File); a folder opened with DeerFlow (open-folder request); the
// 500-file limit; the same folder dragged in twice goes in once; the 文件 menu; 做完自动存到「文档」.
import { plugin } from 'bun'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (pass: unknown, what: string, detail?: unknown) => {
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}`)
  if (!pass) {
    failed++
    if (detail !== undefined) console.log('     ', typeof detail === 'string' ? detail : JSON.stringify(detail, null, 1)?.slice(0, 1500))
  }
}

// ---- acde:fs: folders in memory ----
const text = (s: string) => new TextEncoder().encode(s)
const roots: Record<string, Map<string, Uint8Array>> = { documents: new Map(), lent: new Map(), private: new Map() }
const put = (root: string, files: Record<string, string>) => {
  for (const [path, body] of Object.entries(files)) roots[root].set(path, text(body))
}
put('documents', {
  'q4-sales/summary.csv': 'city,q4\nBeijing,480\n',
  'q4-sales/notes.md': '# Q4\n',
  'q4-sales/by-city/beijing.csv': 'month,n\n10,150\n',
  'q4-sales/by-city/shanghai.csv': 'month,n\n10,120\n',
  'q4-sales/.cache/x': 'hidden',
  'q4-sales/node_modules/a/index.js': 'skip',
  'two-notes/a.txt': 'A',
  'two-notes/b.txt': 'B',
  'memo.txt': 'memo',
})
for (let i = 0; i < 501; i++) roots.documents.set(`many/f${String(i).padStart(3, '0')}.txt`, text('x'))
put('lent', { 'report.pdf': '%PDF-1.4', 'data/sales.csv': 'a,b\n' })

const children = (root: string, dir: string) => {
  const found = new Map<string, { name: string; kind: string; size: number; modifiedMs: number }>()
  const prefix = dir ? `${dir}/` : ''
  for (const [path, data] of roots[root] ?? []) {
    if (!path.startsWith(prefix)) continue
    const [name, ...rest] = path.slice(prefix.length).split('/')
    if (!found.has(name)) found.set(name, { name, kind: rest.length ? 'directory' : 'file', size: rest.length ? 0 : data.length, modifiedMs: 1765000000000 })
  }
  return [...found.values()]
}
const fs = {
  async list(root: string, path: string) {
    return { entries: children(root, path) }
  },
  async stat(root: string, path: string) {
    if (roots[root]?.has(path)) return { kind: 'file', size: roots[root].get(path)!.length }
    if (children(root, path).length) return { kind: 'directory' }
    throw Object.assign(new Error(`ENOENT ${root}/${path}`), { code: 'ENOENT' })
  },
  async readBytes(root: string, path: string) {
    const data = roots[root]?.get(path)
    if (!data) throw Object.assign(new Error(`ENOENT ${root}/${path}`), { code: 'ENOENT' })
    return { data, modifiedMs: 1765000000000 }
  },
  async writeFile(root: string, path: string, data: Uint8Array) {
    roots[root].set(path, data)
    return { name: path.split('/').pop() }
  },
  async delete(root: string, path: string) {
    roots[root].delete(path)
  },
  async roots() {
    return []
  },
}

// ---- acde:window: the requests and the menu ----
let request: ((r: unknown) => void) | null = null
let menus: any[] = []
plugin({
  name: 'acde',
  setup(build) {
    build.module('acde:fs', () => ({ exports: { fs }, loader: 'object' }))
    build.module('acde:window', () => ({
      exports: { window: { on: (kind: string, handler: (r: unknown) => void) => kind === 'request' && (request = handler), setMenus: (m: any[]) => (menus = m), requestActivate() {} } },
      loader: 'object',
    }))
  },
})

// ---- the page: the message box and the notes ----
const notes: string[] = []
const attached: File[][] = []
let chips: string[] = []
const element = (): any => {
  const e: any = { children: [], style: {}, textContent: '', setAttribute() {}, removeAttribute() {}, addEventListener() {}, remove() {}, append: (...c: any[]) => e.children.push(...c) }
  return e
}
const messageBox: any = {
  querySelector: (s: string) => (s === 'textarea' ? {} : null),
  querySelectorAll: (s: string) =>
    s.startsWith('button[aria-label="Remove attachment"]') ? chips.map((name) => ({ closest: () => ({ querySelector: () => ({ textContent: name }) }) })) : [],
}
const fileInput: any = {
  parentElement: messageBox,
  querySelector: () => null,
  set files(list: File[]) {
    attached.push([...list])
    chips.push(...[...list].map((f) => f.name))
  },
  dispatchEvent() {},
  click() {},
}
const listeners: Record<string, (event: any) => void> = {}
const store = new Map<string, string>()
const g = globalThis as any
g.window = globalThis
Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true })
g.location = new URL('http://localhost/workspace/chats/new')
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }
g.HTMLAnchorElement = class { click() {} }
g.MutationObserver = class { observe() {} }
g.DataTransfer = class {
  list: File[] = []
  items = { add: (f: File) => this.list.push(f) }
  get files() {
    return this.list
  }
}
g.document = {
  documentElement: { classList: { contains: () => false } },
  body: { append: (box: any) => notes.push(box.children[0]?.textContent ?? '') },
  createElement: element,
  addEventListener: (kind: string, handler: (event: any) => void) => (listeners[kind] = handler),
  querySelector: (s: string) => (s.includes('input[type="file"]') ? fileInput : s.includes('sidebar-wrapper') ? {} : null),
  querySelectorAll: () => [],
  activeElement: null,
}
// DeerFlow's API, for 做完自动存到「文档」: a conversation whose run is running for two looks, then done
// with two new files; what the page saves (actions.js's __dopameSave) is recorded.
const RUN = 'thread-0001'
let looks = 0
const savedFiles: { place: string; name: string; dir: string; text: string }[] = []
g.fetch = async (path: string) => {
  if (path === `/api/langgraph/threads/${RUN}`) {
    // The thread's own status is not what tells (DeerFlow reports interrupted while a run goes).
    const artifacts = ['/mnt/user-data/outputs/old.csv', ...(looks > 3 ? ['/mnt/user-data/outputs/report.md', '/mnt/user-data/outputs/图 1.png'] : [])]
    return Response.json({ status: 'interrupted', values: { title: 'Q4 销售分析…', artifacts } })
  }
  if (path.startsWith(`/api/langgraph/threads/${RUN}/runs?`)) {
    looks++
    return Response.json([{ run_id: 'r1', status: looks === 2 || looks === 3 ? 'running' : 'success' }])
  }
  const artifact = path.match(new RegExp(`^/api/threads/${RUN}/artifacts(/.*)\\?download=true$`))
  if (artifact) return new Response(`content of ${decodeURIComponent(artifact[1])}`)
  if (path.includes('/runs')) return Response.json({ run_id: 'r1' })
  return new Response('no', { status: 404 })
}
g.__dopameSave = async (place: string, name: string, data: Uint8Array, dir: string) => {
  savedFiles.push({ place, name, dir, text: new TextDecoder().decode(data) })
  return `${dir}/${name}`
}
g.__dopameAutosaveEvery = 40

for (const script of ['word.js', 'desktop.js']) new Function(readFileSync(join(import.meta.dir, '..', 'src', 'window', script), 'utf8'))()
for (let i = 0; i < 50 && !request; i++) await Bun.sleep(20)
ok(request && listeners.drop && listeners.dragover, 'desktop.js listens for requests, drops and drags')

// ---- helpers ----
/** The entries of a stored zip (what word.js writes): name → text. */
function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out = new Map<string, string>()
  for (let o = 0; view.getUint32(o, true) === 0x04034b50; ) {
    const size = view.getUint32(o + 18, true)
    const nameLength = view.getUint16(o + 26, true)
    const extra = view.getUint16(o + 28, true)
    const start = o + 30 + nameLength + extra
    out.set(new TextDecoder().decode(bytes.subarray(o + 30, o + 30 + nameLength)), new TextDecoder().decode(bytes.subarray(start, start + size)))
    o = start + size
  }
  return out
}
/** Waits for the next set of files put into the message box (null when none comes). */
async function next(ms = 3000) {
  const had = attached.length
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (attached.length > had) return attached[attached.length - 1]
    await Bun.sleep(20)
  }
  return null
}
const fromFileManager = (given: unknown) => {
  const event: any = {
    dataTransfer: { types: ['application/x-dopame-files', 'text/plain', 'Files'], items: [], getData: (type: string) => (type === 'application/x-dopame-files' ? JSON.stringify(given) : '') },
    prevented: false,
    preventDefault() {
      event.prevented = true
    },
    stopPropagation() {},
  }
  return event
}
const lastNote = () => notes[notes.length - 1] ?? ''
const fresh = () => {
  chips = []
  notes.length = 0
}

// ---- a folder with subfolders, dragged from the file manager ----
fresh()
let drop = fromFileManager({ root: 'documents', path: '', names: ['q4-sales'] })
listeners.drop(drop)
let files = await next()
const zip = files?.[0]
ok(drop.prevented && files?.length === 1 && zip?.name === 'q4-sales.zip' && zip.type === 'application/zip', 'a folder with subfolders goes in as q4-sales.zip', files?.map((f) => f.name))
if (zip) {
  const inside = unzip(new Uint8Array(await zip.arrayBuffer()))
  const names = [...inside.keys()].sort()
  ok(
    JSON.stringify(names) === JSON.stringify(['q4-sales/by-city/beijing.csv', 'q4-sales/by-city/shanghai.csv', 'q4-sales/notes.md', 'q4-sales/summary.csv']),
    'which keeps the subfolders and leaves out .cache and node_modules',
    names,
  )
  ok(inside.get('q4-sales/summary.csv') === 'city,q4\nBeijing,480\n', 'and holds the files as they are', inside.get('q4-sales/summary.csv'))
  if (Bun.which('python3')) {
    const file = join(process.env.TMPDIR ?? '/tmp', `deer-flow-folder-${process.pid}.zip`)
    await Bun.write(file, zip)
    const check = Bun.spawnSync(['python3', '-I', '-c', 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(len(z.namelist()))', file])
    ok(check.exitCode === 0 && check.stdout.toString().trim() === '4', 'a zip Python opens and checks', check.stderr.toString())
  }
}
ok(/打包成 q4-sales\.zip/.test(lastNote()) && /4 个文件/.test(lastNote()), 'the note says it was zipped, with the count', lastNote())

// ---- the same folder again: not put in twice ----
listeners.drop(fromFileManager({ root: 'documents', path: '', names: ['q4-sales'] }))
files = await next(1500)
ok(files === null && /已经在对话框里了/.test(lastNote()), 'dragged in again: not attached twice, a note says it is there', { files: files?.map((f) => f.name), note: lastNote() })

// ---- a small flat folder: its files ----
fresh()
listeners.drop(fromFileManager({ root: 'documents', path: '', names: ['two-notes'] }))
files = await next()
ok(files?.map((f) => f.name).join() === 'a.txt,b.txt', 'a flat folder of two files goes in as the two files', files?.map((f) => f.name))
ok(/文件夹「two-notes」里的 2 个文件/.test(lastNote()), 'with a note naming the folder', lastNote())

// ---- a file, and names that would leave the folder ----
fresh()
listeners.drop(fromFileManager({ root: 'documents', path: '/', names: ['memo.txt', '../etc', 'a/b', '..', ''] }))
files = await next()
ok(files?.length === 1 && files[0].name === 'memo.txt' && files[0].type.startsWith('text/plain'), 'a file dragged from the file manager; ../, a/b and .. are dropped', files?.map((f) => f.name))
ok(files && (await files[0].text()) === 'memo', 'with its content')

// ---- not the file manager's: left to DeerFlow ----
const plain: any = { dataTransfer: { types: ['Files'], items: [{ kind: 'file', getAsFile: () => new File(['x'], 'x.txt'), getAsFileSystemHandle: async () => null }], getData: () => '' }, prevented: false, preventDefault() { plain.prevented = true }, stopPropagation() {} }
listeners.drop(plain)
ok(!plain.prevented && (await next(500)) === null, 'a drop of plain files is left to DeerFlow')
const broken = fromFileManager(null)
broken.dataTransfer.getData = () => '{not json'
listeners.drop(broken)
ok(!broken.prevented, 'a file-manager note that is not JSON is left alone')

// ---- a folder as a directory handle (a drop with no File) ----
fresh()
const fileHandle = (name: string, body: string) => ({ kind: 'file', name, getFile: async () => new File([body], name, { lastModified: 1765000000000 }) })
const dirHandle = (name: string, tree: Record<string, any>): any => ({
  kind: 'directory',
  name,
  async *entries() {
    for (const [k, v] of Object.entries(tree)) yield [k, typeof v === 'string' ? fileHandle(k, v) : dirHandle(k, v)]
  },
})
const handleDrop: any = {
  dataTransfer: { types: ['Files'], items: [{ kind: 'file', getAsFile: () => null, getAsFileSystemHandle: async () => dirHandle('photos', { 'a.png': 'A', '.DS_Store': 'x', trip: { 'b.png': 'B' } }) }], getData: () => '' },
  prevented: false,
  preventDefault() {
    handleDrop.prevented = true
  },
  stopPropagation() {},
}
listeners.drop(handleDrop)
files = await next()
ok(handleDrop.prevented && files?.length === 1 && files[0].name === 'photos.zip', 'a folder dropped as a directory handle goes in as photos.zip', files?.map((f) => f.name))
if (files?.[0]) {
  const names = [...unzip(new Uint8Array(await files[0].arrayBuffer())).keys()].sort()
  ok(names.join() === 'photos/a.png,photos/trip/b.png', 'with its subfolder, without .DS_Store', names)
}

// ---- a folder opened with DeerFlow (the file manager's 打开方式, acdev open) ----
fresh()
request!({ kind: 'open-folder', root: 'lent', file: '季度材料' })
files = await next()
ok(files?.length === 1 && files[0].name === '季度材料.zip', 'open-folder: the lent folder goes in as 季度材料.zip (it has a subfolder)', files?.map((f) => f.name))
if (files?.[0]) {
  const names = [...unzip(new Uint8Array(await files[0].arrayBuffer())).keys()].sort()
  ok(names.join() === '季度材料/data/sales.csv,季度材料/report.pdf', 'with the folder name in front of each path', names)
}

// ---- more than 500 files ----
fresh()
listeners.drop(fromFileManager({ root: 'documents', path: '', names: ['many'] }))
files = await next(5000)
ok(files?.[0]?.name === 'many.zip' && unzip(new Uint8Array(await files[0].arrayBuffer())).size === 500, 'a folder of 501 files: the first 500 go in', files?.map((f) => f.name))
ok(/另有 1 个文件超出 500 个/.test(lastNote()), 'and the note says one was left out', lastNote())

// ---- the 文件 menu ----
const items = menus[0]?.items ?? []
const item = (id: string) => items.find((i: any) => i.id === id)
ok(menus[0]?.label === '文件' && ['new-chat', 'open-files', 'open-folder', 'export-word', 'settings'].every((id) => item(id)), 'the window menu 文件 with its five items', menus)
ok(!item('new-chat')?.disabled && !item('open-folder')?.disabled && item('export-word')?.disabled, 'on a new chat: 导出为 Word is off, the others on', items.map((i: any) => [i.id, i.disabled]))

// ---- 做完自动存到「文档」 ----
ok(item('autosave') && item('autosave').checked === false, 'the menu has 做完自动存到「文档」, off at first', item('autosave'))
await fetch(`/api/langgraph/threads/${RUN}/runs/stream`, { method: 'POST' })
await Bun.sleep(400)
ok(looks === 0 && !savedFiles.length, 'while it is off, a run is not watched', { looks, savedFiles })
fresh()
item('autosave').onSelect()
const switched = menus[0].items.find((i: any) => i.id === 'autosave')
ok(switched?.checked === true && /已打开/.test(lastNote()), 'choosing it turns it on (checked, with a note)', { switched, note: lastNote() })
await fetch(`/api/langgraph/threads/${RUN}/runs/stream`, { method: 'POST', body: '{}' })
for (let i = 0; i < 100 && !/已把这次生成/.test(lastNote()); i++) await Bun.sleep(20)
ok(
  JSON.stringify(savedFiles.map((f) => [f.place, f.dir, f.name])) === JSON.stringify([['documents', 'DeerFlow/Q4 销售分析', 'report.md'], ['documents', 'DeerFlow/Q4 销售分析', '图 1.png']]),
  'when the run ends, the two files it made go into 文档/DeerFlow/<title>, the older one not',
  savedFiles,
)
ok(savedFiles[1]?.text === 'content of /mnt/user-data/outputs/图 1.png', 'with their content')
ok(/已把这次生成的 2 个文件存到「文档\/DeerFlow\/Q4 销售分析」/.test(lastNote()), 'and a note says where', lastNote())
item('autosave').onSelect()
ok(menus[0].items.find((i: any) => i.id === 'autosave')?.checked === false, 'choosing it again turns it off')

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
