// @ts-nocheck
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js'
import { load, dispose } from './import'
import { prepare } from './scene'
import { runCompiler } from './run-compiler'

/** The server allows 30 conversion starts per 10 minutes. */
export const BATCH_LIMIT = 25

/** Converts several models with the same settings into one ZIP. One token per successful model. */
export async function convertBatch({ map, paths, opt, gate, stem, log, progress, signal }) {
  const entries = {},
    rows = [],
    used = new Set()
  for (const [index, path] of paths.slice(0, BATCH_LIMIT).entries()) {
    signal.throwIfAborted()
    let name = stem(path)
    for (let n = 2; used.has(name.toLowerCase()); n++) name = stem(path).slice(0, 43) + '_' + n
    used.add(name.toLowerCase())
    const label = `[${index + 1}/${Math.min(paths.length, BATCH_LIMIT)}] ${name}`
    let scene, ticket
    try {
      progress(label + ': importing')
      scene = await load(map, path)
      signal.throwIfAborted()
      const mode = opt.mode === 'Fit' || opt.mode === 'Bypass' ? opt.mode : 'Preserve'
      const settings = {
        ...opt,
        name,
        mode,
        optional: [],
        events: '',
        swap: 0,
        up: /\.stl$/i.test(path) ? 'Z' : opt.up,
      }
      const started = await gate.start({ sourceName: path, outputName: name, mode })
      if (!started.ok) {
        rows.push({ name, ok: false, note: started.error })
        log(started.error, 'warn')
        break
      }
      ticket = started.ticket
      const ir = await prepare(scene, settings, (t) => progress(label + ': ' + t), signal)
      ir.opt = { ...ir.opt, source: path }
      let out = await runCompiler(ir, (t) => progress(label + ': ' + t), signal)
      if (out.overflow) {
        log(label + ': over 32 bodyparts, splitting into several files', 'warn')
        ir.opt.mode = 'Split'
        out = await runCompiler(ir, (t) => progress(label + ': ' + t), signal)
      }
      signal.throwIfAborted()
      for (const [file, data] of Object.entries(out.files))
        entries[name + '/' + file] = typeof data === 'string' ? strToU8(data) : data
      const triangles = out.outputs.reduce((n, o) => n + o.report.triangles, 0)
      const bytes = out.outputs.reduce((n, o) => n + o.data.length, 0)
      await gate.finish(ticket, {
        status: 'success',
        triangles,
        bodyparts: out.outputs.reduce((n, o) => n + o.report.bodyparts, 0),
        outputBytes: bytes,
        outputFiles: out.outputs.length,
      })
      ticket = ''
      rows.push({ name, ok: true, note: `${triangles.toLocaleString()} triangles · ${out.outputs.length} MDL` })
      log(label + ': done', 'success')
    } catch (e) {
      if (ticket)
        await gate.finish(ticket, {
          status: signal.aborted ? 'cancelled' : 'failed',
          error: e?.message || String(e),
        })
      if (signal.aborted) throw e
      rows.push({ name, ok: false, note: e?.message || String(e) })
      log(label + ': ' + (e?.message || e), 'error')
    } finally {
      if (scene) dispose(scene)
    }
  }
  const done = rows.filter((r) => r.ok).length
  return { rows, done, zip: done ? zipSync(entries, { level: 6 }) : null }
}
