// @ts-nocheck
import { compile } from './compiler'
self.onmessage = ({ data }) => {
  try {
    const result = compile(data, (log) => self.postMessage({ log }))
    self.postMessage({ result })
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}
