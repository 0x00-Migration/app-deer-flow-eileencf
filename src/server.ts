// Backend entry of DeerFlow on Dopame OS.
//
// DeerFlow is a Python gateway (FastAPI, with the LangGraph agent runtime inside) and a Next.js web
// client. Upstream runs them as two servers behind nginx. Here this file does nginx's part: it starts
// the bundled CPython 3.12 with the gateway (uvicorn app.gateway.app:app) and the Next.js standalone
// server, and passes each request on by its path, as DeerFlow's nginx config does: /api/... (with
// /api/langgraph/... rewritten to /api/...), /health and /openapi.json to the gateway, everything
// else to the web client. So the window reaches both on one origin, and nothing listens on a TCP port
// outside the app's sandbox.
//
// Everything DeerFlow writes is in the app's data directory (see dataDirectory()):
//   config.yaml        DeerFlow's configuration; the model (address, name, key) is set here
//   extensions_config.json  the skills and MCP servers switched on or off (DeerFlow's 能力中心)
//   .deer-flow/        DEER_FLOW_HOME: the SQLite databases (accounts, conversations, LangGraph
//                      checkpoints), uploads, the sandbox's per-conversation folders, memory
//   skills/            public/ links to the skills in the package; custom/ for installed ones
//   deer-flow.log      the gateway's and the web client's output
//
// Under acde (ACDE_APP_ID set) this runs as two processes, as the Teable migration does:
//   front   the backend acde starts. It listens on PORT (turned by acde into what the window talks
//           to) and passes every connection on, byte for byte, to the engine.
//   engine  the gateway, the web client and the router between them, started by the front in a
//           process group of its own; the front reaches it through a socket file in the data
//           directory.
// The Dopame OS of 2026-12-03 restarts the backend on every page load of the window, although the
// app asks for one backend for its lifetime: the gateway would start again each time (seconds), and
// an answer the agent is still writing would be cut off. The front starts in a fraction of a second
// and finds the engine still running. The engine stops itself once no front has been running for
// 30 s (and goes with the app's sandbox when the window is closed).
// Without ACDE_APP_ID (run by hand, tests) everything runs in this one process.
//
// Paths are relative to the backend's root: the project in development, backend/ in the package
// (acdev build puts this file at backend/src/server.js and copies backend.files to the same paths).
//   DEERFLOW_DIST   the built DeerFlow (default <root>/deerflow/<platform>, see scripts/build-deerflow.sh)
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, readdirSync,
  renameSync, statSync, statfsSync, symlinkSync, truncateSync, unlinkSync, writeFileSync,
} from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const platform = `${process.platform}-${process.arch}`
const log = (line: string) => console.log(`[deer-flow-host] ${line}`)
const dist = process.env.DEERFLOW_DIST ?? join(root, 'deerflow', platform)
const appData = dataDirectory()
const port = Number(process.env.PORT ?? 3000)
const configFile = join(appData, 'config.yaml')
const extensionsFile = join(appData, 'extensions_config.json')
const logFile = join(appData, 'deer-flow.log')

const children: ChildProcess[] = []
let stopping = false

/**
 * Where DeerFlow's data lives.
 *
 * Normally ACDE_APP_DATA. But the Dopame OS of 2026-12-03 runs the backend in a sandbox whose home
 * directory is a tmpfs, and binds only the package, the app's cache and the app's web storage
 * directory from disk: ACDE_APP_DATA is then in memory, and everything written there is gone when
 * the app closes. So when ACDE_APP_DATA is on a tmpfs, the data goes to the app's storage directory,
 * which is on disk. A directory that already holds DeerFlow's data wins either way, so a later
 * Dopame that binds ACDE_APP_DATA does not start over with an empty DeerFlow.
 */
function dataDirectory() {
  const given = process.env.ACDE_APP_DATA
  if (!given) return process.env.DEERFLOW_DATA ?? join(root, '.dev', 'appdata')
  const home = process.env.HOME
  const id = process.env.ACDE_APP_ID
  const fallbacks = home && id ? [join(home, '.local/share/acde/storage', `app-${id}`, 'backend-data')] : []
  const hasData = (dir: string) => existsSync(join(dir, 'config.yaml'))
  const onTmpfs = (dir: string) => {
    let path = dir
    while (!existsSync(path)) path = dirname(path)
    return statfsSync(path).type === 0x01021994
  }
  const usable = (dir: string) => {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      return !onTmpfs(dir)
    } catch {
      return false
    }
  }
  const chosen = [given, ...fallbacks].find(hasData) ?? [given, ...fallbacks].find(usable) ?? given
  if (chosen !== given) log(`data in ${chosen}: ${given} is not on disk (it is a tmpfs in this sandbox)`)
  else if (onTmpfs(given)) log(`warning: ${given} is a tmpfs and no other place is on disk: the data will not be kept`)
  return chosen
}

