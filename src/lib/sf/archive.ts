// @ts-nocheck
// Robust project extraction: ZIP / TAR / TGZ / GZ (nested up to 3 levels), loose files and dropped folders.
// - format is detected from magic bytes, not just the extension
// - paths are sanitised (never throws on odd names, never writes anywhere)
// - corrupt entries are reported and skipped instead of failing the whole archive
// - duplicate paths are kept side by side with a numeric suffix
import { ZipReader, BlobReader, configure } from '@zip.js/zip.js'
import { gunzipSync } from 'fflate'

configure({ useWebWorkers: false, useCompressionStream: true })

export const LIMITS = {
  entries: 20000,
  entryBytes: 768 * 1024 ** 2,
  totalBytes: 1536 * 1024 ** 2,
  depth: 3,
}
const JUNK =
  /(^|\/)(__MACOSX|\.git|\.svn|\.idea|\.vscode|node_modules)(\/|$)|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\._[^/]*)$/i

export const normalizePath = (p) => {
  const parts = []
  for (const part of String(p)
    .normalize('NFC')
    .replace(/\\/g, '/')
    .replace(/\0/g, '')
    .replace(/^[a-z]:/i, '')
    .split('/')) {
    if (!part || part === '.' || part === '..') continue
    parts.push(part.trim() === '' ? '_' : part)
  }
  return parts.join('/')
}

export async function sniff(blob) {
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer())
  const tar = new TextDecoder('latin1').decode(
    new Uint8Array(await blob.slice(257, 262).arrayBuffer()),
  )
  if (head[0] === 0x50 && head[1] === 0x4b && [3, 5, 7].includes(head[2])) return 'zip'
  if (head[0] === 0x1f && head[1] === 0x8b) return 'gzip'
  if (tar === 'ustar') return 'tar'
  if (head[0] === 0x37 && head[1] === 0x7a && head[2] === 0xbc && head[3] === 0xaf) return '7z'
  if (head[0] === 0x52 && head[1] === 0x61 && head[2] === 0x72 && head[3] === 0x21) return 'rar'
  return ''
}
const archiveName = /\.(zip|tar|tgz|tar\.gz|gz|7z|rar)$/i
export const isArchiveName = (n) => archiveName.test(n)
const dirOf = (p) => p.slice(0, p.lastIndexOf('/') + 1)

function parseTar(bytes) {
  const out = []
  const dec = new TextDecoder()
  let pos = 0,
    longName = ''
  const str = (a, b) => dec.decode(bytes.subarray(pos + a, pos + b)).replace(/\0[\s\S]*$/, '')
  while (pos + 512 <= bytes.length) {
    if (bytes.subarray(pos, pos + 512).every((v) => !v)) break
    let name = str(0, 100)
    const size = parseInt(str(124, 136).trim() || '0', 8) || 0,
      type = str(156, 157) || '0',
      prefix = str(345, 500)
    if (prefix) name = prefix + '/' + name
    pos += 512
    const body = bytes.subarray(pos, pos + size)
    if (type === 'L') longName = dec.decode(body).replace(/\0[\s\S]*$/, '')
    else if (type === '0') {
      out.push({ name: longName || name, data: body })
      longName = ''
    } else longName = ''
    pos += Math.ceil(size / 512) * 512
  }
  return out
}

async function nestedKind(path, blob) {
  if (!isArchiveName(path) || blob.size < 4) return ''
  const kind = await sniff(blob)
  return kind === '7z' || kind === 'rar' ? '' : kind
}

/**
 * @param files File[] (File objects may carry webkitRelativePath)
 * @returns { map: Map<string, Blob>, report }
 */
