// @ts-nocheck
export const imagePath = /\.(?:png|jpe?g|bmp|gif|webp|avif|tga|tiff?)$/i
const clean = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
const roles = {
  color: ['basecolor', 'basecolour', 'albedo', 'diffuse', 'color', 'colour'],
  metal: ['metallic', 'metalness'],
  rough: ['roughness', 'rough'],
  normal: ['normalopengl', 'normalgl', 'normal'],
  alpha: ['opacity', 'alpha'],
  emit: ['emissive', 'emission'],
}
const names = Object.entries(roles)
  .flatMap(([role, list]) => list.map((name) => [name, role]))
  .sort(([a], [b]) => b.length - a.length)

export function describe(path) {
  const stem = path
    .split('/')
    .pop()
    .replace(/\.[^.]+$/, '')
  // Sketchfab often concatenates two truncated original names for a packed image.
  const [head, ...tails] = stem.split('-')
  const parts = [head]
  for (const tail of tails) parts.push(parts.at(-1) + '-' + tail)
  for (const part of parts) {
    const key = clean(part.replace(/_(png|jpe?g|tga)$/i, ''))
    for (const [name, role] of names) {
      if (!key.endsWith(name) || key.length === name.length) continue
      const family = key.slice(0, -name.length)
      const suffix = clean(stem.slice(part.length))
      const packed =
        role === 'metal' &&
        (suffix.startsWith(family) ||
          (suffix.length >= 8 && family.startsWith(suffix)) ||
          /rou(gh(ness)?)?$/.test(suffix))
      return { family, role, packed }
    }
  }
  return {}
}

export function assetResolver(map, onMatch) {
  const keys = [...map.keys()]
  const images = keys.filter((k) => imagePath.test(k)).map((path) => ({ path, ...describe(path) }))
  const canonical = (s) =>
    s
      .normalize('NFC')
      .toLowerCase()
      .split('/')
      .filter((x) => x && x !== '.')
      .join('/')
  const exact = new Map(keys.map((k) => [canonical(k), k]))
  function unique(matches, r) {
    if (matches.length > 1) throw Error('Ambiguous reference ' + r + ': ' + matches.join(', '))
    return matches[0]
  }
  function related(family, role) {
    if (!family || !role) return
    const group = images.filter((i) => i.family === family)
    let hits = group.filter((i) => i.role === role)
    if (!hits.length && role === 'rough') hits = group.filter((i) => i.packed)
    return unique(
      hits.map((i) => i.path),
      family + ' ' + role,
    )
  }
  // Last resort for renamed textures: unique, clearly closest filename inside the same format group.
  const grams = (s) => {
    const out = new Map()
    for (let i = 0; i < s.length - 1; i++) out.set(s.slice(i, i + 2), (out.get(s.slice(i, i + 2)) || 0) + 1)
    return out
  }
  const dice = (a, b) => {
    if (a === b) return 1
    if (a.length < 2 || b.length < 2) return 0
    const x = grams(a),
      y = grams(b)
    let hit = 0
    for (const [k, n] of x) hit += Math.min(n, y.get(k) || 0)
    return (2 * hit) / (a.length + b.length - 2)
  }
  function fuzzy(p) {
    const tga = /\.(tga|tiff?)$/i
    const stem = (x) => clean(x.split('/').pop().replace(imagePath, ''))
    const want = stem(p),
      { role } = describe(p)
    if (want.length < 3) return
    const ranked = images
      .filter((i) => tga.test(i.path) === tga.test(p))
      .filter((i) => (role ? i.role === role : !i.role || i.role === 'color'))
      .map((i) => ({ path: i.path, score: dice(want, stem(i.path)) }))
      .sort((a, b) => b.score - a.score)
    if (ranked[0]?.score >= 0.74 && (ranked[0].score - (ranked[1]?.score ?? 0) >= 0.06 || ranked[0].score >= 0.95))
      return ranked[0].path
  }
  function resolve(r) {
    let p = r.trim().replace(/^["']|["']$/g, '')
    if (map.has(p)) return p
    p = p.split(/[?#]/)[0]
    try {
      p = decodeURIComponent(p)
    } catch {}
    const stack = []
    for (const part of p.replaceAll('\\', '/').split('/')) {
      if (part === '..') stack.pop()
      else if (part && part !== '.') stack.push(part)
    }
    p = canonical(stack.join('/'))
    if (exact.has(p)) return exact.get(p)
    const bits = p.split('/')
    while (bits.length) {
      const suffix = '/' + bits.join('/')
      const hit = unique(
        keys.filter((k) => ('/' + canonical(k)).endsWith(suffix)),
        r,
      )
      if (hit) return hit
      bits.shift()
    }
    if (imagePath.test(p)) {
      const stem = (x) => clean(x.split('/').pop().replace(imagePath, ''))
      const { family, role } = describe(p)
      const hit =
        unique(
          images.filter((i) => stem(i.path) === stem(p)).map((i) => i.path),
          r,
        ) || related(family, role)
      if (hit && /\.(tga|tiff?)$/i.test(hit) === /\.(tga|tiff?)$/i.test(p)) {
        onMatch?.(r, hit)
        return hit
      }
    }
    if (imagePath.test(p)) {
      const hit = fuzzy(p)
      if (hit) {
        onMatch?.(r, hit + ' (closest name)')
        return hit
      }
    }
    throw Error('Missing dependency: ' + r + ' — include it beside the model or in a ZIP.')
  }
  return { resolve, related }
}
