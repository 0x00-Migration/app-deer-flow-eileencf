// The core features through the app's own HTTP surface (the one the window uses), against the
// stand-in model (e2e/mock-model.ts). Run by scripts/test-package.sh:
//
//   DEERFLOW_SOCKET=<sock>/3000.sock bun e2e/core-api.ts setup  <state.json>
//   DEERFLOW_SOCKET=<sock>/3000.sock bun e2e/core-api.ts check  <state.json>
//
// setup: the pages a window loads (/ goes on to the workspace, the sign-up page, the window
//        fixes in the HTML), the first admin account, a chat with the agent, a CSV uploaded and
//        read by Python the agent runs in its sandbox, a file the agent writes; saves what it made.
// check: after a restart or after the app was closed: still signed in (the same cookie), signs in
//        again with the password, the conversation and its messages are there, the agent goes on
//        in the same conversation.

const socket = process.env.DEERFLOW_SOCKET
if (!socket) throw new Error('DEERFLOW_SOCKET is not set')
const [mode, stateFile] = process.argv.slice(2)
const EMAIL = 'qa@example.com'
const PASSWORD = 'DeerFlow-QA-2026'

const cookies = new Map<string, string>()
function keep(response: Response) {
  for (const line of response.headers.getSetCookie()) {
    const [pair] = line.split(';')
    const at = pair.indexOf('=')
    cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim())
  }
}

async function call(path: string, init: RequestInit & { json?: unknown; page?: boolean } = {}) {
  const headers = new Headers(init.headers)
  if (cookies.size) headers.set('cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; '))
  if (cookies.has('csrf_token')) headers.set('x-csrf-token', cookies.get('csrf_token')!)
  if (init.page) {
    headers.set('accept', 'text/html,application/xhtml+xml')
    headers.set('sec-fetch-dest', 'document')
  }
  let body = init.body
  if (init.json !== undefined) {
    headers.set('content-type', 'application/json')
    body = JSON.stringify(init.json)
  }
  const response = await fetch(`http://localhost${path}`, { ...init, headers, body, redirect: 'manual', unix: socket } as RequestInit)
  keep(response)
  return response
}

