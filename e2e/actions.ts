// The actions agents call (acde.config.jsonc "actions", handled by src/window/actions.js), run as the
// window runs them, against the stand-in model (e2e/mock-model.ts). Run by scripts/test-package.sh
// after e2e/core-api.ts setup, signed in with the cookies that left in the state file:
//
//   DEERFLOW_SOCKET=<sock>/3000.sock bun e2e/actions.ts <state.json>
//
// The page's script is loaded as it is, with what a Dopame window gives it stood in for: acde:actions
// (it records the handlers the script registers; the calls go through them, as the system's do),
// acde:fs (the 文档 / 下载 / 桌面 folders, in memory), fetch on the window's origin with its cookie.
// export_word's .docx is opened with Python's zipfile and its XML parsed (python3 on PATH).
import { plugin } from 'bun'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const socket = process.env.DEERFLOW_SOCKET
if (!socket) throw new Error('DEERFLOW_SOCKET is not set')
const [stateFile] = process.argv.slice(2)
const state = JSON.parse(readFileSync(stateFile, 'utf8'))
const cookies = new Map<string, string>(state.cookies)

// ---- the window, stood in for ----
type Handler = (args: unknown, call: unknown) => Promise<any>
const handlers = new Map<string, Handler>()
const folders: Record<string, Map<string, Uint8Array>> = { documents: new Map(), downloads: new Map(), desktop: new Map(), private: new Map() }
const csv = 'city,n\nBeijing,10\nShanghai,20\nShenzhen,25\n'
folders.documents.set('data/numbers.csv', new TextEncoder().encode(csv))
const fs = {
  async readBytes(root: string, path: string) {
    const data = folders[root]?.get(path)
    if (!data) throw Object.assign(new Error(`ENOENT ${root}/${path}`), { code: 'ENOENT' })
    return { data, modifiedMs: Date.now() }
  },
  async writeFile(root: string, path: string, data: Uint8Array, options: { create?: string } = {}) {
    if (options.create === 'new' && folders[root].has(path)) throw Object.assign(new Error('EEXIST: file exists'), { code: 'EEXIST' })
    folders[root].set(path, data)
    return { name: path.split('/').pop() }
  },
}
plugin({
  name: 'acde',
  setup(build) {
    build.module('acde:actions', () => ({ exports: { actions: { handle: (name: string, h: Handler) => (handlers.set(name, h), () => true) } }, loader: 'object' }))
    build.module('acde:fs', () => ({ exports: { fs }, loader: 'object' }))
  },
})
const g = globalThis as any
g.window = globalThis
g.location = new URL('http://localhost/workspace/chats/new')
g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
g.document = { get cookie() { return [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') } }
const fetchOnSocket = fetch
g.fetch = async (path: string, init: RequestInit = {}) => {
  const headers = new Headers(init.headers)
  headers.set('cookie', g.document.cookie)
  return fetchOnSocket(`http://localhost${path}`, { ...init, headers, unix: socket } as RequestInit)
}

for (const script of ['word.js', 'actions.js']) new Function(readFileSync(join(import.meta.dir, '..', 'src', 'window', script), 'utf8'))()
for (let i = 0; i < 50 && !handlers.size; i++) await Bun.sleep(20)

let failures = 0
function ok(condition: unknown, what: string, detail?: unknown) {
  if (condition) console.log(`  ok    ${what}`)
  else {
    failures++
    console.log(`  FAIL  ${what}${detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}`}`)
  }
}
const steps: string[] = []
async function act(name: string, args: unknown) {
  const handler = handlers.get(name)
  if (!handler) return { error: { code: 'no_handler', message: name } }
  const call = { caller: { id: 'test' }, signal: new AbortController().signal, progress: (_: number, text?: string) => text && steps.push(text) }
  return handler(args, call)
}

console.log('actions')
const declared = (Bun.JSONC ?? JSON).parse(readFileSync(join(import.meta.dir, '..', 'acde.config.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '')).actions.map((a: any) => a.name).sort()
ok(JSON.stringify([...handlers.keys()].sort()) === JSON.stringify(declared), 'the page handles every declared action, and only those', { handled: [...handlers.keys()], declared })

let r = await act('ask', { question: 'Say hello.' })
ok(r.ok && r.output.answer.includes('MOCK-ANSWER') && r.output.conversation_id, 'ask: a new conversation, the answer', r)
const asked = r.output?.conversation_id

r = await act('analyze_files', {
  files: [{ folder: 'documents', path: 'data/numbers.csv' }],
  question:
    "Add up the n column. RUN-PYTHON python3 -c \"import csv; rows=list(csv.DictReader(open('/mnt/user-data/uploads/numbers.csv'))); t=sum(int(r['n']) for r in rows); " +
    "open('/mnt/user-data/outputs/sum.txt','w').write(str(t)); print('TOTAL', t, len(rows))\"",
})
ok(r.ok && r.output.answer.includes('TOTAL 55 3'), 'analyze_files: a file from 文档 uploaded, Python on it in the sandbox', r)
ok(r.ok && r.output.files.some((f: any) => f.name === 'sum.txt'), 'and the file the agent wrote is in the answer', r.output?.files)
ok(steps.some((s) => /^第 \d+ 步：/.test(s)), 'progress names the steps', steps)
const analyzed = r.output?.conversation_id

r = await act('follow_up', { conversation_id: analyzed, question: 'Once more. RUN-PYTHON cat /mnt/user-data/outputs/sum.txt' })
ok(r.ok && r.output.answer.includes('MOCK-RESULT: 55') && r.output.conversation_id === analyzed, 'follow_up: goes on in the same conversation, with its files', r)

r = await act('list_conversations', { limit: 10 })
const ids = (r.output?.conversations ?? []).map((c: any) => c.conversation_id)
ok(r.ok && ids.includes(asked) && ids.includes(analyzed), 'list_conversations lists both', r)

r = await act('read_conversation', { conversation_id: analyzed })
ok(r.ok && r.output.messages.some((m: any) => m.role === 'user' && m.text.includes('Add up')) && r.output.messages.some((m: any) => m.text.includes('MOCK-RESULT: 55')),
  'read_conversation: the questions and answers', r)

r = await act('save_file', { conversation_id: analyzed, file: 'sum.txt' })
ok(r.ok && r.output.saved_to === '文档/DeerFlow/sum.txt' && new TextDecoder().decode(folders.documents.get('DeerFlow/sum.txt')).trim() === '55', 'save_file: into 文档/DeerFlow', r)
r = await act('save_file', { conversation_id: analyzed, file: 'sum.txt' })
ok(r.ok && r.output.path === 'DeerFlow/sum (2).txt', 'and again: a new name, nothing overwritten', r)

// A conversation with a picture and a Markdown report the agent wrote, exported as Word.
const png =
  "import zlib,struct; c=lambda t,d: struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)); " +
  "png=b'\\x89PNG\\r\\n\\x1a\\n'+c(b'IHDR',struct.pack('>IIBBBBB',2,3,8,2,0,0,0))+c(b'IDAT',zlib.compress(b'\\x00\\xff\\x00\\x00\\xff\\x00\\x00'*3))+c(b'IEND',b''); " +
  "open('/mnt/user-data/outputs/dot.png','w',encoding='latin-1').write(png.decode('latin-1')); " +
  "open('/mnt/user-data/outputs/report.md','w').write('# Sales report\\n\\n| city | n |\\n|---|---|\\n| Beijing | **10** |\\n\\n- first point\\n- second point\\n\\n~~~\\nprint(1)\\n~~~\\n'); print('PNG', len(png))"
r = await act('ask', { question: `Draw a dot and write a report. RUN-PYTHON python3 -c "${png}"` })
const drawn = r.output?.conversation_id
ok(r.ok && r.output.answer.includes('MOCK-RESULT: PNG') && r.output.files.some((f: any) => f.name === 'dot.png'), 'a conversation with a picture and a report the agent wrote', r)
r = await act('export_word', { conversation_id: drawn })
const docx = r.ok ? folders.documents.get(r.output.path) : undefined
ok(r.ok && r.output.saved_to.startsWith('文档/DeerFlow/') && r.output.path.endsWith('.docx') && docx && r.output.pictures === 1 && r.output.questions === 1,
  'export_word: a .docx in 文档/DeerFlow, with the picture', r)
if (docx) {
  const file = join(process.env.TMPDIR ?? '/tmp', `deer-flow-export-${process.pid}.docx`)
  await Bun.write(file, docx)
  const check = Bun.spawnSync(['python3', '-I', '-c', `
import sys, zipfile, xml.dom.minidom as m
z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
names = z.namelist()
for n in names:
    if n.endswith('.xml') or n.endswith('.rels'): m.parseString(z.read(n))
doc = z.read('word/document.xml').decode()
need = {'question': 'Draw a dot' in doc, 'answer': 'MOCK-RESULT: PNG' in doc, 'picture': '<pic:pic' in doc and 'word/media/image1.png' in names,
        'report': 'Sales report' in doc and '<w:tbl>' in doc and '<w:gridCol w:w=' in doc and 'Heading' in doc, 'bold cell': '<w:b/>' in doc, 'code': 'print(1)' in doc,
        'files list': 'outputs/report.md' in doc, 'styles': 'word/styles.xml' in names}
missing = [k for k, v in need.items() if not v]
print('missing: ' + ', '.join(missing) if missing else 'ok')
`, file])
  const said = check.stdout.toString().trim() + check.stderr.toString().trim()
  ok(check.exitCode === 0 && said === 'ok', 'which is a well-formed Word file: question, answer, picture, the report with its table, code, the file list', said)
}
r = await act('export_word', { conversation_id: 'no-such-conversation-1234' })
ok(r.error?.code === 'not_found', 'export_word of a conversation that is not there: not_found', r)

r = await act('save_file', { conversation_id: analyzed, file: 'nothing.txt' })
ok(r.error?.code === 'not_found' && r.error.message.includes('sum.txt'), 'a file that is not there: not_found, naming the files there are', r)
r = await act('ask', { question: '' })
ok(r.error?.code === 'bad_args', 'arguments are checked (an empty question)', r)
r = await act('analyze_files', { files: [{ folder: 'documents', path: '../etc/passwd' }], question: 'x' })
ok(r.error?.code === 'bad_args', 'no way out of the folder (..)', r)
cookies.clear()
r = await act('list_conversations', {})
ok(r.error?.code === 'signed_out', 'signed out: signed_out, saying to sign in', r)

if (failures) {
  console.log(`${failures} failed`)
  process.exit(1)
}
