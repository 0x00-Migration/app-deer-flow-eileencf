// DeerFlow on Dopame OS: the actions the system agent (总管) and other agents can call, declared in
// acde.config.jsonc ("actions") and handled here, in the window's page. Put into every page by
// src/server.ts (an inline <script data-dopame-os data-actions>); plain browser JavaScript.
//
// Each handler does what the person does in the window, through the same HTTP API the window uses
// (DeerFlow's gateway on the window's origin, signed in with the window's cookie): a new conversation,
// files uploaded into it, a run of the agent, the conversation list, the messages, a file the agent
// wrote. So a conversation an agent starts is an ordinary conversation: it is in the sidebar, the
// person can open it and go on. Nothing of DeerFlow's is changed.
//
// Signed out (the first-account or sign-in page is on the screen), the calls answer signed_out and
// say so. A run that goes on reports progress (the steps the agent takes) and stops when the call is
// cancelled.
;(() => {
  if (window.__dopameActions) return
  window.__dopameActions = true

  const PLACES = { documents: '文档', downloads: '下载', desktop: '桌面' }
  const MODES = ['flash', 'thinking', 'pro', 'ultra']
  const ANSWER_CHARS = 12000
  const POLL_MS = 1500
  const TOOL_WORDS = {
    web_search: '搜索网页', web_fetch: '读网页', bash: '运行命令', python: '运行 Python', write_file: '写文件',
    read_file: '读文件', str_replace: '改文件', ls: '看文件夹', glob: '找文件', grep: '搜文件内容', present_files: '展示文件',
    task: '分派子任务', write_todos: '列计划', ask_clarification: '提问', view_image: '看图片', image_search: '搜图片',
  }

  class Fail extends Error {
    constructor(code, message) {
      super(message)
      this.code = code
    }
  }

  const csrf = () => {
    const found = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]*)/)
    return found ? decodeURIComponent(found[1]) : ''
  }

  /** A call to DeerFlow's API, as the window makes it. */
  async function api(path, { method = 'GET', json, body, signal } = {}) {
    const headers = {}
    if (method !== 'GET') headers['x-csrf-token'] = csrf()
    if (json !== undefined) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(json)
    }
    let response
    try {
      response = await fetch(path, { method, headers, body, signal, credentials: 'same-origin' })
    } catch (error) {
      if (signal && signal.aborted) throw error
      throw new Fail('unavailable', `DeerFlow 的服务没有回应（${error && error.message}），稍后再试`)
    }
    // Signed out: 401, or for a write 403 (no CSRF cookie without a session).
    if (response.status === 401 || (response.status === 403 && !csrf())) throw new Fail('signed_out', '还没登录 DeerFlow：请先在 DeerFlow 窗口里登录（第一次用先建管理员账号），再调用')
    if (!response.ok) {
      const text = (await response.text().catch(() => '')).slice(0, 300)
      if (response.status === 404) throw new Fail('not_found', `没有找到（${path.split('?')[0]}）：${text}`)
      if (response.status === 409) throw new Fail('busy', `这个对话里智能体还在做上一件事，等它做完再问：${text}`)
      throw new Fail('failed', `DeerFlow 回答 ${response.status}：${text}`)
    }
    return response
  }
  const getJson = async (path, init) => (await api(path, init)).json()

  const pause = (ms, signal) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms)
      if (signal) signal.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true })
    })

  // ---- arguments (untrusted: checked here) ----
  const text = (value, name, max = 8000) => {
    if (typeof value !== 'string' || !value.trim()) throw new Fail('bad_args', `${name} 要是一段非空的文字`)
    if (value.length > max) throw new Fail('bad_args', `${name} 太长（至多 ${max} 个字符）`)
    return value.trim()
  }
  const conversationId = (value) => {
    if (typeof value !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(value)) throw new Fail('bad_args', 'conversation_id 要是 list_conversations 或之前的回答给出的对话编号')
    return value
  }
  const modeOf = (value) => {
    if (value === undefined || value === null) return undefined
    if (!MODES.includes(value)) throw new Fail('bad_args', `mode 只能是 ${MODES.join(' / ')}`)
    return value
  }
  const relativePath = (value, name) => {
    const path = text(value, name, 1024).replace(/^\/+/, '')
    if (path.split('/').some((part) => part === '..' || part === '')) throw new Fail('bad_args', `${name} 要是文件夹里的相对路径，不能有 ..`)
    return path
  }
  const placeOf = (value, name = 'folder') => {
    const place = value === undefined ? 'documents' : value
    if (!(place in PLACES)) throw new Fail('bad_args', `${name} 只能是 ${Object.keys(PLACES).join(' / ')}`)
    return place
  }

  // ---- runs ----

  /** The model and mode the window uses (its local settings), as the window sends them with a message. */
  async function runContext(thread, mode) {
    let settings = {}
    try {
      settings = (JSON.parse(localStorage.getItem('deerflow.local-settings') || '{}') || {}).context || {}
    } catch {}
    let model = typeof settings.model_name === 'string' ? settings.model_name : undefined
    let thinking = true
    try {
      const { models = [] } = await getJson('/api/models')
      const chosen = models.find((m) => m.name === model) || models[0]
      if (chosen) {
        model = chosen.name
        thinking = chosen.supports_thinking !== false && (chosen.reasoning ? chosen.reasoning.thinking !== 'unsupported' : true)
      }
    } catch (error) {
      if (error instanceof Fail && error.code === 'signed_out') throw error
    }
    if (!model) throw new Fail('no_model', '还没配置模型：按 DeerFlow 的 README「配置模型」填好模型地址')
    const picked = mode || (MODES.includes(settings.mode) ? settings.mode : thinking ? 'thinking' : 'flash')
    return {
      model_name: model,
      mode: picked,
      thinking_enabled: picked !== 'flash' && thinking,
      is_plan_mode: picked === 'pro' || picked === 'ultra',
      subagent_enabled: picked === 'ultra',
      thread_id: thread,
      locale: /^zh/i.test(navigator.language || '') ? 'zh-CN' : 'en-US',
    }
  }

  const words = (content) =>
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((part) => (typeof part === 'string' ? part : part && part.type === 'text' ? part.text || '' : '')).join('')
        : ''
  const clip = (value, max = ANSWER_CHARS) => (value.length > max ? `${value.slice(0, max)}\n…（后面还有 ${value.length - max} 个字符，打开对话看全文）` : value)

  /** Runs the agent once in a conversation and waits for it; reports its steps as progress. */
  async function runAgent(thread, content, files, mode, call) {
    const context = await runContext(thread, mode)
    const message = { role: 'user', content }
    if (files && files.length) message.additional_kwargs = { files }
    const { mode: _mode, ...sent } = context
    const run = await getJson(`/api/langgraph/threads/${thread}/runs`, {
      method: 'POST',
      json: { assistant_id: 'lead_agent', input: { messages: [message] }, context: sent },
    })
    const runId = run.run_id
    const cancel = () => api(`/api/langgraph/threads/${thread}/runs/${runId}/cancel?action=interrupt`, { method: 'POST' }).catch(() => {})
    call.signal.addEventListener('abort', cancel, { once: true })
    call.progress(0.05, `已交给智能体（${context.mode} 模式）`)

    let after = 0
    let steps = 0
    let status = run.status
    const seen = []
    while (status === 'pending' || status === 'running') {
      await pause(POLL_MS, call.signal)
      const events = await getJson(`/api/threads/${thread}/messages?limit=200${after ? `&after_seq=${after}` : ''}`, { signal: call.signal }).catch((error) => {
        if (call.signal.aborted) throw error
        return []
      })
      for (const event of Array.isArray(events) ? events : []) {
        if (typeof event.seq === 'number') after = Math.max(after, event.seq)
        if (event.run_id !== runId) continue
        const calls = (event.content && event.content.tool_calls) || []
        for (const tool of calls) {
          steps++
          seen.push(TOOL_WORDS[tool.name] || tool.name)
        }
      }
      if (seen.length) call.progress(Math.min(0.9, 0.1 + steps / (steps + 6)), `第 ${steps} 步：${seen.at(-1)}`)
      status = (await getJson(`/api/langgraph/threads/${thread}/runs/${runId}`, { signal: call.signal })).status
    }
    call.signal.removeEventListener('abort', cancel)
    if (status !== 'success') throw new Fail('run_failed', `智能体没有做完（${status}）；打开这个对话（conversation_id ${thread}）可以看到做到了哪里`)

    // The answer: the agent's last message of this run that is not a tool call.
    const events = await getJson(`/api/threads/${thread}/messages?limit=200`)
    let answer = ''
    for (const event of Array.isArray(events) ? events : []) {
      if (event.run_id !== runId || !event.content || event.content.type !== 'ai') continue
      const said = words(event.content.content).trim()
      if (said && !(event.content.tool_calls || []).length) answer = said
    }
    return { answer, steps, mode: context.mode }
  }

  async function threadState(thread) {
    const state = await getJson(`/api/langgraph/threads/${thread}`)
    const values = state.values || {}
    return { title: values.title || '', files: Array.isArray(values.artifacts) ? values.artifacts.filter((p) => typeof p === 'string') : [] }
  }
  const fileEntry = (path) => ({ name: path.split('/').pop(), path })

  async function newConversation() {
    const made = await getJson('/api/langgraph/threads', { method: 'POST', json: { metadata: {} } })
    if (!made.thread_id) throw new Fail('failed', 'DeerFlow 没有建出新对话')
    return made.thread_id
  }

  /** Runs, then answers what came of it: the answer, the files the agent wrote this time, where to look. */
  async function askIn(thread, question, files, mode, call) {
    const before = new Set((await threadState(thread)).files)
    const { answer, steps, mode: used } = await runAgent(thread, question, files, mode, call)
    const after = await threadState(thread)
    const made = after.files.filter((p) => !before.has(p)).map(fileEntry)
    call.progress(1, '做完了')
    return {
      ok: true,
      output: {
        conversation_id: thread,
        title: after.title,
        answer: clip(answer || '（智能体这次没有文字回答，看 files 或打开对话）'),
        files: made,
        steps,
        mode: used,
        note: made.length
          ? '文件在这个对话的文件面板里；save_file 可以把它们存进「文档」等文件夹'
          : '在 DeerFlow 窗口左侧的对话列表里可以打开这个对话、接着问',
      },
    }
  }

  // ---- the actions ----

  const handlers = {
    async ask(args, call) {
      const question = text(args.question, 'question')
      const mode = modeOf(args.mode)
      call.progress(0, '新建对话')
      return askIn(await newConversation(), question, [], mode, call)
    },

    async analyze_files(args, call) {
      const question = text(args.question, 'question')
      const mode = modeOf(args.mode)
      if (!Array.isArray(args.files) || !args.files.length || args.files.length > 10) throw new Fail('bad_args', 'files 要列出 1 到 10 个文件')
      const wanted = args.files.map((file, i) => {
        if (!file || typeof file !== 'object') throw new Fail('bad_args', `files[${i}] 要是 {folder, path}`)
        return { place: placeOf(file.folder, `files[${i}].folder`), path: relativePath(file.path, `files[${i}].path`) }
      })
      let fs
      try {
        ;({ fs } = await import('acde:fs'))
      } catch (error) {
        throw new Fail('no_folders', `读不了文件夹：${error && error.message}`)
      }
      call.progress(0, `读取 ${wanted.length} 个文件`)
      const form = new FormData()
      for (const { place, path } of wanted) {
        let data
        try {
          ;({ data } = await fs.readBytes(place, path))
        } catch (error) {
          throw new Fail('not_found', `「${PLACES[place]}」里读不到 ${path}：${error && error.message}`)
        }
        form.append('files', new File([data], path.split('/').pop()))
      }
      const thread = await newConversation()
      call.progress(0.02, '上传到新对话')
      const uploaded = await getJson(`/api/threads/${thread}/uploads`, { method: 'POST', body: form })
      const files = (uploaded.files || []).map((f) => ({ filename: f.filename, size: f.size, path: f.virtual_path, status: 'uploaded' }))
      if (!files.length) throw new Fail('failed', `DeerFlow 没有收下这些文件：${uploaded.message || ''} ${(uploaded.skipped_files || []).join(', ')}`)
      return askIn(thread, question, files, mode, call)
    },

    async follow_up(args, call) {
      const thread = conversationId(args.conversation_id)
      const question = text(args.question, 'question')
      return askIn(thread, question, [], modeOf(args.mode), call)
    },

    async list_conversations(args) {
      const limit = args.limit === undefined ? 10 : args.limit
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Fail('bad_args', 'limit 要是 1 到 50 的整数')
      const search = args.search === undefined ? '' : text(args.search, 'search', 200).toLowerCase()
      const threads = await getJson('/api/langgraph/threads/search', {
        method: 'POST',
        json: { limit: search ? 200 : limit },
      })
      const rows = (Array.isArray(threads) ? threads : [])
        .map((t) => ({ conversation_id: t.thread_id, title: (t.values && t.values.title) || '（还没有标题）', updated_at: t.updated_at, busy: t.status === 'busy' }))
        .filter((row) => !search || row.title.toLowerCase().includes(search))
        .slice(0, limit)
      return { ok: true, output: { conversations: rows } }
    },

    async read_conversation(args) {
      const thread = conversationId(args.conversation_id)
      const last = args.last === undefined ? 10 : args.last
      if (!Number.isInteger(last) || last < 1 || last > 50) throw new Fail('bad_args', 'last 要是 1 到 50 的整数')
      const events = await getJson(`/api/threads/${thread}/messages?limit=200`)
      const messages = []
      for (const event of Array.isArray(events) ? events : []) {
        const content = event.content
        if (!content || (content.type !== 'human' && content.type !== 'ai')) continue
        const said = words(content.content).trim()
        if (!said || (content.type === 'ai' && (content.tool_calls || []).length)) continue
        messages.push({ role: content.type === 'human' ? 'user' : 'assistant', text: said, at: event.created_at })
      }
      const state = await threadState(thread)
      const kept = messages.slice(-last)
      let budget = ANSWER_CHARS * 2
      for (const m of kept.slice().reverse()) {
        m.text = clip(m.text, Math.max(400, Math.min(budget, ANSWER_CHARS)))
        budget -= m.text.length
      }
      return { ok: true, output: { conversation_id: thread, title: state.title, messages: kept, files: state.files.map(fileEntry) } }
    },

    async save_file(args, call) {
      const thread = conversationId(args.conversation_id)
      const want = text(args.file, 'file', 1024)
      const place = placeOf(args.folder)
      const { files } = await threadState(thread)
      const path = files.find((p) => p === want) || files.find((p) => p.split('/').pop() === want)
      if (!path) throw new Fail('not_found', `这个对话里没有文件 ${want}；有：${files.map((p) => p.split('/').pop()).join('、') || '（没有）'}`)
      call.progress(0.2, '取文件')
      const response = await api(`/api/threads/${thread}/artifacts${path.split('/').map(encodeURIComponent).join('/')}?download=true`)
      const data = new Uint8Array(await response.arrayBuffer())
      const saved = await window.__dopameSave(place, path.split('/').pop(), data)
      return { ok: true, output: { saved_to: `${PLACES[place]}/${saved}`, folder: place, path: saved, size: data.length } }
    },

    async export_word(args, call) {
      const thread = conversationId(args.conversation_id)
      const place = placeOf(args.folder)
      if (!window.__dopameWord) throw new Fail('failed', '这个页面没有带上导出 Word 的脚本')
      call.progress(0.1, '读对话和它的文件')
      const doc = await window.__dopameWord.conversation(thread, (path) => api(path, { signal: call.signal }))
      call.progress(0.8, '存文件')
      const saved = await window.__dopameSave(place, doc.name, doc.data)
      return {
        ok: true,
        output: { saved_to: `${PLACES[place]}/${saved}`, folder: place, path: saved, size: doc.data.length, title: doc.title, questions: doc.turns, pictures: doc.pictures },
      }
    },

    async open_conversation(args) {
      const thread = conversationId(args.conversation_id)
      await threadState(thread)
      // Answer first: going to the page loads a new document, which ends this one.
      setTimeout(() => location.assign(`/workspace/chats/${thread}`), 300)
      return { ok: true, output: { opened: thread } }
    },
  }

  /**
   * Saves bytes into one of the person's folders (in dir there, by default a DeerFlow folder), under a
   * name not yet taken ("report.md", then "report (2).md"); answers the path in the folder. Also used
   * by the page's downloads (src/window/desktop.js), which go straight into 下载.
   */
  window.__dopameSave = async (place, name, data, dir = 'DeerFlow') => {
    const { fs } = await import('acde:fs')
    const safe = (name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180) || 'file'
    const dot = safe.lastIndexOf('.')
    const [stem, ext] = dot > 0 ? [safe.slice(0, dot), safe.slice(dot)] : [safe, '']
    for (let n = 1; n < 1000; n++) {
      const file = n === 1 ? safe : `${stem} (${n})${ext}`
      const path = dir ? `${dir}/${file}` : file
      try {
        await fs.writeFile(place, path, data, { create: 'new', mkdirs: true })
        return path
      } catch (error) {
        const code = error && (error.code || error.name)
        if (!/exist/i.test(String(code)) && !/exist/i.test(String(error && error.message))) throw error
      }
    }
    throw new Fail('failed', `「${PLACES[place]}」里同名文件太多`)
  }

  import('acde:actions')
    .then(({ actions }) => {
      for (const [name, handler] of Object.entries(handlers)) {
        actions.handle(name, async (args, call) => {
          // While a call runs, the "starting" page (src/server.ts) does not load itself again.
          window.__dopameBusy = (window.__dopameBusy || 0) + 1
          try {
            return await handler(args && typeof args === 'object' ? args : {}, call)
          } catch (error) {
            if (call.signal && call.signal.aborted) throw error
            if (error instanceof Fail) return { error: { code: error.code, message: error.message } }
            return { error: { code: 'failed', message: String((error && error.message) || error) } }
          } finally {
            window.__dopameBusy--
          }
        })
      }
    })
    .catch(() => {
      // Not in a Dopame window (no acde:actions): nothing to offer.
    })
})()
