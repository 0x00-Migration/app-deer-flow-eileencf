// DeerFlow on Dopame OS: what the window does with the rest of the system. Put into every page by
// src/server.ts (an inline <script data-dopame-os data-desktop>); plain browser JavaScript.
//
// 1. Downloads land in the person's 下载 folder. DeerFlow downloads a file by opening its address in
//    a new tab (the 下载 buttons of the file panel), or by clicking a link with a download attribute
//    on a Blob (the whole run's files as a zip, a conversation exported as Markdown or JSON, a
//    skill, an agent, the memory). A Dopame window has no tabs and does not save downloads (the
//    platform answers them with 501, "not saving files yet"): the first went to the file in the
//    same window, leaving the workspace; the second did nothing. Here both are fetched and written
//    into 下载 (acde:fs; acde.config.jsonc gives the app that folder), and a note says where.
// 2. Files opened with DeerFlow (the file manager's 打开方式, or `acdev open`): the types listed in
//    acde.config.jsonc's mimeTypes come here as a request; the file is put into the message box of
//    a new chat, as if picked with the paperclip, ready for a question.
// 3. Names for the buttons and links that have none (an icon and nothing else), so that the system
//    agent and a screen reader can tell what they are: the 设置和更多 menu at the foot of the sidebar,
//    the GitHub link at the top of the conversations and scheduled-tasks pages.
// 4. 导出为 Word: an item in DeerFlow's 导出 menus (the conversation's header, and 更多 › 导出 of a
//    conversation in the sidebar) that writes the conversation as a .docx (src/window/word.js) into
//    文档/DeerFlow. DeerFlow itself exports Markdown and JSON only.
// 5. A whole folder handed to DeerFlow (dragged from the file manager into the window, the window
//    menu's 打开文件夹…, or opened with DeerFlow through acde:open): its files go into a new chat's message box; more than ten, or in subfolders, as one
//    <folder>.zip that keeps the folders (the agent unpacks it in its sandbox). Hidden files and
//    node_modules / __pycache__ are left out; at most 500 files, 45 MB.
// 6. The window's menu (文件): 新对话, 打开文件…, 打开文件夹…, 导出为 Word, 做完自动存到「文档」, 设置…;
//    with the desktop it shows in the menu bar at the top of the screen.
// 7. 做完自动存到「文档」 (a check item of that menu, off until chosen): when a run of the agent ends
//    (one the window or an action started), the files it made this time are copied into
//    文档/DeerFlow/<the conversation's title>, and a note says so.
;(() => {
  if (window.__dopameDesktop) return
  window.__dopameDesktop = true
  const zh = /^zh/i.test(navigator.language || '')
  const t = (cn, en) => (zh ? cn : en)

  // ---- a note in the corner ----
  function note(message, action) {
    const box = document.createElement('div')
    box.setAttribute('role', 'status')
    box.setAttribute('data-dopame-os', '')
    box.style.cssText =
      'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:420px;display:flex;gap:12px;align-items:center;' +
      'padding:10px 14px;border-radius:10px;font:13px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25);' +
      (document.documentElement.classList.contains('dark') ? 'background:#26262b;color:#f2f2f2;border:1px solid #3a3a40' : 'background:#fff;color:#1b1b1f;border:1px solid #ddd')
    const text = document.createElement('span')
    text.textContent = message
    box.append(text)
    if (action) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = action.label
      button.style.cssText = 'border:0;border-radius:6px;padding:4px 10px;font:inherit;cursor:pointer;background:#2563eb;color:#fff;flex:none'
      button.addEventListener('click', () => {
        box.remove()
        action.run()
      })
      box.append(button)
    }
    const close = document.createElement('button')
    close.type = 'button'
    close.textContent = '×'
    close.setAttribute('aria-label', t('关闭提示', 'Close'))
    close.style.cssText = 'border:0;background:none;color:inherit;font:16px/1 system-ui;cursor:pointer;opacity:.6;flex:none'
    close.addEventListener('click', () => box.remove())
    box.append(close)
    document.body.append(box)
    setTimeout(() => box.remove(), 12000)
  }

  // ---- 1. downloads ----
  const blobs = new Map()
  const create = URL.createObjectURL
  const revoke = URL.revokeObjectURL
  URL.createObjectURL = function (object) {
    const url = create.call(URL, object)
    if (object instanceof Blob) blobs.set(url, object)
    return url
  }
  URL.revokeObjectURL = function (url) {
    // A page revokes its download's address right after the click; the file is read a moment later.
    setTimeout(() => {
      blobs.delete(url)
      revoke.call(URL, url)
    }, 60000)
  }

  function artifactDownload(href) {
    let url
    try {
      url = new URL(href, location.href)
    } catch {
      return null
    }
    if (url.origin !== location.origin) return null
    if (!/^\/api\/threads\/[^/]+\/(artifacts\/|runs\/[^/]+\/artifacts\/archive)/.test(url.pathname)) return null
    if (url.searchParams.get('download') !== 'true' && !url.pathname.endsWith('/archive')) return null
    return url
  }

  const nameFrom = (url, response) => {
    const header = (response && response.headers.get('content-disposition')) || ''
    const star = header.match(/filename\*=(?:UTF-8'')?([^;]+)/i)
    const plain = header.match(/filename="?([^";]+)"?/i)
    try {
      if (star) return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''))
    } catch {}
    if (plain) return plain[1].trim()
    try {
      return decodeURIComponent(url.pathname.split('/').pop() || 'download')
    } catch {
      return 'download'
    }
  }

  /** Reads the download and writes it into 下载; read() answers [bytes, name]. */
  async function store(read) {
    try {
      await import('acde:fs')
    } catch {
      return note(t('这台机器上 DeerFlow 不能写「下载」文件夹，文件没有存下', 'DeerFlow cannot write to Downloads here; the file was not saved'))
    }
    try {
      const [bytes, name] = await read()
      const path = await window.__dopameSave('downloads', name, new Uint8Array(bytes), '')
      note(t(`已存到「下载」文件夹：${path}`, `Saved to Downloads: ${path}`))
    } catch (error) {
      note(t(`没有存下：${(error && error.message) || error}`, `Not saved: ${(error && error.message) || error}`))
    }
  }
  function downloadUrl(url, wanted) {
    store(async () => {
      const response = await fetch(url, { credentials: 'same-origin' })
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
      return [await response.arrayBuffer(), wanted || nameFrom(url, response)]
    })
  }

  // Links that open a download in a new tab, and links with a download attribute.
  function onLink(anchor) {
    if (!anchor || !anchor.href) return false
    if (anchor.hasAttribute('download') && /^(blob|data):/.test(anchor.href)) {
      const blob = blobs.get(anchor.href)
      const href = anchor.href
      const name = anchor.getAttribute('download') || 'download'
      store(async () => [blob ? await blob.arrayBuffer() : await (await fetch(href)).arrayBuffer(), name])
      return true
    }
    let url = artifactDownload(anchor.href)
    if (!url && anchor.hasAttribute('download')) {
      try {
        url = new URL(anchor.href, location.href)
      } catch {}
    }
    if (!url || url.origin !== location.origin) return false
    downloadUrl(url, anchor.getAttribute('download'))
    return true
  }

  document.addEventListener(
    'click',
    (event) => {
      if (event.defaultPrevented || event.button !== 0) return
      const anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null
      if (anchor && onLink(anchor)) event.preventDefault()
    },
    true,
  )
  const click = HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click = function () {
    if (this.isConnected === false || this.hasAttribute('download')) {
      if (onLink(this)) return
    }
    return click.call(this)
  }
  const open = window.open
  window.open = function (href, ...rest) {
    const url = typeof href === 'string' || href instanceof URL ? artifactDownload(String(href)) : null
    if (url) {
      downloadUrl(url, null)
      return null
    }
    return open.call(window, href, ...rest)
  }

  // ---- 2. files opened with DeerFlow ----
  const types = {
    pdf: 'application/pdf', csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain', md: 'text/markdown',
    json: 'application/json', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', html: 'text/html', htm: 'text/html',
  }
  const typeOf = (name) => types[(name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream'

  async function fileOf(request) {
    if (request.handle && request.handle.kind === 'file') return request.handle.getFile()
    const name = request.file || (request.path || request.url || 'file').split('/').pop()
    if (request.root && request.path) {
      const { fs } = await import('acde:fs')
      const { data, modifiedMs } = await fs.readBytes(request.root, request.path)
      return new File([data], name, { type: typeOf(name), lastModified: modifiedMs })
    }
    if (request.url) {
      const response = await fetch(request.url)
      return new File([await response.arrayBuffer()], name, { type: typeOf(name) })
    }
    throw new Error(t('系统没有交来文件', 'no file came with the request'))
  }

  const until = async (find, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; ) {
      const found = find()
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    return null
  }

  /**
   * Puts files into the message box of a new chat (with here: of the chat on the screen, when it has
   * one), the way the paperclip's file dialog does.
   */
  // The message box's file input (in a <form> on the new-chat page, not on a conversation's page).
  const fileInput = () => document.querySelector('form input[type="file"]') || document.querySelector('input[type="file"][title="Upload files"]')
  // The names of the files in the message box: each attachment shows its name next to a Remove
  // attachment button (upstream components/ai-elements/prompt-input.tsx).
  const attachedNames = (input) => {
    let box = input
    while (box && !(box.querySelector && box.querySelector('textarea'))) box = box.parentElement
    const chips = (box || document).querySelectorAll('button[aria-label="Remove attachment"]')
    return new Set([...chips].map((button) => ((button.closest('.group') || button.parentElement || button).querySelector('span.truncate') || {}).textContent || '').map((name) => name.trim()).filter(Boolean))
  }
  async function attach(files, message, here) {
    const onChat = () => /^\/workspace\/chats\/new\/?$/.test(location.pathname)
    if (!onChat() && !(here && fileInput())) {
      newChat()
      await until(onChat, 10000)
    }
    const input = await until(fileInput)
    if (!input) return note(t('没找到对话框里的附件位置', 'The message box was not found'))
    // What is already in the message box (the same folder dragged in twice) is not put in again:
    // DeerFlow itself would show it twice and upload it twice.
    const shown = attachedNames(input)
    const fresh = files.filter((file) => !shown.has(file.name))
    if (!fresh.length) return note(t(`${files.map((f) => f.name).join('、')} 已经在对话框里了`, `${files.map((f) => f.name).join(', ')} is already in the message box`))
    if (fresh.length < files.length) message = t(`已附上 ${fresh.map((f) => f.name).join('、')}（其余已经在对话框里了），输入问题后发送`, `Attached ${fresh.map((f) => f.name).join(', ')} (the rest were there already); type a question and send`)
    files = fresh
    const transfer = new DataTransfer()
    for (const file of files) transfer.items.add(file)
    input.files = transfer.files
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    const box = document.querySelector('form textarea')
    if (box) box.focus()
    note(message || t(`已附上 ${files.map((f) => f.name).join('、')}，输入问题后发送`, `Attached ${files.map((f) => f.name).join(', ')}; type a question and send`))
  }

  // A file that comes while the workspace is not there yet (the "starting" page of src/server.ts,
  // which loads itself again; the sign-in page) waits in the app's own folder, named in
  // localStorage, and is put into the message box once the workspace shows.
  const PENDING = 'deer-flow.dopame.opened'
  // The workspace (signed in): its sidebar's frame is there, also in a narrow window, where the sidebar
  // is a drawer and its links are not on the page.
  const inWorkspace = () => !window.__dopameStarting && !!document.querySelector('[data-slot="sidebar-wrapper"], a[href="/workspace/chats/new"]')
  const pendingList = () => {
    try {
      return JSON.parse(localStorage.getItem(PENDING) || '[]')
    } catch {
      return []
    }
  }
  async function hold(file, message) {
    const { fs } = await import('acde:fs')
    const path = `opened/${Date.now()}-${file.name.replace(/[\\/]/g, '_')}`
    await fs.writeFile('private', path, new Uint8Array(await file.arrayBuffer()), { mkdirs: true })
    localStorage.setItem(PENDING, JSON.stringify([...pendingList(), { path, name: file.name, type: file.type || typeOf(file.name), message }]))
  }
  // The request that opened the window comes again to each new page of that window (the "starting"
  // page loads itself again, then the workspace): a file handled a moment ago that arrives as a page
  // has just loaded is that same request, not the person opening it again.
  const HANDLED = 'deer-flow.dopame.handled'
  function replayed(file) {
    const key = `${file.name}|${file.size}|${file.lastModified}`
    let handled = {}
    try {
      handled = JSON.parse(localStorage.getItem(HANDLED) || '{}')
    } catch {}
    const now = Date.now()
    for (const [k, at] of Object.entries(handled)) if (now - at > 120000) delete handled[k]
    const again = key in handled && performance.now() < 8000
    handled[key] = now
    localStorage.setItem(HANDLED, JSON.stringify(handled))
    return again
  }
  let releasing = false
  async function release() {
    if (releasing || !pendingList().length || !inWorkspace()) return
    releasing = true
    try {
      const list = pendingList()
      localStorage.removeItem(PENDING)
      const { fs } = await import('acde:fs')
      const files = []
      for (const item of list) {
        try {
          const { data } = await fs.readBytes('private', item.path)
          files.push(new File([data], item.name, { type: item.type || typeOf(item.name) }))
        } catch {}
        fs.delete('private', item.path).catch(() => {})
      }
      if (files.length) await attach(files, list.length === files.length ? list.find((item) => item.message)?.message : undefined)
    } finally {
      releasing = false
    }
  }
  setInterval(() => void release(), 1000)

  import('acde:window')
    .then((module) => {
      const self = module.window || module.default || module
      if (!self || typeof self.on !== 'function') return
      let queue = Promise.resolve()
      self.on('request', (request) => {
        if (!request || (request.kind !== 'open-file' && request.kind !== 'open-folder')) return
        window.__dopameBusy = (window.__dopameBusy || 0) + 1
        queue = queue
          .then(async () => {
            const directory = request.handle && request.handle.kind === 'directory' ? request.handle : null
            if (request.kind === 'open-folder' || directory) {
              const source = directory ? { handle: directory, name: directory.name } : { root: request.root, path: '', name: request.file || request.root }
              const folder = await folderFiles(source)
              if (!folder || replayed(folder.files[0])) return
              if (inWorkspace()) await attach(folder.files, folder.message)
              else for (const file of folder.files) await hold(file, folder.message)
            } else {
              const file = await fileOf(request)
              if (replayed(file)) return
              if (inWorkspace()) await attach([file])
              else {
                await hold(file)
                if (!window.__dopameStarting) note(t(`登录后 ${file.name} 会附到新对话里`, `${file.name} goes into a new chat once you sign in`))
              }
            }
            if (typeof self.requestActivate === 'function') self.requestActivate()
          })
          .catch((error) => note(t(`打不开：${(error && error.message) || error}`, `Cannot open it: ${(error && error.message) || error}`)))
          .finally(() => window.__dopameBusy--)
      })
      menusFor(self)
    })
    .catch(() => {})

  // ---- 4. 导出为 Word ----
  const threadOf = (path) => {
    const found = String(path || '').match(/\/chats\/([A-Za-z0-9-]{8,64})(?:[/?#]|$)/)
    return found ? found[1] : null
  }
  // The conversation whose 更多 menu was opened in the sidebar (its 导出 is a submenu of that menu).
  let sidebarThread = null
  const seeSidebar = (event) => {
    const action = event.target && event.target.closest && event.target.closest('[data-sidebar="menu-action"]')
    if (!action) return
    const item = action.closest('[data-sidebar="menu-item"]') || action.parentElement
    const link = item && item.querySelector('a[href*="/chats/"]')
    sidebarThread = link ? threadOf(link.getAttribute('href')) : null
  }
  document.addEventListener('pointerdown', seeSidebar, true)
  document.addEventListener('keydown', seeSidebar, true)

  async function exportWord(thread) {
    if (!thread) return note(t('先打开一个对话再导出', 'Open a conversation first'))
    if (!window.__dopameWord) return note(t('这个页面没有带上导出 Word 的脚本', 'Word export is not loaded'))
    window.__dopameBusy = (window.__dopameBusy || 0) + 1
    try {
      note(t('正在导出 Word…', 'Exporting to Word…'))
      const doc = await window.__dopameWord.conversation(thread, (path) => fetch(path, { credentials: 'same-origin' }))
      const path = await window.__dopameSave('documents', doc.name, doc.data)
      document.querySelectorAll('[role="status"][data-dopame-os]').forEach((box) => box.remove())
      note(t(`已存到「文档」：${path}`, `Saved to Documents: ${path}`))
    } catch (error) {
      note(t(`导出 Word 失败：${(error && error.message) || error}`, `Word export failed: ${(error && error.message) || error}`))
    } finally {
      window.__dopameBusy--
    }
  }

  const MARKDOWN_ITEM = /^(导出为 Markdown|Export as Markdown)$/
  const JSON_ITEM = /^(导出为 JSON|Export as JSON)$/
  function addWordItem(menu) {
    if (menu.querySelector('[data-dopame-word]')) return
    const items = [...menu.querySelectorAll('[role="menuitem"]')]
    const markdown = items.find((item) => MARKDOWN_ITEM.test(item.textContent.trim()))
    if (!markdown) return
    const after = items.find((item) => JSON_ITEM.test(item.textContent.trim())) || markdown
    // The sidebar's 导出 is a submenu, which may sit inside its menu's element: ask the item itself.
    const sub = !!markdown.closest('[data-slot="dropdown-menu-sub-content"]')
    const item = markdown.cloneNode(true)
    item.setAttribute('data-dopame-word', '')
    item.removeAttribute('data-highlighted')
    item.removeAttribute('id')
    const label = item.querySelector('span') || item
    label.textContent = t('导出为 Word（存到「文档」）', 'Export as Word (to Documents)')
    item.addEventListener('pointerenter', () => item.setAttribute('data-highlighted', ''))
    item.addEventListener('pointerleave', () => item.removeAttribute('data-highlighted'))
    const run = (event) => {
      event.preventDefault()
      event.stopPropagation()
      const thread = sub ? sidebarThread : threadOf(location.pathname)
      // Close the menu (Escape closes the whole menu, submenus too), then export.
      item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      void exportWord(thread)
    }
    item.addEventListener('click', run)
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') run(event)
    })
    after.after(item)
  }
  new MutationObserver(() => {
    for (const menu of document.querySelectorAll('[data-slot="dropdown-menu-content"], [data-slot="dropdown-menu-sub-content"]')) addWordItem(menu)
  }).observe(document.documentElement, { childList: true, subtree: true })

  // ---- 5. a whole folder ----
  const LEAVE_OUT = /^(\..*|node_modules|__pycache__)$/
  const FOLDER_FILES = 500
  const FOLDER_BYTES = 45 * 1024 * 1024
  /**
   * The files of a folder handed over ({handle} or {root, path} in acde:fs; and its name), ready for the
   * message box: {files, message}, or null (with a note) when there is nothing to hand over.
   */
  async function folderFiles(source) {
    const name = (source.name || 'folder').replace(/[\\/]/g, '_')
    const found = []
    let bytes = 0
    let left = 0
    const take = (size) => {
      if (found.length >= FOLDER_FILES || bytes + size > FOLDER_BYTES) return (left++, false)
      bytes += size
      return true
    }
    if (source.handle) {
      const walk = async (dir, prefix, depth) => {
        for await (const [entry, handle] of dir.entries()) {
          if (LEAVE_OUT.test(entry)) continue
          if (handle.kind === 'directory') {
            if (depth < 8) await walk(handle, `${prefix}${entry}/`, depth + 1)
          } else {
            const file = await handle.getFile()
            if (take(file.size)) found.push({ path: prefix + entry, file })
          }
        }
      }
      await walk(source.handle, '', 0)
    } else {
      const { fs } = await import('acde:fs')
      const base = source.path || ''
      const walk = async (path, depth) => {
        const { entries } = await fs.list(source.root, path)
        for (const entry of entries) {
          if (LEAVE_OUT.test(entry.name)) continue
          const inner = path ? `${path}/${entry.name}` : entry.name
          if (entry.kind === 'directory') {
            if (depth < 8) await walk(inner, depth + 1)
          } else if (entry.kind === 'file' && take(entry.size)) {
            const { data } = await fs.readBytes(source.root, inner)
            const file = new File([data], entry.name, { type: typeOf(entry.name), lastModified: entry.modifiedMs })
            found.push({ path: base ? inner.slice(base.length + 1) : inner, file })
          }
        }
      }
      await walk(base, 0)
    }
    if (!found.length) {
      note(t(`「${name}」里没有可以交给 DeerFlow 的文件`, `No files in ${name} to hand over`))
      return null
    }
    found.sort((a, b) => a.path.localeCompare(b.path))
    const skipped = left ? t(`；另有 ${left} 个文件超出 500 个 / 45 MB，没带上`, `; ${left} more left out (over 500 files / 45 MB)`) : ''
    if (found.length <= 10 && found.every((item) => !item.path.includes('/')))
      return {
        files: found.map((item) => item.file),
        message: t(`已附上文件夹「${name}」里的 ${found.length} 个文件${skipped}，输入问题后发送`, `Attached the ${found.length} files of ${name}${skipped}; type a question and send`),
      }
    const entries = []
    for (const item of found) entries.push({ name: `${name}/${item.path}`, data: new Uint8Array(await item.file.arrayBuffer()) })
    const lastModified = Math.max(0, ...found.map((item) => item.file.lastModified || 0))
    const zip = new File([window.__dopameWord.zip(entries)], `${name}.zip`, { type: 'application/zip', lastModified })
    return {
      files: [zip],
      message: t(`已把文件夹「${name}」的 ${found.length} 个文件打包成 ${name}.zip 附上（保留子文件夹）${skipped}，输入问题后发送`,
        `Attached the ${found.length} files of ${name} as ${name}.zip${skipped}; type a question and send`),
    }
  }

  // Files and folders dragged into the window. From Dopame's file manager the drop carries no File at
  // all, only the file manager's own note of what was dragged (application/x-dopame-files:
  // {root, path, names}, root being one of the places: documents, downloads, desktop…); DeerFlow's
  // own drop finds nothing in it. Here those are read through acde:fs (the app has 文档, 下载 and 桌面).
  // A drop from elsewhere with a folder in it (a handle and no File: getAsFile() is null) is taken
  // too; one with plain files only is left to DeerFlow.
  async function fromPlace(given) {
    const { fs } = await import('acde:fs')
    const base = typeof given.path === 'string' ? given.path.replace(/^\/+|\/+$/g, '') : ''
    const names = given.names.filter((name) => typeof name === 'string' && name && !name.includes('/') && name !== '..' && name !== '.').slice(0, 50)
    const files = []
    let message
    for (const name of names) {
      const inner = base ? `${base}/${name}` : name
      const info = await fs.stat(given.root, inner)
      if (info.kind === 'directory') {
        const folder = await folderFiles({ root: given.root, path: inner, name })
        if (folder) {
          files.push(...folder.files)
          message = folder.message
        }
      } else if (info.kind === 'file') {
        const { data, modifiedMs } = await fs.readBytes(given.root, inner)
        files.push(new File([data], name, { type: typeOf(name), lastModified: modifiedMs }))
      }
    }
    return files.length ? { files, message: names.length === 1 ? message : undefined } : null
  }
  document.addEventListener(
    'dragover',
    (event) => {
      if (event.dataTransfer && [...event.dataTransfer.types].includes('Files')) event.preventDefault()
    },
    true,
  )
  document.addEventListener(
    'drop',
    (event) => {
      const data = event.dataTransfer
      if (data && [...data.types].includes('application/x-dopame-files')) {
        let given = null
        try {
          given = JSON.parse(data.getData('application/x-dopame-files'))
        } catch {}
        if (given && typeof given.root === 'string' && Array.isArray(given.names) && given.names.length) {
          event.preventDefault()
          event.stopPropagation()
          void handOver(() => fromPlace(given), null, true)
          return
        }
      }
      const items = [...((data && data.items) || [])].filter((item) => item.kind === 'file')
      if (!items.some((item) => !item.getAsFile() && typeof item.getAsFileSystemHandle === 'function')) return
      event.preventDefault()
      event.stopPropagation()
      const handles = items.map((item) => (typeof item.getAsFileSystemHandle === 'function' ? item.getAsFileSystemHandle() : null))
      void handOver(async () => {
        const files = []
        let message
        for (const handle of await Promise.all(handles)) {
          if (!handle) continue
          if (handle.kind === 'directory') {
            const folder = await folderFiles({ handle, name: handle.name })
            if (folder) {
              files.push(...folder.files)
              message = folder.message
            }
          } else files.push(await handle.getFile())
        }
        return files.length ? { files, message: handles.length === 1 ? message : undefined } : null
      }, null, true)
    },
    true,
  )

  /** Reads what is handed over (read() answers {files, message} or null), then puts it into a new chat. */
  async function handOver(read, reading, here) {
    window.__dopameBusy = (window.__dopameBusy || 0) + 1
    try {
      if (reading) note(reading)
      const got = await read()
      document.querySelectorAll('[role="status"][data-dopame-os]').forEach((box) => box.remove())
      if (got) await attach(got.files, got.message, here)
    } catch (error) {
      note(t(`读不了：${(error && error.message) || error}`, `Cannot read it: ${(error && error.message) || error}`))
    } finally {
      window.__dopameBusy--
    }
  }

  /** The window menu's 打开文件夹…: the folder list (file-list.js) or the system's folder dialog. */
  async function chooseFolder() {
    let source = null
    try {
      if (window.__dopamePickFolder) {
        const picked = await window.__dopamePickFolder()
        if (picked) source = { root: picked.root, path: picked.path, name: picked.name }
      } else if (window.showDirectoryPicker) {
        const handle = await window.showDirectoryPicker()
        source = { handle, name: handle.name }
      } else return note(t('这里选不了文件夹：在文件管理器里对文件夹用「打开方式 › DeerFlow」', 'No folder dialog here: open the folder with DeerFlow from the file manager'))
    } catch (error) {
      if (error && error.name === 'AbortError') return
      return note(t(`选不了文件夹：${(error && error.message) || error}`, `Cannot choose a folder: ${(error && error.message) || error}`))
    }
    if (source) await handOver(() => folderFiles(source), t(`正在读文件夹「${source.name}」…`, `Reading ${source.name}…`))
  }

  // ---- 6. the window's menu ----
  function newChat() {
    const link = document.querySelector('a[href="/workspace/chats/new"]')
    if (link) return link.click()
    if (!inWorkspace()) return location.assign('/workspace/chats/new')
    // No link on the page (a narrow window keeps the sidebar in a drawer): DeerFlow's own shortcut for
    // a new chat (Ctrl+Shift+N), heard on the window.
    if (document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) document.activeElement.blur()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'N', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))
  }
  async function openFiles() {
    newChat()
    await until(() => /^\/workspace\/chats\/new\/?$/.test(location.pathname), 10000)
    const input = await until(fileInput)
    if (input) input.click()
  }
  function openSettings() {
    // DeerFlow's own shortcut for its settings (Ctrl+,), heard on the window.
    if (document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) document.activeElement.blur()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, bubbles: true, cancelable: true }))
  }
  function menusFor(self) {
    if (typeof self.setMenus !== 'function') return
    let shown = ''
    const update = () => {
      const ready = inWorkspace()
      const thread = ready ? threadOf(location.pathname) : null
      const on = autosaveOn()
      const key = `${ready}|${thread}|${zh}|${on}`
      if (key === shown) return
      shown = key
      self.setMenus([
        {
          id: 'file',
          label: t('文件', 'File'),
          items: [
            { id: 'new-chat', label: t('新对话', 'New chat'), disabled: !ready, onSelect: newChat },
            { id: 'open-files', label: t('打开文件…', 'Open files…'), disabled: !ready, onSelect: () => void openFiles() },
            { id: 'open-folder', label: t('打开文件夹…', 'Open folder…'), disabled: !ready, onSelect: () => void chooseFolder() },
            { type: 'separator' },
            { id: 'export-word', label: t('导出为 Word（存到「文档」）', 'Export as Word (to Documents)'), disabled: !thread, onSelect: () => void exportWord(threadOf(location.pathname)) },
            { id: 'autosave', label: t('做完自动存到「文档」', 'Save new files to Documents when done'), checked: on, disabled: !ready, onSelect: toggleAutosave },
            { type: 'separator' },
            { id: 'settings', label: t('设置…', 'Settings…'), disabled: !ready, onSelect: openSettings },
          ],
        },
      ])
    }
    refreshMenus = update
    update()
    setInterval(update, 1000)
  }
  let refreshMenus = () => {}

  // ---- 7. 做完自动存到「文档」 ----
  const AUTOSAVE = 'deer-flow.dopame.autosave'
  const autosaveOn = () => localStorage.getItem(AUTOSAVE) === '1'
  function toggleAutosave() {
    const on = !autosaveOn()
    localStorage.setItem(AUTOSAVE, on ? '1' : '0')
    refreshMenus()
    note(on ? t('已打开「做完自动存到「文档」」：以后每次做完，这次新生成的文件存进「文档/DeerFlow/对话标题」', 'On: from now on, the files a run makes go into Documents/DeerFlow/<conversation>')
      : t('已关闭「做完自动存到「文档」」', 'Off: files are no longer saved by themselves'))
  }
  const realFetch = window.fetch
  const getJson = async (path) => {
    const response = await realFetch.call(window, path, { credentials: 'same-origin' })
    if (!response.ok) throw new Error(`DeerFlow 回答 ${response.status}`)
    return response.json()
  }
  const getState = async (thread) => {
    const values = (await getJson(`/api/langgraph/threads/${thread}`)).values || {}
    return { title: values.title || '', files: Array.isArray(values.artifacts) ? values.artifacts.filter((p) => typeof p === 'string') : [] }
  }
  // Whether a run of the conversation is still going: its runs, not the thread's status (DeerFlow's
  // gateway reports a thread as interrupted while a run is going).
  const running = async (thread) => {
    const runs = await getJson(`/api/langgraph/threads/${thread}/runs?limit=5`)
    return Array.isArray(runs) && runs.some((run) => run && (run.status === 'pending' || run.status === 'running'))
  }
  const watching = new Set()
  /** Waits for the run that just started in a conversation to end, then saves the files it made. */
  async function watchRun(thread) {
    if (watching.has(thread)) return
    watching.add(thread)
    try {
      const before = new Set((await getState(thread)).files)
      let seenBusy = false
      for (const start = Date.now(); Date.now() - start < 6 * 3600 * 1000; ) {
        await new Promise((resolve) => setTimeout(resolve, AUTOSAVE_EVERY))
        if (await running(thread)) {
          seenBusy = true
          continue
        }
        // No run going: it ended (or, when it was never seen going, ended before the first look).
        if (!seenBusy && Date.now() - start < 4 * AUTOSAVE_EVERY) continue
        const now = await getState(thread)
        const made = now.files.filter((path) => !before.has(path))
        if (!made.length) return
        const stem = (now.title || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/[\s.。…]+$/, '') || 'DeerFlow 对话'
        const saved = []
        for (const path of made) {
          const response = await realFetch.call(window, `/api/threads/${thread}/artifacts${path.split('/').map(encodeURIComponent).join('/')}?download=true`, { credentials: 'same-origin' })
          if (!response.ok) continue
          saved.push(await window.__dopameSave('documents', path.split('/').pop(), new Uint8Array(await response.arrayBuffer()), `DeerFlow/${stem}`))
        }
        if (saved.length)
          note(t(`已把这次生成的 ${saved.length} 个文件存到「文档/DeerFlow/${stem}」：${saved.map((p) => p.split('/').pop()).join('、')}`,
            `Saved the ${saved.length} files of this run into Documents/DeerFlow/${stem}`))
        return
      }
    } catch (error) {
      note(t(`没能自动存文件：${(error && error.message) || error}`, `Could not save the files: ${(error && error.message) || error}`))
    } finally {
      watching.delete(thread)
    }
  }
  // A run starts with a POST to …/threads/<id>/runs/stream (the window) or …/runs (the actions). The
  // request itself is left as it is; only its address is looked at.
  const AUTOSAVE_EVERY = window.__dopameAutosaveEvery || 3000
  window.fetch = function (input, init) {
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url
      const method = String((init && init.method) || (input && typeof input === 'object' && input.method) || 'GET').toUpperCase()
      const run = method === 'POST' && autosaveOn() && String(url || '').match(/\/api\/langgraph\/threads\/([A-Za-z0-9-]{8,64})\/runs(?:\/stream|\/wait)?(?:[?#]|$)/)
      if (run && window.__dopameSave) setTimeout(() => void watchRun(run[1]), 0)
    } catch {}
    return realFetch.apply(this, arguments)
  }

  // ---- 3. names for the buttons that have none ----
  const label = (button) => {
    if (button.getAttribute('data-sidebar') === 'menu-button' && button.getAttribute('data-slot') === 'dropdown-menu-trigger') return t('设置和更多', 'Settings and more')
    const href = button.getAttribute('href') || ''
    if (/^https:\/\/github\.com\/bytedance\/deer-flow/.test(href)) return t('DeerFlow 在 GitHub 上的项目页', 'DeerFlow on GitHub')
    const icon = button.querySelector('svg[class*="lucide-"]')
    const name = icon && [...icon.classList].find((c) => c.startsWith('lucide-') && c !== 'lucide-icon')
    return name ? name.slice(7).replace(/-/g, ' ') : null
  }
  function name(root) {
    for (const button of root.querySelectorAll ? root.querySelectorAll('button:not([aria-label]):not([aria-labelledby]), a[href]:not([aria-label]):not([aria-labelledby])') : []) {
      if (button.textContent.trim() || button.title) continue
      const text = label(button)
      if (text) button.setAttribute('aria-label', text)
    }
  }
  const named = new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1) name(node.parentElement || node)
  })
  const start = () => {
    name(document)
    named.observe(document.body, { childList: true, subtree: true })
  }
  if (document.body) start()
  else document.addEventListener('DOMContentLoaded', start, { once: true })
})()
