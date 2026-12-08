// DeerFlow on Dopame OS: a list of the Documents, Downloads and Desktop folders that stands in for the
// system's file dialog where that dialog does not come up. Put into every page by src/server.ts (an
// inline <script data-dopame-os data-file-list="own">) on such systems only; plain browser JavaScript.
//
// Why: DeerFlow uploads files through an <input type="file"> (the paperclip › 上传文件 in the chat box,
// and a few settings pages): input.click() asks the window for the system's file dialog. On the
// NixOS-based Dopame OS image of 2026-12-07 that dialog never comes (the window logs "file chooser:
// fs.pick: no FileChooser portal"; the system's xdg-desktop-portal does not start), so nothing could be
// uploaded at all. Here click() on a file input opens this list instead: the person picks one or more
// files (acde:fs reads them; acde.config.jsonc gives the app those three folders, read only), they are
// put into that same input and its change event is fired, so DeerFlow takes them exactly as it takes
// files from the system's dialog (its checks, its upload). Nothing of DeerFlow's is changed.
;(() => {
  const script = document.currentScript
  if (!script || script.dataset.fileList !== 'own' || window.__dopameFileList) return
  window.__dopameFileList = true
  const zh = /^zh/i.test(navigator.language || '')
  const t = (cn, en) => (zh ? cn : en)
  const systemClick = HTMLInputElement.prototype.click
  const systemShowPicker = HTMLInputElement.prototype.showPicker
  const remembered = 'deer-flow.dopame.file-list-at'
  const MAX_BYTES = 200 * 1024 * 1024

  HTMLInputElement.prototype.click = function () {
    if (this.type !== 'file' || this.disabled) return systemClick.call(this)
    openFor(this)
  }
  if (systemShowPicker) {
    HTMLInputElement.prototype.showPicker = function () {
      if (this.type !== 'file') return systemShowPicker.call(this)
      openFor(this)
    }
  }

  const types = {
    pdf: 'application/pdf', csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain', md: 'text/markdown',
    json: 'application/json', html: 'text/html', htm: 'text/html', xml: 'application/xml', yaml: 'application/yaml', yml: 'application/yaml',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ppt: 'application/vnd.ms-powerpoint',
    zip: 'application/zip', py: 'text/x-python', js: 'text/javascript', ts: 'text/plain', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4',
  }
  const typeOf = (name) => types[(name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream'
  // The input's accept attribute: ".pdf,.csv", "image/*", "text/csv"; nothing means any file.
  function accepts(input, name) {
    const rules = (input.accept || '').split(',').map((rule) => rule.trim().toLowerCase()).filter(Boolean)
    if (!rules.length) return true
    const lower = name.toLowerCase()
    const type = typeOf(name)
    return rules.some((rule) =>
      rule.startsWith('.') ? lower.endsWith(rule) : rule.endsWith('/*') ? type.startsWith(rule.slice(0, -1)) : type === rule)
  }

  // A folder to hand to DeerFlow (the window menu's 打开文件夹…, src/window/desktop.js): this list,
  // showing folders. Resolves with {root, path, name}, or null when it is closed.
  window.__dopamePickFolder = async () => {
    const { fs } = await import('acde:fs')
    const roots = (await fs.roots()).filter((root) => root.source === 'place' && root.mode !== 'unavailable')
    const picked = await pick(fs, roots, { folder: true, multiple: false, accept: '' })
    return picked && picked[0] ? picked[0] : null
  }

  let busy = false
  async function openFor(input) {
    if (busy) return
    busy = true
    try {
      let fs
      try {
        ;({ fs } = await import('acde:fs'))
      } catch {
        // No folder access here after all: the system's dialog is all there is.
        return systemClick.call(input)
      }
      const roots = (await fs.roots()).filter((root) => root.source === 'place' && root.mode !== 'unavailable')
      if (!roots.length) return systemClick.call(input)
      const picked = await pick(fs, roots, input)
      if (!picked || !picked.length) return
      const files = []
      for (const item of picked) {
        const { data } = await fs.readBytes(item.root, item.path)
        files.push(new File([data], item.name, { type: typeOf(item.name), lastModified: item.modifiedMs }))
      }
      const transfer = new DataTransfer()
      for (const file of files) transfer.items.add(file)
      input.files = transfer.files
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    } catch (error) {
      console.error('[deer-flow] file list:', error)
      alert(`${t('读取文件失败', 'Could not read the file')}: ${error && error.message ? error.message : error}`)
    } finally {
      busy = false
    }
  }

  // The list: a place's subfolders and the files the input takes. Resolves with the files picked
  // ([{root, path, name, size, modifiedMs}]), or with nothing when it is closed.
  // With input.folder, a folder is picked instead: the list shows folders only and resolves with
  // [{root, path, name}] for the folder it is in when 选这个文件夹 is clicked.
  function pick(fs, roots, input) {
    const folderMode = input.folder === true
    const several = !folderMode && input.multiple
    return new Promise((resolve) => {
      document.getElementById('dopame-file-list')?.remove()
      const make = (tag, style, text) => {
        const node = document.createElement(tag)
        if (style) node.style.cssText = style
        if (text !== undefined) node.textContent = text
        return node
      }
      const dark = matchMedia('(prefers-color-scheme: dark)').matches || document.documentElement.classList.contains('dark')
      const c = dark
        ? { bg: '#1f1f1f', fg: '#f3f4f6', muted: '#9ca3af', line: '#374151', soft: '#2a2a2a', hover: '#333', strong: '#f3f4f6', strongFg: '#111' }
        : { bg: '#fff', fg: '#111827', muted: '#6b7280', line: '#e5e7eb', soft: '#f9fafb', hover: '#f3f4f6', strong: '#111827', strongFg: '#fff' }
      const plain = 'border:0;background:none;font:inherit;color:inherit;cursor:pointer;text-align:left;'
      const veil = make('div', 'position:fixed;inset:0;z-index:2147483646;display:flex;align-items:center;justify-content:center;'
        + `background:rgba(0,0,0,.35);pointer-events:auto;font:14px/1.4 system-ui,sans-serif;color:${c.fg}`)
      veil.id = 'dopame-file-list'
      const box = make('div', 'display:flex;flex-direction:column;width:min(600px,92vw);height:min(460px,86vh);overflow:hidden;'
        + `background:${c.bg};border-radius:12px;box-shadow:0 12px 48px rgba(0,0,0,.3)`)
      box.setAttribute('role', 'dialog')
      box.setAttribute('aria-modal', 'true')
      box.setAttribute('aria-label', folderMode ? t('选择文件夹', 'Choose a folder') : t('选择文件', 'Choose files'))
      const head = make('div', 'padding:14px 16px 8px;font-weight:600;font-size:16px',
        folderMode ? t('选择文件夹', 'Choose a folder') : several ? t('选择文件（可多选）', 'Choose files') : t('选择文件', 'Choose a file'))
      const tabs = make('div', 'display:flex;gap:6px;padding:0 16px 8px')
      const where = make('div', `display:flex;align-items:center;gap:8px;padding:6px 16px;border-top:1px solid ${c.line};border-bottom:1px solid ${c.line};background:${c.soft};color:${c.muted};min-height:36px`)
      const list = make('div', 'flex:1;overflow-y:auto;padding:4px 8px')
      const foot = make('div', `display:flex;align-items:center;gap:8px;padding:10px 16px;border-top:1px solid ${c.line};color:${c.muted};font-size:13px`)
      const hint = make('div', 'flex:1')
      const cancel = make('button', plain + `padding:6px 14px;border:1px solid ${c.line};border-radius:6px;color:${c.fg}`, t('取消', 'Cancel'))
      cancel.dataset.cancel = ''
      const add = make('button', plain + `padding:6px 14px;border-radius:6px;background:${c.strong};color:${c.strongFg}`)
      add.dataset.add = ''
      foot.append(hint, cancel)
      if (several || folderMode) foot.append(add)
      box.append(head, tabs, where, list, foot)
      veil.append(box)

      let root = roots.find((item) => item.place === 'documents') || roots[0]
      let path = ''
      try {
        const last = JSON.parse(localStorage.getItem(remembered) || 'null')
        const found = roots.find((item) => last && item.id === last.root)
        if (found) { root = found; path = String(last.path || '') }
      } catch {}
      const chosen = new Map() // key root/path -> item
      const keyOf = (item) => `${item.root}\n${item.path}`
      const done = (picked) => {
        removeEventListener('keydown', onKey, true)
        veil.remove()
        if (picked && picked.length) try { localStorage.setItem(remembered, JSON.stringify({ root: root.id, path })) } catch {}
        resolve(picked)
      }
      const onKey = (event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        event.preventDefault()
        done()
      }
      addEventListener('keydown', onKey, true)
      veil.addEventListener('mousedown', (event) => { if (event.target === veil) done() })
      cancel.addEventListener('click', () => done())
      add.addEventListener('click', () => {
        if (folderMode) done([{ root: root.id, path, name: path ? path.split('/').pop() : root.label }])
        else if (chosen.size) done([...chosen.values()])
      })
      const refreshFoot = () => {
        if (folderMode) {
          hint.textContent = t('进到要交给 DeerFlow 的文件夹，再点「选这个文件夹」。', 'Go into the folder, then click Choose this folder.')
          add.textContent = t('选这个文件夹', 'Choose this folder')
          return
        }
        hint.textContent = several
          ? (chosen.size ? t(`已选 ${chosen.size} 个文件`, `${chosen.size} chosen`) : t('点文件选中，再点「添加」。', 'Click files to choose them, then Add.'))
          : t('点一个文件就会添加它。', 'Click a file to add it.')
        add.textContent = chosen.size ? t(`添加 ${chosen.size} 个`, `Add ${chosen.size}`) : t('添加', 'Add')
        add.style.opacity = chosen.size ? '1' : '.4'
      }

      const size = (bytes) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
      const row = (label, detail, onClick) => {
        const button = make('button', plain + 'display:flex;gap:12px;width:100%;padding:8px 10px;border-radius:6px')
        const mark = make('span', 'width:16px;flex:none;text-align:center')
        button.append(mark, make('span', 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', label), make('span', `color:${c.muted};white-space:nowrap`, detail))
        button.addEventListener('mouseenter', () => { if (!button.dataset.on) button.style.background = c.hover })
        button.addEventListener('mouseleave', () => { if (!button.dataset.on) button.style.background = 'none' })
        button.addEventListener('click', onClick)
        button.mark = mark
        return button
      }
      let asked = 0
      async function render() {
        const mine = ++asked
        tabs.replaceChildren(...roots.map((item) => {
          const tab = make('button', plain + `padding:5px 12px;border-radius:999px;${item === root ? `background:${c.strong};color:${c.strongFg}` : `background:${c.hover}`}`, item.label)
          tab.dataset.root = item.place || item.id
          tab.addEventListener('click', () => { root = item; path = ''; render() })
          return tab
        }))
        where.replaceChildren(make('div', 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', [root.label, ...path.split('/').filter(Boolean)].join(' / ')))
        if (path) {
          const up = make('button', plain + `padding:3px 10px;border:1px solid ${c.line};border-radius:6px`, t('上一级', 'Up'))
          up.dataset.up = ''
          up.addEventListener('click', () => { path = path.split('/').slice(0, -1).join('/'); render() })
          where.append(up)
        }
        list.replaceChildren(make('div', `padding:16px 10px;color:${c.muted}`, t('正在读取…', 'Reading…')))
        let entries
        try {
          ;({ entries } = await fs.list(root.id, path))
        } catch (error) {
          if (mine !== asked) return
          // A folder remembered from last time that is gone: back to the top of the place.
          if (path) { path = ''; return render() }
          return list.replaceChildren(make('div', 'padding:16px 10px;color:#b91c1c', `${t('读不了这个文件夹', 'Cannot read this folder')}: ${error && error.message ? error.message : error}`))
        }
        if (mine !== asked) return
        const byName = (a, b) => a.name.localeCompare(b.name)
        const folders = entries.filter((entry) => entry.kind === 'directory' && !entry.name.startsWith('.')).sort(byName)
        const files = folderMode ? [] : entries.filter((entry) => entry.kind !== 'directory' && !entry.name.startsWith('.') && accepts(input, entry.name)).sort(byName)
        const rows = [
          ...folders.map((entry) => {
            const item = row(`${entry.name}`, t('文件夹', 'Folder'), () => { path = path ? `${path}/${entry.name}` : entry.name; render() })
            item.mark.textContent = '▸'
            item.dataset.folder = entry.name
            return item
          }),
          ...files.map((entry) => {
            const picked = { root: root.id, path: path ? `${path}/${entry.name}` : entry.name, name: entry.name, size: entry.size, modifiedMs: entry.modifiedMs }
            const item = row(entry.name, `${size(entry.size)} · ${new Date(entry.modifiedMs).toLocaleDateString()}`, () => {
              if (entry.size > MAX_BYTES) return alert(t(`${entry.name} 超过 200 MB，太大了。`, `${entry.name} is over 200 MB: too large.`))
              if (!several) return done([picked])
              const key = keyOf(picked)
              if (chosen.has(key)) chosen.delete(key)
              else chosen.set(key, picked)
              paint(item, chosen.has(key))
              refreshFoot()
            })
            item.dataset.file = entry.name
            paint(item, chosen.has(keyOf(picked)))
            return item
          }),
        ]
        if (!rows.length) rows.push(make('div', `padding:16px 10px;color:${c.muted}`, folderMode ? t('这里没有子文件夹。', 'No folders in here.') : t('这里没有可以添加的文件。', 'No files to add here.')))
        list.replaceChildren(...rows)
        const first = list.querySelector('button')
        if (first) first.focus()
      }
      function paint(item, on) {
        if (!several) return
        item.dataset.on = on ? '1' : ''
        item.mark.textContent = on ? '✓' : ''
        item.style.background = on ? c.hover : 'none'
      }
      refreshFoot()
      document.body.append(veil)
      render()
    })
  }
})()