function ensureDir(path: string, mode = 0o700) {
  mkdirSync(path, { recursive: true, mode })
  return path
}

/**
 * Dopame OS built on NixOS (the 26.11 images): in the app's sandbox /lib64 is a link to usr/lib64,
 * which is not there, so no program built the usual way starts (the bundled Python's loader is
 * /lib64/ld-linux-x86-64.so.2: spawning it fails with ENOENT). The system keeps a loader and the
 * libraries such programs expect (nix-ld) in SYSTEM_LIBS, which is in the sandbox, and the sandbox's
 * root directory is the app's own (a tmpfs it may write). So ensureLoader() puts the loader where
 * programs look for it, and the children get SYSTEM_LIBS on their library path. (Found and measured
 * in the Teable migration.)
 */
const SYSTEM_LIBS = '/run/current-system/sw/share/nix-ld/lib'
const LOADER = '/lib64/ld-linux-x86-64.so.2'

function systemLibraries() {
  if (process.platform !== 'linux' || process.arch !== 'x64' || !existsSync(join(SYSTEM_LIBS, 'ld.so'))) return
  const loader = lstatSync(LOADER, { throwIfNoEntry: false })
  if (loader && !(loader.isSymbolicLink() && readlinkSync(LOADER) === join(SYSTEM_LIBS, 'ld.so'))) return
  return SYSTEM_LIBS
}

function ensureLoader() {
  const libs = systemLibraries()
  if (!libs || existsSync(LOADER)) return
  try {
    if (lstatSync('/lib64', { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync('/lib64')
    mkdirSync('/lib64', { recursive: true })
    symlinkSync(join(libs, 'ld.so'), LOADER)
    log(`no loader at ${LOADER} in this sandbox: linked it to the system's (${join(libs, 'ld.so')})`)
  } catch (error) {
    log(`no loader at ${LOADER}, and it could not be put there (${error}): the bundled Python will not start`)
  }
}

/** A link at `path` to `target`, made again when it points elsewhere (a moved or updated package). */
function link(path: string, target: string) {
  const current = lstatSync(path, { throwIfNoEntry: false })
  if (current?.isSymbolicLink() && readlinkSync(path) === target) return
  if (current) unlinkSync(path)
  symlinkSync(target, path)
}

/**
 * The data directory as DeerFlow's project root (DEER_FLOW_PROJECT_ROOT): config.yaml, the
 * extensions' config and the skills are looked up there, and DEER_FLOW_HOME is in it.
 * config.yaml is written on the first start from the template in the package (DeerFlow's own
 * config.example.yaml with a model to fill in and the local sandbox's bash on, see
 * scripts/make-config.py); after that it is the person's, and an update of the app never touches it.
 */
function prepareData() {
  ensureDir(appData)
  if (!existsSync(configFile)) {
    copyFileSync(join(dist, 'config.yaml'), `${configFile}.new`)
    renameSync(`${configFile}.new`, configFile)
    log(`wrote ${configFile}: set the model there (models: base_url, model, api_key)`)
  }
  // The extensions' config (MCP servers, skills switched on or off; DeerFlow's 能力中心 writes it).
  // Written once, like config.yaml: the chart skill (chart-visualization) starts switched off. It
  // sends the data to an online service (AntV's antv-studio.alipay.com) and puts that service's
  // image URL in the answer, which the window does not load ("Image not available"); with it off
  // the agent draws charts with the matplotlib in the package, on this computer. 能力中心 turns it
  // back on.
  if (!existsSync(extensionsFile)) {
    const off = { mcpServers: {}, skills: { 'chart-visualization': { enabled: false } } }
    writeFileSync(`${extensionsFile}.new`, `${JSON.stringify(off, null, 2)}\n`)
    renameSync(`${extensionsFile}.new`, extensionsFile)
    log(`wrote ${extensionsFile}: the chart skill starts switched off (charts are drawn with matplotlib)`)
  }
  ensureDir(join(appData, '.deer-flow'))
  ensureDir(join(appData, 'skills'))
  link(join(appData, 'skills', 'public'), join(dist, 'skills', 'public'))
  ensureDir(join(appData, 'skills', 'custom'))
  ensureDir(join(appData, 'tmp'))
}

/** A free TCP port on the loopback (in the sandbox's own network on Dopame OS). */
function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port: free } = server.address() as net.AddressInfo
      server.close(() => resolve(free))
    })
  })
}

