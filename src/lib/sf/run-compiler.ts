// @ts-nocheck
import { compile } from './compiler'

// Compiles in a dedicated worker; falls back to the main thread if workers cannot start.
export async function runCompiler(ir, progress, signal) {
  let worker
  try {
    worker = new Worker(new URL('./compile.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    worker = null
  }
  if (!worker) return compile(ir, progress)
  try {
    return await new Promise((resolve, reject) => {
      let started = false
      worker.onmessage = ({ data }) => {
        started = true
        if (data.error) reject(Error(data.error))
        else if (data.log) progress(data.log)
        else resolve(data.result)
      }
      worker.onerror = (e) => {
        if (!started) reject({ fallback: true })
        else reject(Error(e.message || 'Compiler stopped; reduce source size.'))
      }
      signal?.addEventListener('abort', () => reject(Error('Cancelled')), { once: true })
      worker.postMessage(ir)
    })
  } catch (e) {
    if (e && e.fallback) return compile(ir, progress)
    throw e
  } finally {
    worker.terminate()
  }
}
