// DeerFlow on Dopame OS: a conversation as a Word document (.docx). Put into every page by
// src/server.ts (an inline <script data-dopame-os data-word>); plain browser JavaScript, no library.
//
// DeerFlow exports a conversation as Markdown or JSON only. This writes it as a .docx: the title, each
// question and its answer (headings, paragraphs, bold / italic / code, links, lists, quotes, code
// blocks, tables, as the Markdown has them), the pictures the agent made in that conversation
// (PNG / JPEG, in the answer where it shows them, the others at the end), the Markdown reports it
// wrote as files, and the list of its files. Used by the 导出 menu's 导出为 Word, the window's menu
// and the export_word action (src/window/desktop.js, actions.js), which save it into 文档/DeerFlow.
;(() => {
  if (window.__dopameWord) return

  // ---- a zip (stored, no compression: Word reads it the same) ----
  const CRC = (() => {
    const table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c >>> 0
    }
    return table
  })()
  const crc32 = (bytes) => {
    let c = 0xffffffff
    for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const encoder = new TextEncoder()
  function zip(files) {
    const parts = []
    const central = []
    let offset = 0
    for (const file of files) {
      const name = encoder.encode(file.name)
      const data = typeof file.data === 'string' ? encoder.encode(file.data) : file.data
      const crc = crc32(data)
      const local = new DataView(new ArrayBuffer(30))
      local.setUint32(0, 0x04034b50, true)
      local.setUint16(4, 20, true)
      local.setUint16(6, 0x0800, true) // names in UTF-8
      local.setUint16(12, 0x21, true) // 1980-01-01
      local.setUint32(14, crc, true)
      local.setUint32(18, data.length, true)
      local.setUint32(22, data.length, true)
      local.setUint16(26, name.length, true)
      parts.push(new Uint8Array(local.buffer), name, data)
      const entry = new DataView(new ArrayBuffer(46))
      entry.setUint32(0, 0x02014b50, true)
      entry.setUint16(4, 20, true)
      entry.setUint16(6, 20, true)
      entry.setUint16(8, 0x0800, true)
      entry.setUint16(14, 0x21, true)
      entry.setUint32(16, crc, true)
      entry.setUint32(20, data.length, true)
      entry.setUint32(24, data.length, true)
      entry.setUint16(28, name.length, true)
      entry.setUint32(42, offset, true)
      central.push(new Uint8Array(entry.buffer), name)
      offset += 30 + name.length + data.length
    }
    const size = central.reduce((n, part) => n + part.length, 0)
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true)
    end.setUint16(8, files.length, true)
    end.setUint16(10, files.length, true)
    end.setUint32(12, size, true)
    end.setUint32(16, offset, true)
    const all = [...parts, ...central, new Uint8Array(end.buffer)]
    const out = new Uint8Array(all.reduce((n, part) => n + part.length, 0))
    let at = 0
    for (const part of all) {
      out.set(part, at)
      at += part.length
    }
    return out
  }

  // ---- WordprocessingML ----
  const esc = (text) =>
    String(text)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
  const FONT = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei" w:cs="Calibri"/>'
  const MONO = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="Microsoft YaHei" w:cs="Consolas"/>'
  // The page is A4 (11906 twentieths of a point) less 1300 on each side.
  const TEXT_WIDTH = 11906 - 2 * 1300
  const BORDERS = `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join('')}</w:tblBorders>`
  // A question: a band with a blue edge (also written on the paragraph, for readers that skip styles).
  const QUESTION = '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="2563EB"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="EEF3FD"/>'
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr>${FONT}<w:sz w:val="22"/><w:lang w:val="zh-CN" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:color w:val="666666"/><w:sz w:val="20"/></w:rPr></w:style>
${[1, 2, 3, 4]
  .map(
    (n) =>
      `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${360 - n * 60}" w:after="120"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[32, 28, 24, 22][n - 1]}"/></w:rPr></w:style>`,
  )
  .join('\n')}
<w:style w:type="paragraph" w:styleId="Question"><w:name w:val="Question"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="2563EB"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="EEF3FD"/><w:spacing w:before="360" w:after="160"/><w:ind w:left="160"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F3F3F3"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr>${MONO}<w:sz w:val="18"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="BBBBBB"/></w:pBdr><w:ind w:left="240"/></w:pPr><w:rPr><w:color w:val="555555"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="2563EB"/><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="BFBFBF"/><w:left w:val="single" w:sz="4" w:color="BFBFBF"/><w:bottom w:val="single" w:sz="4" w:color="BFBFBF"/><w:right w:val="single" w:sz="4" w:color="BFBFBF"/><w:insideH w:val="single" w:sz="4" w:color="BFBFBF"/><w:insideV w:val="single" w:sz="4" w:color="BFBFBF"/></w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`

  /** Builds one document: paragraphs, its links and pictures. */
  class Doc {
    constructor(images) {
      this.body = []
      this.rels = []
      this.media = []
      this.images = images // path -> {data, ext, width, height}
      this.used = new Set()
    }
    rel(type, target, external) {
      const id = `rId${this.rels.length + 10}`
      this.rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`)
      return id
    }
    para(runs, style, extra = '') {
      this.body.push(`<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>${runs}</w:p>`)
    }
    run(text, { bold, italic, code, strike } = {}) {
      if (!text) return ''
      // In the order WordprocessingML wants them (rFonts, b, i, strike, shd).
      const props = `${code ? MONO : ''}${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}${strike ? '<w:strike/>' : ''}${code ? '<w:shd w:val="clear" w:color="auto" w:fill="F0F0F0"/>' : ''}`
      return text
        .split('\n')
        .map((line, i) => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(line)}</w:t></w:r>`)
        .join('')
    }
    link(text, url) {
      if (!/^(https?:|mailto:)/i.test(url)) return this.run(text)
      return `<w:hyperlink r:id="${this.rel('hyperlink', url, true)}"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:hyperlink>`
    }
    /** A picture the agent made, as its own paragraph; false when it is not one of them. */
    picture(path) {
      const image = this.images.get(path)
      if (!image) return false
      this.used.add(path)
      const n = this.media.length + 1
      const file = `image${n}.${image.ext}`
      this.media.push({ name: `word/media/${file}`, data: image.data })
      const id = this.rel('image', `media/${file}`)
      const max = 6 * 914400 // 6 inches
      let cx = Math.round((image.width || 800) * 9525)
      let cy = Math.round((image.height || 600) * 9525)
      if (cx > max) {
        cy = Math.round((cy * max) / cx)
        cx = max
      }
      const name = esc(path.split('/').pop())
      this.body.push(
        `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="${name}"/>` +
          `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
          `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`,
      )
      this.para(this.run(path.split('/').pop(), { italic: true }), null, '<w:jc w:val="center"/>')
      return true
    }

    // ---- Markdown ----
    inline(text) {
      let out = ''
      const pattern = /(!\[([^\]]*)\]\(([^)\s]+)[^)]*\))|(\[([^\]]+)\]\(([^)\s]+)[^)]*\))|(`+)([\s\S]*?)\7|(\*\*|__)([\s\S]+?)\9|(~~)([\s\S]+?)~~|(\*|_)([^*_\s][^*_]*?)\13|(<https?:\/\/[^>\s]+>)|(<\/?[a-z][^>]*>)/gi
      let last = 0
      for (const m of text.matchAll(pattern)) {
        out += this.run(text.slice(last, m.index))
        last = m.index + m[0].length
        if (m[1]) out += this.run(m[2] ? `[${m[2]}]` : '')
        else if (m[4]) out += this.link(m[5].replace(/[*_`]/g, ''), m[6])
        else if (m[7]) out += this.run(m[8], { code: true })
        else if (m[9]) out += this.run(m[10].replace(/[*_`]/g, ''), { bold: true })
        else if (m[11]) out += this.run(m[12], { strike: true })
        else if (m[13]) {
          // _ inside words (snake_case) is not emphasis
          const before = text[m.index - 1]
          if (m[13] === '_' && before && /\w/.test(before)) out += this.run(m[0])
          else out += this.run(m[14], { italic: true })
        } else if (m[15]) out += this.link(m[15].slice(1, -1), m[15].slice(1, -1))
        // m[16]: an HTML tag, dropped
      }
      return out + this.run(text.slice(last))
    }
    markdown(source) {
      const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n')
      let i = 0
      const isTableRow = (line) => /^\s*\|.*\|\s*$/.test(line)
      const cells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
      while (i < lines.length) {
        const line = lines[i]
        if (!line.trim()) {
          i++
          continue
        }
        const fence = line.match(/^\s*(```+|~~~+)\s*([\w+-]*)/)
        if (fence) {
          const code = []
          i++
          while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++])
          i++
          if (fence[2]) this.para(this.run(fence[2], { italic: true }), 'Code')
          for (const c of code.length ? code : ['']) this.para(this.run(c || ' '), 'Code')
          this.para('', null, '<w:spacing w:after="60"/>')
          continue
        }
        const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/)
        if (heading) {
          this.para(this.inline(heading[2]), `Heading${Math.min(4, heading[1].length + 1)}`)
          i++
          continue
        }
        if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
          this.para('', null, '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="CCCCCC"/></w:pBdr>')
          i++
          continue
        }
        if (isTableRow(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
          const head = cells(line)
          i += 2
          const rows = []
          while (i < lines.length && isTableRow(lines[i])) rows.push(cells(lines[i++]))
          // Column widths, from the longest cell in each column (a CJK character counts twice):
          // Pages and LibreOffice squeeze a table with no grid into one character a column.
          const plain = (text) => (text || '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '')
          const chars = (text) => [...plain(text)].reduce((n, ch) => n + (/[\u2e80-\uffff]/.test(ch) ? 2 : 1), 0)
          const natural = head.map((_, c) => Math.max(900, Math.min(4200, 360 + 130 * Math.max(...[head, ...rows].map((r) => chars(r[c]))))))
          const total = natural.reduce((a, b) => a + b, 0)
          const widths = natural.map((w) => Math.floor(total > TEXT_WIDTH ? (w * TEXT_WIDTH) / total : w))
          const tr = (row, bold) =>
            `<w:tr>${head
              .map((_, c) => `<w:tc><w:tcPr><w:tcW w:w="${widths[c]}" w:type="dxa"/>${bold ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ''}</w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${bold ? this.run((row[c] || '').replace(/[*_`]/g, ''), { bold: true }) : this.inline(row[c] || '')}</w:p></w:tc>`)
              .join('')}</w:tr>`
          this.body.push(`<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${BORDERS}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${tr(head, true)}${rows.map((r) => tr(r)).join('')}</w:tbl>`)
          this.para('', null, '<w:spacing w:after="60"/>')
          continue
        }
        if (/^\s*>/.test(line)) {
          const quote = []
          while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''))
          this.para(this.inline(quote.join('\n')), 'Quote')
          continue
        }
        const item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/)
        if (item) {
          const depth = Math.min(4, Math.floor(item[1].replace(/\t/g, '    ').length / 2))
          const mark = /\d/.test(item[2]) ? `${item[2].replace(')', '.')} ` : depth ? '◦ ' : '• '
          const task = item[3].match(/^\[([ xX])\]\s+(.*)$/)
          const text = task ? `${task[1] === ' ' ? '☐' : '☑'} ${task[2]}` : item[3]
          const more = []
          i++
          while (i < lines.length && lines[i].trim() && !/^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i]) && /^\s{2,}/.test(lines[i])) more.push(lines[i++].trim())
          this.para(this.run(mark) + this.inline([text, ...more].join(' ')), 'ListParagraph', `<w:ind w:left="${360 + depth * 360}" w:hanging="280"/>`)
          continue
        }
        const image = line.trim().match(/^!\[([^\]]*)\]\(([^)\s]+)[^)]*\)$/)
        if (image) {
          const path = this.artifactPath(image[2])
          if (!(path && this.picture(path))) this.para(this.run(`[${image[1] || '图片'}]`, { italic: true }))
          i++
          continue
        }
        const paragraph = []
        while (
          i < lines.length &&
          lines[i].trim() &&
          !/^\s*(```|~~~|#{1,6}\s|>|([-*+]|\d+[.)])\s)/.test(lines[i]) &&
          !(isTableRow(lines[i]) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1]))
        )
          paragraph.push(lines[i++].replace(/\s{2,}$/, ''))
        if (paragraph.length) this.para(this.inline(paragraph.join('\n')))
        else i++
      }
    }
    artifactPath(src) {
      const decoded = (() => {
        try {
          return decodeURIComponent(src)
        } catch {
          return src
        }
      })()
      const found = decoded.match(/\/mnt\/user-data\/[^?#]+/)
      return found ? found[0] : null
    }

    file(title) {
      const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
      const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>${this.body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1300" w:bottom="1440" w:left="1300" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`
      const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`
      const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`
      const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${this.rels.join('')}</Relationships>`
      const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:creator>DeerFlow</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`
      return zip([
        { name: '[Content_Types].xml', data: types },
        { name: '_rels/.rels', data: rels },
        { name: 'docProps/core.xml', data: core },
        { name: 'word/document.xml', data: document },
        { name: 'word/styles.xml', data: STYLES },
        { name: 'word/_rels/document.xml.rels', data: documentRels },
        ...this.media,
      ])
    }
  }

  /** Width and height of a PNG or JPEG, or null for anything else. */
  function measure(bytes) {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      const view = new DataView(bytes.buffer, bytes.byteOffset)
      return { ext: 'png', width: view.getUint32(16), height: view.getUint32(20) }
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      let at = 2
      while (at + 9 < bytes.length) {
        if (bytes[at] !== 0xff) return null
        const marker = bytes[at + 1]
        const length = (bytes[at + 2] << 8) | bytes[at + 3]
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
          return { ext: 'jpeg', height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8] }
        at += 2 + length
      }
    }
    return null
  }

  const words = (content) =>
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((part) => (typeof part === 'string' ? part : part && part.type === 'text' ? part.text || '' : '')).join('')
        : ''

  /**
   * The conversation `thread` as a .docx: answers {name, data, title, pictures, turns}. get(path)
   * answers the Response for a path of DeerFlow's API (the window's fetch, signed in).
   */
  async function conversation(thread, get) {
    const json = async (path) => {
      const response = await get(path)
      if (!response.ok) throw Object.assign(new Error(`DeerFlow 回答 ${response.status}`), { status: response.status })
      return response.json()
    }
    const state = await json(`/api/langgraph/threads/${encodeURIComponent(thread)}`)
    const values = state.values || {}
    const title = (values.title || '').trim() || 'DeerFlow 对话'
    const files = Array.isArray(values.artifacts) ? values.artifacts.filter((p) => typeof p === 'string') : []

    // All messages, oldest first (the API pages 200 at a time from the newest).
    let events = []
    let before = null
    for (let page = 0; page < 20; page++) {
      const batch = await json(`/api/threads/${encodeURIComponent(thread)}/messages?limit=200${before ? `&before_seq=${before}` : ''}`)
      if (!Array.isArray(batch) || !batch.length) break
      events = [...batch, ...events]
      const lowest = Math.min(...batch.map((e) => e.seq).filter((n) => typeof n === 'number'))
      if (batch.length < 200 || !Number.isFinite(lowest)) break
      before = lowest
    }
    const seen = new Set()
    events = events.filter((e) => (e.seq == null || seen.has(e.seq) ? e.seq == null : seen.add(e.seq))).sort((a, b) => (a.seq || 0) - (b.seq || 0))

    const artifactUrl = (path) => `/api/threads/${encodeURIComponent(thread)}/artifacts${path.split('/').map(encodeURIComponent).join('/')}`
    const images = new Map()
    for (const path of files.filter((p) => /\.(png|jpe?g)$/i.test(p)).slice(0, 30)) {
      try {
        const response = await get(artifactUrl(path))
        if (!response.ok) continue
        const data = new Uint8Array(await response.arrayBuffer())
        const size = measure(data)
        if (size) images.set(path, { data, ...size })
      } catch {}
    }

    const doc = new Doc(images)
    doc.para(doc.run(title), 'Title')
    const when = new Date()
    const stamp = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`
    doc.para(doc.run(`DeerFlow 对话 · 导出于 ${stamp}`), 'Subtitle')

    let turns = 0
    let answer = ''
    const flush = () => {
      if (answer.trim()) doc.markdown(answer)
      answer = ''
    }
    for (const event of events) {
      const content = event.content
      if (!content || (content.type !== 'human' && content.type !== 'ai')) continue
      const said = words(content.content).trim()
      if (content.type === 'human') {
        if (!said) continue
        flush()
        turns++
        doc.para(doc.run(said), 'Question', QUESTION)
      } else if (said && !(content.tool_calls || []).length) {
        // The last answer of a turn is the one that counts; earlier ones were said between steps.
        answer = said
      }
    }
    flush()

    // The reports the agent wrote as Markdown files, then pictures not shown above, then all files.
    const reports = files.filter((p) => /\.md$/i.test(p)).slice(0, 5)
    for (const path of reports) {
      try {
        const response = await get(artifactUrl(path))
        if (!response.ok) continue
        const text = await response.text()
        if (text.length > 500000) continue
        doc.para(doc.run(`附：${path.split('/').pop()}`), 'Heading1')
        doc.markdown(text)
      } catch {}
    }
    const rest = [...images.keys()].filter((p) => !doc.used.has(p))
    if (rest.length) {
      doc.para(doc.run('图片'), 'Heading1')
      for (const path of rest) doc.picture(path)
    }
    if (files.length) {
      doc.para(doc.run('这个对话里生成的文件'), 'Heading1')
      for (const path of files) doc.para(doc.run(`• ${path.replace(/^\/mnt\/user-data\//, '')}`), 'ListParagraph', '<w:ind w:left="360" w:hanging="280"/>')
    }
    const stem = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/[\s.。…]+$/, '')
    const name = `${stem || 'DeerFlow 对话'}.docx`
    return { name, data: doc.file(title), title, pictures: doc.media.length, turns }
  }

  window.__dopameWord = { conversation, zip, crc32 }
})()