function listens(at: number) {
  return new Promise<boolean>((resolve) => {
    const socket = net.connect(at, '127.0.0.1')
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

function start(command: string, args: string[], name: string, options: { env: NodeJS.ProcessEnv; cwd: string }) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options })
  const forward = (chunk: Buffer) => {
    for (const line of chunk.toString().split('\n')) if (line.trim()) console.log(`[${name}] ${line}`)
  }
  child.stdout?.on('data', forward)
  child.stderr?.on('data', forward)
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`[deer-flow-host] ${name} exited (${code ?? signal}); stopping`)
      setTimeout(() => stopAndExit(1), 200)
    }
  })
  children.push(child)
  return child
}

/** Asks the children to stop; those still running after `grace` ms are killed. Then exits. */
function stopAndExit(code: number, grace = 8000) {
  stopping = true
  const running = () => children.filter((child) => child.exitCode === null && child.signalCode === null)
  for (const child of running()) child.kill('SIGTERM')
  const since = Date.now()
  const check = setInterval(() => {
    if (running().length && Date.now() - since < grace) return
    // The gateway waits for its background work (memory updates, a run still streaming) on the way
    // out; uvicorn gives that 5 s (--timeout-graceful-shutdown). What is left after that goes.
    for (const child of running()) child.kill('SIGKILL')
    clearInterval(check)
    setTimeout(() => process.exit(code), 100)
  }, 100)
}

function stopOnSignals() {
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => stopAndExit(0))
}

/** The environment of both children: the bundled Python first on PATH, the system's libraries on NixOS. */
function childEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const libs = systemLibraries()
  return {
    ...process.env,
    PATH: [join(dist, 'python', 'bin'), process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin'].join(':'),
    TMPDIR: join(appData, 'tmp'),
    ...(libs && { LD_LIBRARY_PATH: [process.env.LD_LIBRARY_PATH, libs].filter(Boolean).join(':') }),
    ...extra,
  }
}