export async function extract(files, signal, log = () => {}) {
  const map = new Map(),
    seen = new Set(),
    report = {
      archives: [],
      skipped: [],
      failed: [],
      renamed: [],
      sanitized: 0,
      files: 0,
      bytes: 0,
    }
  let total = 0,
    count = 0

  function guard(n, label) {
    if (n > LIMITS.entryBytes)
      throw Error(
        `${label} is ${(n / 1048576).toFixed(0)} MiB — a single asset may be at most ${LIMITS.entryBytes / 1048576} MiB.`,
      )
    if (++count > LIMITS.entries)
      throw Error(`Too many files (limit ${LIMITS.entries.toLocaleString()}). Split the project.`)
    if ((total += n) > LIMITS.totalBytes)
      throw Error(
        `Project exceeds ${LIMITS.totalBytes / 1048576} MiB when extracted. Split the project.`,
      )
  }
  function add(raw, blob) {
    let p = normalizePath(raw)
    if (p !== String(raw).replace(/\\/g, '/')) report.sanitized++
    if (!p) return
    if (JUNK.test(p)) {
      report.skipped.push({ path: p, reason: 'system / metadata file' })
      return
    }
    if (seen.has(p.toLowerCase())) {
      const dot = p.lastIndexOf('.') > p.lastIndexOf('/') ? p.lastIndexOf('.') : p.length
      let n = 2,
        q
      do q = `${p.slice(0, dot)} (${n++})${p.slice(dot)}`
      while (seen.has(q.toLowerCase()))
      report.renamed.push({ from: p, to: q })
      p = q
    }
    seen.add(p.toLowerCase())
    map.set(p, blob)
    report.files++
    report.bytes += blob.size
  }

  const queue = files.map((file) => ({ file, prefix: '', depth: 0 }))
  for (const item of queue) {
    signal?.throwIfAborted()
    const { file, prefix, depth } = item
    const kind = file.size > 0 ? await sniff(file) : ''
    if (!kind) {
      if (/\.zip$/i.test(file.name) && file.size > 0)
        throw Error(
          `${file.name} is not a readable ZIP (damaged download?). Re-download or re-zip it.`,
        )
      guard(file.size, file.name)
      add(prefix + (file.webkitRelativePath || file.name), file)
      continue
    }
    if (kind === '7z' || kind === 'rar')
      throw Error(
        `${file.name} is a ${kind.toUpperCase()} archive. Browsers cannot unpack it — re-compress it as .zip (or drop the extracted folder).`,
      )
    if (depth >= LIMITS.depth) {
      report.skipped.push({
        path: prefix + file.name,
        reason: `archive nested deeper than ${LIMITS.depth} levels`,
      })
      continue
    }
    log(`Extracting ${prefix ? prefix.replace(/\/$/, '') : file.name} (${kind})`)
    const info = { name: prefix ? prefix.replace(/\/$/, '') : file.name, kind, entries: 0, bytes: file.size, depth }
    report.archives.push(info)
    const handle = async (path, blob) => {
      info.entries++
      const inner = await nestedKind(path, blob)
      if (inner)
        queue.push({
          file: new File([blob], path.split('/').pop()),
          prefix: prefix + path + '/',
          depth: depth + 1,
        })
      else add(prefix + path, blob)
    }
    try {
      if (kind === 'zip') {
        const reader = new ZipReader(new BlobReader(file))
        try {
          for await (const e of reader.getEntriesGenerator()) {
            signal?.throwIfAborted()
            if (e.directory) continue
            const path = e.filename
            if (JUNK.test(normalizePath(path))) {
              report.skipped.push({ path, reason: 'system / metadata file' })
              continue
            }
            if (e.encrypted) {
              report.failed.push({ path: prefix + path, reason: 'password protected' })
              continue
            }
            if (
              e.uncompressedSize > 64 * 1048576 &&
              e.uncompressedSize > Math.max(1, e.compressedSize) * 1000
            ) {
              report.failed.push({ path: prefix + path, reason: 'suspicious compression ratio' })
              continue
            }
            guard(e.uncompressedSize, path)
            try {
              const parts = []
              await e.getData(
                new WritableStream({
                  write(data) {
                    parts.push(data)
                  },
                }),
                { checkSignature: true, signal },
              )
              await handle(path, new Blob(parts))
            } catch (err) {
              if (signal?.aborted) throw err
              report.failed.push({ path: prefix + path, reason: err?.message || 'corrupt entry' })
            }
          }
        } finally {
          await reader.close()
        }
      } else if (kind === 'gzip') {
        const bytes = gunzipSync(new Uint8Array(await file.arrayBuffer()))
        const isTar = new TextDecoder('latin1').decode(bytes.subarray(257, 262)) === 'ustar'
        if (isTar)
          for (const e of parseTar(bytes)) {
            guard(e.data.length, e.name)
            await handle(e.name, new Blob([e.data]))
          }
        else {
          const inner = file.name.replace(/\.(gz|tgz)$/i, '') || 'file'
          guard(bytes.length, inner)
          await handle(inner, new Blob([bytes]))
        }
      } else if (kind === 'tar') {
        for (const e of parseTar(new Uint8Array(await file.arrayBuffer()))) {
          guard(e.data.length, e.name)
          await handle(e.name, new Blob([e.data]))
        }
      }
    } catch (e) {
      if (signal?.aborted) throw e
      throw Error(`${file.name}: ${e.message}. Repack the project or select the files directly.`)
    }
    if (!info.entries) report.failed.push({ path: info.name, reason: 'archive contains no files' })
  }
  return { map, report }
}

/** Walk a dropped DataTransfer, including whole folders. */
export async function filesFromDrop(dt) {
  const items = [...(dt.items || [])].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null))
  if (!items.length || items.some((i) => !i)) return [...dt.files]
  const out = []
  async function walk(entry, path) {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej))
      const named = new File([file], file.name, { type: file.type, lastModified: file.lastModified })
      Object.defineProperty(named, 'webkitRelativePath', { value: path + file.name })
      out.push(named)
    } else if (entry.isDirectory) {
      const reader = entry.createReader()
      for (;;) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej))
        if (!batch.length) break
        for (const child of batch) await walk(child, path + entry.name + '/')
      }
    }
  }
  for (const entry of items) await walk(entry, '')
  return out
}