let failures = 0
function ok(condition: unknown, what: string, detail?: unknown) {
  if (condition) console.log(`  ok    ${what}`)
  else {
    failures++
    console.log(`  FAIL  ${what}${detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
  }
}

async function json(path: string, init: Parameters<typeof call>[1] = {}) {
  const response = await call(path, init)
  const text = await response.text()
  let value: any = text
  try {
    value = JSON.parse(text)
  } catch {}
  return { status: response.status, value, text }
}

type Message = { type?: string; role?: string; content?: unknown; name?: string }
const words = (content: unknown) =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.map((p: any) => p?.text ?? '').join('') : JSON.stringify(content ?? '')

/** Runs the agent once in a thread and waits for the end; returns the thread's messages. */
async function ask(thread: string, content: string): Promise<Message[]> {
  const run = await json(`/api/langgraph/threads/${thread}/runs/wait`, {
    method: 'POST',
    json: { assistant_id: 'lead_agent', input: { messages: [{ role: 'user', content }] }, context: { model_name: 'default' } },
  })
  if (run.status !== 200) throw new Error(`run: ${run.status} ${run.text.slice(0, 400)}`)
  if (!Array.isArray(run.value?.messages)) console.log(`  (run answer: ${run.text.slice(0, 600)})`)
  return (run.value?.messages ?? []) as Message[]
}

async function setup() {
  console.log('pages')
  let r = await call('/', { page: true })
  let page = await r.text()
  ok(r.status === 200 && page.includes('location.replace("/workspace")'), '/ goes on to /workspace (as a page, not an HTTP redirect)', `${r.status} ${page.slice(0, 120)}`)
  r = await call('/', { headers: { rsc: '1' } })
  ok(r.status === 200 && (r.headers.get('content-type') ?? '').startsWith('text/plain'), "/ asked by Next.js's router is no flight (so it loads the page)", r.status)
  r = await call('/workspace', { page: true })
  page = await r.text()
  ok(r.status === 200 && page.includes('location.replace("/setup'), 'signed out, /workspace goes on to the first-account page', `${r.status} ${page.slice(0, 160)}`)
  r = await call('/setup', { page: true })
  page = await r.text()
  ok(r.status === 200 && page.includes('data-dopame-os') && page.indexOf('data-dopame-os') < page.indexOf('</head>') && page.includes('Animation.prototype,"startTime"'), 'the setup page carries the window fixes in its head', r.status)
  ok(page.includes('data-file-list="own"') && page.includes('dopame-file-list') && page.indexOf('data-file-list') < page.indexOf('</head>'),
    'and the folder list that stands in for a missing file dialog (test-package.sh asks for it)', r.status)
  ok(page.includes('data-actions') && page.includes("import('acde:actions')") && page.includes('data-desktop') && page.includes('__dopameSave'),
    "and the actions for agents, the downloads into 下载 and the files opened with DeerFlow (src/window)", r.status)

  console.log('account')
  let res = await json('/api/v1/auth/setup-status')
  ok(res.status === 200 && res.value?.needs_setup === true, 'a new install asks for the first account', res.value)
  res = await json('/api/v1/auth/initialize', { method: 'POST', json: { email: EMAIL, password: PASSWORD, remember_me: true } })
  ok(res.status === 201 && cookies.has('access_token'), 'the first admin account is made and signed in', `${res.status} ${res.text.slice(0, 200)}`)
  res = await json('/api/v1/auth/me')
  ok(res.status === 200 && res.value?.email === EMAIL, 'signed in as that account', res.value)
  r = await call('/workspace', { page: true })
  page = await r.text()
  ok(r.status === 200 && page.includes('location.replace("/workspace/chats/new")'), 'signed in, /workspace goes on to a new chat', `${r.status} ${page.slice(0, 160)}`)
  r = await call('/workspace/chats/new', { page: true })
  page = await r.text()
  ok(r.status === 200 && !page.includes('location.replace') && page.includes('data-dopame-os'), 'which is the workspace, with the window fixes', `${r.status} ${page.slice(0, 160)}`)

  console.log('chat')
  res = await json('/api/langgraph/threads', { method: 'POST', json: { metadata: {} } })
  const thread: string = res.value?.thread_id
  ok(res.status === 200 && thread, 'a new conversation', `${res.status} ${res.text.slice(0, 200)}`)
  let messages = await ask(thread, 'Say hello.')
  const last = messages.at(-1)
  ok(words(last?.content).includes('MOCK-ANSWER'), "the agent answers with the model's words", messages.map((m) => [m.type, words(m.content).slice(0, 80)]))

  console.log('upload, and Python in the sandbox')
  const form = new FormData()
  form.append('files', new Blob(['city,n\nBeijing,10\nShanghai,20\nShenzhen,25\n'], { type: 'text/csv' }), 'numbers.csv')
  res = await json(`/api/threads/${thread}/uploads`, { method: 'POST', body: form })
  ok(res.status === 200 && res.text.includes('numbers.csv'), 'a CSV is uploaded into the conversation', `${res.status} ${res.text.slice(0, 300)}`)
  const script =
    "python3 -c \"import csv; rows=list(csv.DictReader(open('/mnt/user-data/uploads/numbers.csv'))); t=sum(int(r['n']) for r in rows); " +
    "open('/mnt/user-data/outputs/total.txt','w').write(str(t)); print('TOTAL', t, len(rows))\""
  messages = await ask(thread, `Add up the n column. RUN-PYTHON ${script}`)
  const tool = messages.find((m) => m.type === 'tool' && m.name === 'bash')
  ok(tool && words(tool.content).includes('TOTAL 55 3'), 'the agent ran Python in its sandbox on the uploaded file', tool ? words(tool.content).slice(0, 300) : messages.map((m) => m.type))
  ok(words(messages.at(-1)?.content).includes('TOTAL 55 3'), 'and answered with the result', words(messages.at(-1)?.content).slice(0, 200))
  r = await call(`/api/threads/${thread}/artifacts/mnt/user-data/outputs/total.txt`)
  const artifact = await r.text()
  ok(r.status === 200 && artifact.trim() === '55', 'the file the agent wrote can be downloaded', `${r.status} ${artifact.slice(0, 120)}`)

  await Bun.write(stateFile, JSON.stringify({ thread, cookies: [...cookies] }))
}

async function check() {
  const state = JSON.parse(await Bun.file(stateFile).text())
  for (const [k, v] of state.cookies) cookies.set(k, v)
  let res = await json('/api/v1/auth/me')
  ok(res.status === 200 && res.value?.email === EMAIL, 'still signed in (the cookie from before is still good)', `${res.status} ${res.text.slice(0, 200)}`)
  cookies.clear()
  res = await json('/api/v1/auth/setup-status')
  ok(res.status === 200 && res.value?.needs_setup === false, 'no first-account page again', res.value)
  res = await json('/api/v1/auth/login/local', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: EMAIL, password: PASSWORD }).toString(),
  })
  ok(res.status === 200 && cookies.has('access_token'), 'signs in with the password', `${res.status} ${res.text.slice(0, 200)}`)
  res = await json('/api/langgraph/threads/search', { method: 'POST', json: { limit: 20 } })
  const listed = Array.isArray(res.value) && res.value.some((t: any) => t.thread_id === state.thread)
  ok(res.status === 200 && listed, 'the conversation is listed', `${res.status} ${res.text.slice(0, 200)}`)
  res = await json(`/api/threads/${state.thread}/messages`)
  ok(res.status === 200 && res.text.includes('TOTAL 55 3') && res.text.includes('Say hello.'), 'its messages are kept', `${res.status} ${res.text.slice(0, 200)}`)
  const messages = await ask(state.thread, 'And once more. RUN-PYTHON cat /mnt/user-data/outputs/total.txt')
  ok(words(messages.at(-1)?.content).includes('MOCK-RESULT: 55'), 'the agent goes on in the same conversation, with its files', words(messages.at(-1)?.content).slice(0, 200))
  await Bun.write(stateFile, JSON.stringify({ thread: state.thread, cookies: [...cookies] }))
}

await (mode === 'setup' ? setup() : check())
if (failures) {
  console.log(`${failures} failed`)
  process.exit(1)
}
