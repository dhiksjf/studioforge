// @ts-nocheck
// Project finder: classifies every extracted file, finds the real model(s), follows their texture
// references (OBJ/MTL, glTF, FBX, DAE, SMD), ranks candidates and reports what is missing or unused.
import { assetResolver, imagePath, describe } from './assets'

export const candidate = /\.(glb|gltf|obj|fbx|dae|stl|ply|3ds|3mf|amf|md2|vrm|drc|smd)$/i
const PRIORITY = {
  glb: 100, gltf: 96, fbx: 92, obj: 88, vrm: 80, dae: 72, smd: 64, '3ds': 60,
  md2: 50, '3mf': 40, amf: 40, ply: 35, stl: 30, drc: 20,
}
const BAD_NAME = /(collision|collider|physics|shadow|proxy|navmesh|hitbox|(^|[_\-. /])lod[1-9]|_low(poly)?\b)/i
const GOOD_NAME = /(^|[_\-. /])(model|mesh|character|main|body|player|weapon|v_|w_|p_)/i
const dir = (p) => p.slice(0, p.lastIndexOf('/') + 1)
const ext = (p) => (p.split('.').pop() || '').toLowerCase()
const IMG_IN_TEXT = /[\w\-. ()\[\]\\/]+\.(?:png|jpe?g|bmp|gif|webp|avif|tga|tiff?)\b/gi

export function classify(p) {
  const e = ext(p)
  if (candidate.test(p)) return 'model'
  if (imagePath.test(p)) return 'texture'
  if (e === 'mtl') return 'material'
  if (['bin', 'ktx2'].includes(e)) return 'buffer'
  if (['qc', 'qci'].includes(e)) return 'qc'
  if (['mdl', 'spr', 'wad'].includes(e)) return 'goldsrc'
  if (['txt', 'md', 'pdf', 'rtf', 'html', 'url'].includes(e)) return 'doc'
  return 'other'
}

async function refsOf(map, path) {
  const blob = map.get(path),
    e = ext(path)
  if (blob.size > 96 * 1048576) return { refs: [], note: 'too large to pre-scan' }
  const refs = new Set()
  const d = dir(path)
  try {
    if (e === 'obj') {
      const text = await blob.text()
      const libs = [...text.matchAll(/^\s*mtllib[ \t]+(.+)$/gim)].map((m) => m[1].trim())
      const sibling = path.replace(/obj$/i, 'mtl')
      return { refs: [], libs: libs.length ? libs : map.has(sibling) ? [sibling] : [], kind: 'obj' }
    }
    if (e === 'mtl') {
      const text = await blob.text()
      for (const m of text.matchAll(/^\s*(?:map_\w+|bump|disp|decal|refl)\b(?:\s+-\S+(?:\s+[\d.-]+)*)*\s+(.+)$/gim))
        refs.add(m[1].trim())
    } else if (e === 'gltf') {
      const json = JSON.parse(await blob.text())
      for (const i of json.images || []) if (i.uri && !/^data:/.test(i.uri)) refs.add(decodeURIComponent(i.uri))
      for (const b of json.buffers || []) if (b.uri && !/^data:/.test(b.uri)) refs.add(decodeURIComponent(b.uri))
    } else if (e === 'glb') {
      const head = new DataView(await blob.slice(0, 20).arrayBuffer())
      const len = head.getUint32(12, true)
      const json = JSON.parse(await blob.slice(20, 20 + len).text())
      for (const i of json.images || []) if (i.uri && !/^data:/.test(i.uri)) refs.add(decodeURIComponent(i.uri))
      return { refs: [...refs], embedded: (json.images || []).filter((i) => i.bufferView !== undefined).length }
    } else if (e === 'fbx') {
      const text = new TextDecoder('latin1').decode(await blob.arrayBuffer())
      for (const m of text.matchAll(IMG_IN_TEXT)) refs.add(m[0].trim())
    } else if (e === 'dae') {
      const text = await blob.text()
      for (const m of text.matchAll(/<init_from>\s*([^<]+?)\s*<\/init_from>/gi))
        if (imagePath.test(m[1])) refs.add(m[1].replace(/^file:\/+/, ''))
    } else if (e === 'smd') {
      const text = await blob.text()
      const lines = text.split(/\r?\n/)
      const at = lines.findIndex((l) => l.trim() === 'triangles')
      if (at >= 0)
        for (let i = at + 1; i < lines.length; i++) {
          const l = lines[i].trim()
          if (l === 'end') break
          if (l && !/^-?\d/.test(l)) refs.add(/\.[^.]+$/.test(l) ? l : l + '.bmp')
        }
    }
  } catch (err) {
    return { refs: [], note: 'could not parse: ' + (err?.message || err) }
  }
  return { refs: [...refs] }
}