async function waitFor(what: string, check: () => Promise<boolean>, seconds: number) {
  const until = Date.now() + seconds * 1000
  while (!(await check())) {
    if (Date.now() > until) throw new Error(`${what} did not come up within ${seconds} s`)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

/** DeerFlow's gateway (FastAPI + LangGraph) on the bundled Python. */
async function startGateway() {
  const at = await freePort()
  start(
    join(dist, 'python', 'bin', 'python3.12'),
    ['-m', 'uvicorn', 'app.gateway.app:app', '--host', '127.0.0.1', '--port', String(at), '--no-access-log',
      '--timeout-graceful-shutdown', '5'],
    'gateway',
    {
      cwd: appData,
      env: childEnv({
        PYTHONPATH: join(dist, 'backend'),
        // The package is read-only, and ships compiled bytecode.
        PYTHONDONTWRITEBYTECODE: '1',
        PYTHONUNBUFFERED: '1',
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
        DEER_FLOW_PROJECT_ROOT: appData,
        DEER_FLOW_HOME: join(appData, '.deer-flow'),
        DEER_FLOW_CONFIG_PATH: configFile,
        // The window's origin (the gateway lets auth requests through from its own origin anyway,
        // as it sees it through the Host header this router passes on).
        GATEWAY_CORS_ORIGINS: 'http://acde.local',
        // The commands the agent runs inherit this environment. An app's sandbox on Dopame OS has
        // no DNS: the network is the runtime's proxy, given in HTTP(S)_PROXY. Python and curl use
        // it, but Node's own fetch only does with this set (Node 22.21 / 24.5 and later), so the
        // chart skill's `node scripts/generate.js` failed with EAI_AGAIN.
        NODE_USE_ENV_PROXY: '1',
      }),
    },
  )
  await waitFor('the gateway', () => healthy(at), 180)
  return at
}

function healthy(at: number) {
  return new Promise<boolean>((resolve) => {
    const request = http.get({ host: '127.0.0.1', port: at, path: '/health', timeout: 2000 }, (response) => {
      response.resume()
      resolve(response.statusCode === 200)
    })
    request.on('error', () => resolve(false))
    request.on('timeout', () => request.destroy())
  })
}

/** DeerFlow's web client: the Next.js standalone server, on Bun. */
async function startWeb(gateway: number) {
  const at = await freePort()
  const web = join(dist, 'web')
  start(process.execPath, ['--no-install', join(web, 'server.js')], 'web', {
    cwd: web,
    env: childEnv({
      NODE_ENV: 'production',
      PORT: String(at),
      HOSTNAME: '127.0.0.1',
      NEXT_TELEMETRY_DISABLED: '1',
      // Where the web client's server side reaches the gateway (src/core/auth/gateway-config.ts).
      DEER_FLOW_INTERNAL_GATEWAY_BASE_URL: `http://127.0.0.1:${gateway}`,
    }),
  })
  await waitFor('the web client', () => listens(at), 60)
  return at
}

/** Which server a request goes to, and with which path (DeerFlow's nginx config, docker/nginx). */
function route(path: string): { to: 'gateway' | 'web'; path: string } {
  if (path === '/api/langgraph' || path.startsWith('/api/langgraph/') || path.startsWith('/api/langgraph?')) {
    return { to: 'gateway', path: `/api${path.slice('/api/langgraph'.length)}` }
  }
  if (path === '/api/docs' || path.startsWith('/api/docs/') || path.startsWith('/api/docs?')) {
    return { to: 'gateway', path: `/docs${path.slice('/api/docs'.length)}` }
  }
  if (path === '/api/redoc' || path.startsWith('/api/redoc?')) return { to: 'gateway', path: `/redoc${path.slice('/api/redoc'.length)}` }
  if (path.startsWith('/api/') || path === '/api' || path.startsWith('/openapi.json') || path === '/health' || path.startsWith('/health?')) {
    return { to: 'gateway', path }
  }
  return { to: 'web', path }
}

/**
 * Whether the request is the window loading a page (not a fetch of the page's own: those ask for
 * JSON, an event stream or, from Next.js's router, an RSC payload).
 */
function isPageLoad(request: http.IncomingMessage) {
  if (request.method !== 'GET' || request.headers.rsc || request.headers['next-router-prefetch']) return false
  const dest = request.headers['sec-fetch-dest']
  if (dest) return dest === 'document'
  return /text\/html/.test(request.headers.accept ?? '')
}

/**
 * A redirect. For a page load the window gets a page that moves on with location.replace() rather
 * than an HTTP redirect: the Dopame OS window (acde 1.1) follows an HTTP redirect without changing
 * its location, so the page then runs at the address it asked for (/workspace showing what
 * /workspace/chats/new rendered, / showing the sign-in page) and Next.js's router, which goes by
 * location, takes the next step from the wrong page (signing up did not leave the form). Cookies set
 * with the redirect (a sign-in) are kept.
 */
function redirect(response: http.ServerResponse, location: string, pageLoad: boolean, cookies?: string[]) {
  const headers: http.OutgoingHttpHeaders = { 'cache-control': 'no-store', ...(cookies && { 'set-cookie': cookies }) }
  if (!pageLoad) {
    response.writeHead(307, { ...headers, location })
    return response.end()
  }
  const to = JSON.stringify(location).replace(/</g, '\\u003c')
  response.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8' })
  response.end(`<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>DeerFlow</title>` +
    `<script>location.replace(${to})</script>`)
}

/**
 * What is added to each page, for the Dopame OS window (acde 1.1), which differs from a browser in
 * six ways that DeerFlow's pages run into:
 *
 * - It leaves the stacking context a backdrop-filter makes out of hit testing (it does draw it). The
 *   sign-in and first-account pages put an animated background (a layer over the whole page) under
 *   the form's card, which only its backdrop-filter lifts above it, so every click on the form landed
 *   on the background and the form could not be used with the mouse. The background is decoration
 *   (its canvas already has pointer-events: none): it is taken out of hit testing.
 * - It does not lay out again what is added later inside a display: table box: the list on the
 *   conversations page (Radix's scroll area wraps its content in such a box) came after the page,
 *   once the list was fetched, and stayed 0x0, an empty page. The wrapper is made a plain block, as
 *   is commonly done for Radix's scroll area anyway (the areas here scroll up and down only).
 * - It has no document.adoptedStyleSheets: the resizable panels (react-resizable-panels) push a
 *   style sheet for the cursor there on every pointer move, and threw each time. An empty list
 *   takes it (the cursor over a panel divider stays the arrow).
 * - A <link rel="preload" as="style"> added by a script never fires load or error. React waits for
 *   those before it shows a page whose style sheets the current page does not have yet, so going
 *   from the sign-in page to the workspace (which has two more) never happened: signing in or
 *   setting up the first account left the form on the screen. The script fetches each such preload
 *   itself (from the browser's cache when it is there) and fires the event the window does not.
 * - Animation.startTime of the Web Animations API can only be read (a browser lets it be set too).
 *   The animation library of the pages (motion) sets it, and each time that was an uncaught
 *   TypeError ("Cannot set property startTime of #<Animation> which has only a getter"). A setter
 *   is added that does what setting it does in a browser while the animation runs: the current time
 *   becomes the timeline's time since then, times the playback rate (currentTime can be set here).
 * - It draws everything on the processor, and the greeting of a new chat (你好，欢迎回来！) has a
 *   gradient that moves forever (animate-aurora: text clipped to a moving background). Redrawing
 *   it kept the window's web thread at about 56% of a core for as long as the page was open, and
 *   the first open after a start was then often met with the system's 「DeerFlow 没有响应」. The
 *   window also draws the clipped background's edges as two lines. The greeting is plain text, in
 *   the page's colour, and stands still.
 */
const shim = Buffer.from(
  '<style data-dopame-os>[class*="mask-[url(/images/deer.svg)]"]{pointer-events:none}' +
    '[data-radix-scroll-area-viewport]>div{display:block!important}' +
    '.animate-aurora{animation:none!important;background:none!important;-webkit-text-fill-color:currentColor!important;color:inherit!important}</style>' +
    '<script data-dopame-os>(function(){' +
    'if(!("adoptedStyleSheets" in Document.prototype))Object.defineProperty(Document.prototype,"adoptedStyleSheets",{configurable:true,' +
    'get:function(){return this.__dopameSheets||(this.__dopameSheets=[])},set:function(v){this.__dopameSheets=v}});' +
    'function done(l,ok){if(l.__dopame)return;l.__dopame=1;l.dispatchEvent(new Event(ok?"load":"error"))}' +
    'function see(n){if(n.nodeName!=="LINK"||(n.getAttribute("rel")||"").toLowerCase()!=="preload"||(n.getAttribute("as")||"").toLowerCase()!=="style"||n.__dopameSeen)return;n.__dopameSeen=1;' +
    'n.addEventListener("load",function(){n.__dopame=1});n.addEventListener("error",function(){n.__dopame=1});' +
    'fetch(n.href,{credentials:"same-origin"}).then(function(r){done(n,r.ok)},function(){done(n,false)})}' +
    'new MutationObserver(function(ms){ms.forEach(function(m){m.addedNodes.forEach(see)})}).observe(document.documentElement,{childList:true,subtree:true})' +
    ';var st=window.Animation&&Object.getOwnPropertyDescriptor(Animation.prototype,"startTime");' +
    'if(st&&st.get&&!st.set)Object.defineProperty(Animation.prototype,"startTime",{configurable:true,enumerable:st.enumerable,get:st.get,' +
    'set:function(v){var t=this.timeline&&this.timeline.currentTime;if(v==null||t==null)return;try{this.currentTime=(t-v)*(this.playbackRate||1)}catch(e){}}})' +
    '})()</script>',
)

/**
 * Then what the window does with the rest of the system, in every page:
 * - src/window/actions.js: the actions declared in acde.config.jsonc, which the system agent and
 *   other agents call (ask, analyze_files, follow_up, list_conversations, read_conversation,
 *   save_file, export_word, open_conversation), done through the same HTTP API the window uses.
 * - src/window/word.js: a conversation as a Word document (.docx), for export_word and the 导出为 Word
 *   item desktop.js adds to DeerFlow's 导出 menus and the window's menu.
 * - src/window/desktop.js: downloads written into 下载 (a Dopame window saves none), files opened
 *   with DeerFlow put into a new chat's message box, names for the buttons that have none.
 * And on a system whose file dialog does not come up, a list of the person's folders in its place
 * (src/window/file-list.js, which says why). That is the NixOS-based image (the one with nix-ld,
 * see systemLibraries()): there the window's request for the dialog fails ("no FileChooser portal")
 * and nothing could be uploaded. DEERFLOW_FILE_LIST=own or system chooses either way.
 */
let pageShim = shim
function preparePageShim() {
  const script = (name: string, attribute: string) =>
    Buffer.from(`<script data-dopame-os ${attribute}>${readFileSync(join(root, 'src', 'window', name), 'utf8').replace(/<\/script/gi, '<\\/script')}</script>`)
  const parts = [shim, script('word.js', 'data-word'), script('actions.js', 'data-actions'), script('desktop.js', 'data-desktop')]
  const mode = process.env.DEERFLOW_FILE_LIST ?? (systemLibraries() ? 'own' : 'system')
  if (mode === 'own') {
    parts.push(script('file-list.js', 'data-file-list="own"'))
    log('this system has no file dialog for apps: the pages get a list of Documents, Downloads and Desktop instead')
  }
  pageShim = Buffer.concat(parts)
}

/** Passes a page on with the shim put in before </head>. */
function withShim(answer: http.IncomingMessage, response: http.ServerResponse) {
  const headers = { ...answer.headers }
  delete headers['content-length']
  response.writeHead(answer.statusCode ?? 200, answer.statusMessage, headers)
  response.flushHeaders()
  const mark = Buffer.from('</head>')
  let carry = Buffer.alloc(0)
  let done = false
  answer.on('data', (chunk: Buffer) => {
    if (done) return void response.write(chunk)
    const text = Buffer.concat([carry, chunk])
    const at = text.indexOf(mark)
    if (at < 0) {
      // Keep the end back, in case </head> is split between two chunks.
      const keep = Math.min(mark.length - 1, text.length)
      response.write(text.subarray(0, text.length - keep))
      carry = text.subarray(text.length - keep)
      return
    }
    done = true
    response.write(Buffer.concat([text.subarray(0, at), pageShim, text.subarray(at)]))
  })
  answer.on('end', () => response.end(done ? undefined : carry))
  answer.on('error', () => response.destroy())
}

/**
 * The router: an HTTP server in front of the two, passing each request on as it comes (the
 * conversation's server-sent events too: nothing is buffered) and WebSocket upgrades as a byte relay.
 */
function router(gateway: number, web: number) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 64 })
  const server = http.createServer((request, response) => {
    const pageLoad = isPageLoad(request)
    // The window opens /: DeerFlow's page there is its project website (a landing page with links to
    // GitHub); the app is the workspace.
    if ((request.method === 'GET' || request.method === 'HEAD') && /^\/(\?|$)/.test(request.url ?? '/')) {
      // Next.js's router going to / (signing out does): an answer that is not a page's data makes
      // it load / as a page, which comes here again and goes on to the workspace (and the sign-in
      // page). Sent on to /workspace instead, it showed the workspace's data under / half-way
      // through and stopped on an empty page.
      if (request.headers.rsc) {
        response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        return response.end('DeerFlow on Dopame OS: / is the workspace')
      }
      return redirect(response, `/workspace${(request.url ?? '/').slice(1)}`, pageLoad)
    }
    const target = route(request.url ?? '/')
    const headers = { ...request.headers }
    // A page comes back uncompressed, so withShim() can add to it (it is local: nothing to save).
    if (pageLoad) delete headers['accept-encoding']
    headers['x-forwarded-proto'] = 'http'
    headers['x-forwarded-for'] = '127.0.0.1'
    const upstream = http.request(
      {
        host: '127.0.0.1',
        port: target.to === 'gateway' ? gateway : web,
        method: request.method,
        path: target.path,
        headers,
        agent,
      },
      (answer) => {
        const location = answer.headers.location
        if (pageLoad && location && answer.statusCode && answer.statusCode >= 301 && answer.statusCode <= 308) {
          answer.resume()
          return redirect(response, location, true, answer.headers['set-cookie'])
        }
        if (pageLoad && /^text\/html/.test(answer.headers['content-type'] ?? '')) return withShim(answer, response)
        response.writeHead(answer.statusCode ?? 502, answer.statusMessage, answer.rawHeaders)
        response.flushHeaders()
        answer.pipe(response)
        answer.on('error', () => response.destroy())
      },
    )
    upstream.on('error', (error) => {
      if (response.headersSent) return response.destroy()
      response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(`DeerFlow's ${target.to} did not answer: ${error.message}`)
    })
    request.pipe(upstream)
    response.on('close', () => {
      if (!response.writableFinished) upstream.destroy()
    })
  })
  server.on('upgrade', (request, client, head) => {
    const target = route(request.url ?? '/')
    const upstream = net.connect(target.to === 'gateway' ? gateway : web, '127.0.0.1', () => {
      const lines = [`${request.method} ${target.path} HTTP/${request.httpVersion}`]
      for (let i = 0; i < request.rawHeaders.length; i += 2) lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`)
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`)
      if (head?.length) upstream.write(head)
      relay(client as net.Socket, upstream)
    })
    upstream.on('error', () => client.destroy())
  })
  // Requests the agent streams for minutes: no timeouts here.
  server.requestTimeout = 0
  server.headersTimeout = 0
  server.keepAliveTimeout = 65_000
  return server
}

// Where the front finds the engine: socket files in the data directory (or the temporary directory
// when that path is too long for a socket file's name).
//   engine.sock         a sign of life of the engine (process numbers do not do: every sandbox
//                       counts from 1 again)
//   http.sock           the router
//   front-<random>.sock a sign of life of each front
// Not in the app's socket directory (ACDE_APP_SOCKETS): the Dopame OS of 2026-12-03 empties that
// each time it starts the backend.
const sockets = join(tmpdir(), `deer-flow-${createHash('sha256').update(appData).digest('hex').slice(0, 12)}`)
const shared = Buffer.byteLength(join(appData, 'run', 'front-00000000.sock')) <= 100 ? join(appData, 'run') : sockets
const engineSocket = join(shared, 'engine.sock')
const httpSocket = join(shared, 'http.sock')
const frontSocket = join(shared, `front-${randomBytes(4).toString('hex')}.sock`)

/** Whether a process listens on the socket file. */
function answers(path: string) {
  return new Promise<boolean>((resolve) => {
    const socket = net.connect(path)
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', (error: NodeJS.ErrnoException) => resolve(error.code !== 'ENOENT' && error.code !== 'ECONNREFUSED'))
  })
}

// Kept here: Bun closes a server nothing refers to any more once the garbage collector finds it.
const kept: net.Server[] = []
const hangUp = (connection: net.Socket) => connection.on('error', () => {}).end()