export async function scanProject(map, extraction, log = () => {}) {
  const paths = [...map.keys()]
  const kinds = new Map(paths.map((p) => [p, classify(p)]))
  const resolver = assetResolver(map)
  const resolve = (r, from = '') => {
    for (const attempt of [from + r, r])
      try {
        return resolver.resolve(attempt)
      } catch {}
    return null
  }
  const textures = paths.filter((p) => kinds.get(p) === 'texture')
  const used = new Map() // texture -> [models]
  const archiveStem = (extraction?.archives?.[0]?.name || '').split('/').pop().replace(/\.[^.]+$/, '').toLowerCase()
  const models = []
  const modelPaths = paths.filter((p) => kinds.get(p) === 'model' && !map.get(p).animationOnly)
  modelPaths.sort((a, b) => map.get(b).size - map.get(a).size)
  let scanned = 0
  for (const path of modelPaths) {
    const e = ext(path)
    const info = { path, ext: e, size: map.get(path).size, refs: [], found: [], missing: [], embedded: 0, notes: [] }
    if (scanned++ < 40) {
      const r = await refsOf(map, path)
      if (r.note) info.notes.push(r.note)
      info.embedded = r.embedded || 0
      let refs = r.refs || []
      if (r.libs) {
        for (const lib of r.libs) {
          const mtl = resolve(lib, dir(path))
          if (!mtl) {
            info.missing.push(lib)
            continue
          }
          info.found.push(mtl)
          refs = refs.concat((await refsOf(map, mtl)).refs.map((x) => ({ x, from: dir(mtl) })))
        }
      }
      for (const item of refs) {
        const name = typeof item === 'string' ? item : item.x
        const base = typeof item === 'string' ? dir(path) : item.from
        info.refs.push(name)
        const hit = resolve(name, base)
        if (hit) {
          if (!info.found.includes(hit)) info.found.push(hit)
          if (kinds.get(hit) === 'texture') {
            if (!used.has(hit)) used.set(hit, [])
            used.get(hit).push(path)
          }
        } else if (imagePath.test(name) || /\.bin$/i.test(name)) info.missing.push(name)
      }
    }
    // ranking
    const total = info.found.length + info.missing.length
    let score = PRIORITY[e] ?? 10
    if (total) score += 20 * (info.found.length / total) - 4 * info.missing.length
    if (info.embedded) score += 12
    score += Math.log10(Math.max(1, info.size)) * 3
    if (BAD_NAME.test(path)) score -= 25
    if (GOOD_NAME.test(path.split('/').pop())) score += 6
    const stem = path.split('/').pop().replace(/\.[^.]+$/, '').toLowerCase()
    if (archiveStem && (archiveStem.includes(stem) || stem.includes(archiveStem))) score += 10
    info.score = Math.round(score * 10) / 10
    models.push(info)
  }
  models.sort((a, b) => b.score - a.score)
  if (models.length) {
    models[0].recommended = true
    models[0].confident = models.length === 1 || models[0].score - models[1].score >= 8
  }
  const unused = textures.filter((t) => !used.has(t))
  const roles = { color: 0, normal: 0, metal: 0, rough: 0, alpha: 0, emit: 0, other: 0 }
  for (const t of textures) roles[describe(t).role || 'other']++
  const summary = {
    files: paths.length,
    models: models.length,
    textures: textures.length,
    referenced: textures.length - unused.length,
    unused: unused.length,
    missing: models.reduce((n, m) => n + m.missing.length, 0),
    roles,
    docs: paths.filter((p) => kinds.get(p) === 'doc').length,
    goldsrc: paths.filter((p) => kinds.get(p) === 'goldsrc'),
    archives: extraction?.archives?.length || 0,
    skipped: extraction?.skipped?.length || 0,
    failed: extraction?.failed || [],
    renamed: extraction?.renamed || [],
  }
  log(
    `Scan: ${summary.files} files · ${summary.models} model(s) · ${summary.textures} texture(s)` +
      (summary.missing ? ` · ${summary.missing} unresolved reference(s)` : ' · all references resolved'),
  )
  return { models, kinds, unused, summary }
}