/** Passes a connection on, byte for byte, both ways. */
function relay(client: net.Socket, server: net.Socket) {
  client.on('error', () => server.destroy()).on('close', () => server.destroy())
  server.on('error', () => client.destroy()).on('close', () => client.end())
  client.pipe(server)
  server.pipe(client)
}

/** Listens on the socket file; false when a live process does already. */
async function listenOn(path: string, replace = false, server: net.Server = net.createServer(hangUp)) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (replace || (attempt > 0 && !(await answers(path)))) {
      try {
        unlinkSync(path)
      } catch {}
    }
    const listening = await new Promise<boolean>((resolve) => {
      server.once('error', () => resolve(false))
      server.listen(path, () => resolve(true))
    })
    if (listening) {
      kept.push(server)
      return true
    }
    if (await answers(path)) return false
  }
  return false
}

/** How many fronts run (the socket files of fronts that are gone are cleared away). */
async function fronts() {
  let found = 0
  for (const name of readdirSync(shared)) {
    if (!/^front-\w+\.sock$/.test(name)) continue
    if (await answers(join(shared, name))) found++
    else {
      try {
        unlinkSync(join(shared, name))
      } catch {}
    }
  }
  return found
}

/** The gateway, the web client and the router. */
async function engine() {
  const detached = process.env.DEERFLOW_ROLE === 'engine'
  ensureDir(sockets)
  ensureDir(shared)
  ensureLoader()
  if (detached) {
    if (!(await listenOn(engineSocket))) {
      log('another engine runs: leaving')
      return
    }
    if (existsSync(logFile) && statSync(logFile).size > 20 * 1024 * 1024) truncateSync(logFile, 0)
  }
  stopOnSignals()
  prepareData()
  log(`DeerFlow ${readFileSync(join(dist, 'UPSTREAM_COMMIT'), 'utf8').trim().slice(0, 7)} from ${dist}; data in ${appData}`)
  const since = Date.now()
  const gateway = await startGateway()
  log(`gateway ready on 127.0.0.1:${gateway} (${((Date.now() - since) / 1000).toFixed(1)} s)`)
  const web = await startWeb(gateway)
  log(`web client ready on 127.0.0.1:${web}`)
  preparePageShim()
  const server = router(gateway, web)
  if (!detached) {
    server.listen(port, () => log(`DeerFlow ready on port ${port}`))
    return
  }
  await listenOn(httpSocket, true, server)
  log(`DeerFlow ready (${((Date.now() - since) / 1000).toFixed(1)} s)`)
  // Stop (cleanly) once no window has had a front for 30 s.
  let missed = 0
  setInterval(async () => {
    missed = (await fronts()) > 0 ? 0 : missed + 1
    if (missed < 3) return
    log('no front for 30 s: stopping')
    stopAndExit(0)
  }, 10_000).unref()
}

/** Starts the engine unless it runs (or this front started it a moment ago). */
let spawnedAt = 0
async function ensureEngine() {
  if (Date.now() - spawnedAt < 10_000 || (await answers(engineSocket))) return
  spawnedAt = Date.now()
  ensureDir(appData)
  // Its log is a file: the engine outlives the front, and with it the front's output.
  const out = openSync(logFile, 'a', 0o600)
  const child = spawn(process.execPath, ['--no-install', fileURLToPath(import.meta.url)], {
    detached: true,
    stdio: ['ignore', out, out],
    env: { ...process.env, DEERFLOW_ROLE: 'engine' },
    cwd: appData,
  })
  closeSync(out)
  child.unref()
  log(`engine started (pid ${child.pid}); its log: ${logFile}`)
}

const pageStyle = `
body{margin:0;height:100vh;display:grid;place-items:center;font:15px/1.6 system-ui,sans-serif;color:#1f1d26;background:#fff}
main{text-align:center;padding:24px;max-width:520px}
.spinner{width:28px;height:28px;margin:0 auto 20px;border:3px solid #e4e2ec;border-top-color:#5b5770;border-radius:50%;animation:spin .9s linear infinite}
h1{margin:0 0 6px;font-size:17px;font-weight:600}p{margin:0;color:#6b6878;font-size:13px}
@keyframes spin{to{transform:rotate(360deg)}}
@media (prefers-color-scheme:dark){body{color:#e8e6f0;background:#1f1d26}.spinner{border-color:#3a3746;border-top-color:#b9b5cc}p{color:#a29fb2}}`

function respond(socket: net.Socket, status: string, type: string, body: string, headers = '') {
  socket.end(
    `HTTP/1.1 ${status}\r\ncontent-type: ${type}; charset=utf-8\r\ncache-control: no-store\r\n${headers}` +
      `connection: close\r\ncontent-length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
  )
}

/** A page shown while the engine starts; it loads itself again until DeerFlow answers. */
function startingPage(socket: net.Socket, request: string) {
  const ZH = ['DeerFlow 正在启动…', '约 10–20 秒。']
  const EN = ['Starting DeerFlow…', 'About 10 to 20 seconds.']
  const zh = /^accept-language:\s*zh/im.test(request)
  const [title, detail] = zh ? ZH : EN
  // Dopame's window sends no Accept-Language, so the page also goes by the window's own language.
  const pick = `if(/^zh/i.test(navigator.language||'')){document.documentElement.lang='zh';` +
    `document.querySelector('h1').textContent=${JSON.stringify(ZH[0])};` +
    `document.querySelector('main p').textContent=${JSON.stringify(ZH[1])};` +
    `document.querySelector('[role=progressbar]').setAttribute('aria-label',${JSON.stringify(ZH[0])})}`
  respond(socket, '503 Service Unavailable', 'text/html', `<!doctype html>
<html lang="${zh ? 'zh' : 'en'}"><head><meta charset="utf-8"><meta name="color-scheme" content="light dark">
<title>DeerFlow</title>
<style>${pageStyle}</style></head>
<body><main><div class="spinner" role="progressbar" aria-label="${title}"></div><h1>${title}</h1><p>${detail}</p></main>
<script>${pick};window.__dopameStarting=true;setInterval(() => { if (!window.__dopameBusy) location.reload() }, 2000)</script>${startingScripts()}</body></html>`, 'retry-after: 2\r\n')
}

/**
 * The starting page has the actions and the open-file handling too (src/window/actions.js, desktop.js):
 * an agent's call or a file opened with DeerFlow while it is not running opens the window on this
 * page, and the call must find its handler within 10 s. Its requests to DeerFlow wait here for the
 * engine (above); the page does not load itself again while one is in progress.
 */
let starting: string | undefined
function startingScripts() {
  starting ??= ['word.js', 'actions.js', 'desktop.js']
    .map((name) => `<script data-dopame-os>${readFileSync(join(root, 'src', 'window', name), 'utf8').replace(/<\/script/gi, '<\\/script')}</script>`)
    .join('')
  return starting
}

/** Listens on PORT and passes each connection on to the engine, starting it when needed. */
async function front() {
  ensureDir(shared)
  ensureDir(sockets)
  await ensureEngine()
  await listenOn(frontSocket, true)
  const server = net.createServer((client) => {
    const since = Date.now()
    const early: Buffer[] = []
    const hold = (chunk: Buffer) => early.push(chunk)
    client.on('data', hold)
    client.on('error', () => client.destroy())
    const connect = () => {
      if (client.destroyed) return
      const upstream = net.connect(httpSocket)
      upstream.once('connect', () => {
        upstream.removeAllListeners('error')
        client.off('data', hold)
        for (const chunk of early) upstream.write(chunk)
        relay(client, upstream)
      })
      upstream.once('error', () => {
        upstream.destroy()
        if (client.destroyed) return
        void ensureEngine()
        // A page load gets the "starting" page after a second, so the window shows something;
        // everything else waits for the engine.
        const request = Buffer.concat(early).toString('latin1')
        if (Date.now() - since > 1000 && /^GET /.test(request) && /^accept:[^\r\n]*text\/html/im.test(request)) {
          startingPage(client, request)
        } else if (Date.now() - since > 300_000) {
          client.destroy()
        } else {
          setTimeout(connect, 250)
        }
      })
    }
    connect()
  })
  server.listen(port)
}

const role = !process.env.ACDE_APP_ID || process.env.DEERFLOW_ROLE === 'engine' ? engine : front
Promise.resolve()
  .then(role)
  .catch((error) => {
    console.error(`[deer-flow-host] ${error instanceof Error ? error.stack : error}`)
    stopAndExit(1)
  })
