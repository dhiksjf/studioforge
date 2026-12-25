// @ts-nocheck
import licenses from './notice'
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js'
import { validate } from './validate'
import { Matrix4, Euler, Vector3 } from 'three'
function check(ok, msg) {
  if (!ok) throw Error(msg)
}
let OUTPUT_LIMIT = 128 * 1024 * 1024
function file() {
  let buf = new Uint8Array(4096),
    v = new DataView(buf.buffer),
    end = 0
  function alloc(n, align = 4) {
    const p = Math.ceil(end / align) * align
    end = p + n
    check(
      end < OUTPUT_LIMIT,
      'Output exceeds ' + Math.round(OUTPUT_LIMIT / 1048576) + ' MiB budget. Reduce texture size.',
    )
    if (end > buf.length) {
      const b = new Uint8Array(Math.max(end, buf.length * 2))
      b.set(buf)
      buf = b
      v = new DataView(b.buffer)
    }
    return p
  }
  const I = (p, x) => v.setInt32(p, x, true),
    B = (p, x) => v.setUint8(p, x),
    S = (p, x) => {
      check(
        x >= -32768 && x <= 65535,
        '16-bit offset or UV overflow; reduce FPS, tile range or texture size',
      )
      v.setUint16(p, x, true)
    },
    F = (p, ...a) =>
      a.forEach((x, i) => {
        check(Number.isFinite(Math.fround(x)), 'Invalid floating point data')
        v.setFloat32(p + i * 4, x, true)
      }),
    T = (p, s) => buf.set(strToU8(s), p),
    put = (p, b) => buf.set(b, p)
  return { alloc, I, B, S, F, T, put, finish: () => buf.slice(0, end) }
}
function palette(t, dither) {
  const { data, w, h, masked } = t,
    colors = new Map(),
    key = (i) => (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3]) {
      const k = key(i)
      colors.set(k, (colors.get(k) || 0) + 1)
    }
  const buckets = [Array.from(colors, ([k, n]) => [k >> 16, (k >> 8) & 255, k & 255, n])]
  if (!colors.size) buckets[0].push([0, 0, 0, 1])
  const size = masked ? 255 : 256
  function score(a) {
    let best = -1
    for (let c = 0; c < 3; c++) {
      let min = 255,
        max = 0,
        total = 0
      for (const p of a) {
        min = Math.min(min, p[c])
        max = Math.max(max, p[c])
        total += p[3]
      }
      if (max - min > best) {
        best = max - min
        a.channel = c
        a.score = best * Math.sqrt(total)
      }
    }
  }
  score(buckets[0])
  while (buckets.length < size) {
    buckets.sort((a, b) => b.score - a.score)
    const a = buckets[0]
    if (!a.score) break
    const c = a.channel
    a.sort((x, y) => x[c] - y[c])
    const b = a.splice(a.length >> 1)
    score(a)
    score(b)
    buckets.push(b)
  }
  const pal = new Uint8Array(768),
    idx = new Uint8Array(w * h)
  buckets.forEach((a, i) => {
    const total = a.reduce((s, p) => s + p[3], 0)
    for (let c = 0; c < 3; c++)
      pal[3 * i + c] = Math.round(a.reduce((s, p) => s + p[c] * p[3], 0) / total)
  })
  if (masked) pal[767] = 255
  const cache = new Map()
  for (let i = 0; i < idx.length; i++) {
    const j = i * 4
    if (!data[j + 3]) {
      idx[i] = 255
      continue
    }
    const delta =
        dither && colors.size > size ? [-5, 2, 5, -2][(i % 2) + 2 * (Math.floor(i / w) % 2)] : 0,
      k = key(j) * 16 + delta
    if (cache.has(k)) {
      idx[i] = cache.get(k)
      continue
    }
    let best = Infinity
    for (let c = 0; c < buckets.length; c++) {
      let distance = 0
      for (let z = 0; z < 3; z++) distance += (data[j + z] + delta - pal[c * 3 + z]) ** 2
      if (distance < best) {
        best = distance
        idx[i] = c
      }
    }
    cache.set(k, idx[i])
  }
  const { alloc, T, I, S, B, put, finish } = file()
  alloc(1078 + idx.length)
  T(0, 'BM')
  I(2, 1078 + idx.length)
  I(10, 1078)
  I(14, 40)
  I(18, w)
  I(22, h)
  S(26, 1)
  S(28, 8)
  I(34, idx.length)
  I(46, 256)
  for (let i = 0; i < 768; i++) B(54 + 4 * Math.floor(i / 3) + 2 - (i % 3), pal[i])
  for (let y = 0; y < h; y++) put(1078 + (h - 1 - y) * w, idx.subarray(y * w, (y + 1) * w))
  return { idx, pal, bmp: finish(), colors: colors.size }
}
function plan(parts, merge) {
  const out = []
  for (const part of merge ? [{ name: 'combined', tris: parts.flatMap((p) => p.tris) }] : parts) {
    let p
    for (const t of part.tris) {
      const keys = t.corners.map((c) => [c.b, ...c.p].join(',')),
        ns = t.corners.map((c) => [t.mi, c.b, ...c.n].join(','))
      if (
        !p ||
        p.v.size + keys.filter((k) => !p.v.has(k)).length > 2048 ||
        p.n.size + ns.filter((k) => !p.n.has(k)).length > 2048 ||
        p.tris.length === 20000
      ) {
        p = {
          name: part.name,
          optional: part.optional,
          v: new Map(),
          n: new Set(),
          tris: [],
          groups: new Map(),
        }
        out.push(p)
      }
      p.tris.push(t)
      if (!p.groups.has(t.mi)) p.groups.set(t.mi, [])
      p.groups.get(t.mi).push(t)
      t.corners.forEach((c, i) => {
        if (!p.v.has(keys[i])) p.v.set(keys[i], c)
        p.n.add(ns[i])
      })
    }
  }
  return out
}
// Fixed-size Studio strings include a NUL terminator. Keep unique source names intact.
function labelEntries(entries) {
  const used = new Set()
  for (const entry of entries) {
    const base = (entry.name || 'unnamed').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 31)
    let label = base,
      n = 1
    while (used.has(label.toLowerCase())) {
      const suffix = '_' + n++
      label = base.slice(0, 31 - suffix.length) + suffix
    }
    used.add(label.toLowerCase())
    entry.label = label
  }
}
function bounds(parts, seq) {
  const lo = [Infinity, Infinity, Infinity],
    hi = lo.map((v) => -v),
    local = new Map()
  for (const p of parts)
    for (const c of p.v.values()) {
      if (!local.has(c.b)) local.set(c.b, [c.p.slice(), c.p.slice()])
      const [a, b] = local.get(c.b)
      c.p.forEach((x, i) => {
        a[i] = Math.min(x, a[i])
        b[i] = Math.max(x, b[i])
      })
    }
  for (const frame of seq.frames) {
    const world = []
    frame.forEach(([x, y, z, r, s, t], i) => {
      const m = new Matrix4().makeRotationFromEuler(new Euler(r, s, t, 'ZYX')).setPosition(x, y, z)
      if (i) m.premultiply(world[seq.parents[i]])
      world.push(m)
      if (local.has(i)) {
        const a = local.get(i)
        for (let j = 0; j < 8; j++)
          new Vector3(a[j & 1][0], a[(j >> 1) & 1][1], a[j >> 2][2])
            .applyMatrix4(m)
            .toArray()
            .forEach((v, k) => {
              lo[k] = Math.min(lo[k], v - 0.01)
              hi[k] = Math.max(hi[k], v + 0.01)
            })
      }
    })
  }
  return [...lo, ...hi]
}
function hitboxes(parts) {
  const boxes = new Map()
  for (const part of parts)
    for (const { b, p } of part.v.values()) {
      if (!boxes.has(b)) boxes.set(b, [...p, ...p])
      const box = boxes.get(b)
      p.forEach((v, k) => {
        box[k] = Math.min(box[k], v - 0.01)
        box[k + 3] = Math.max(box[k + 3], v + 0.01)
      })
    }
  return [...boxes]
}
function write(name, parts, bones, seq, tex, boxes) {
  const { alloc, T, I, S, B, F, put, finish } = file()
  alloc(244)
  T(0, 'IDST')
  I(4, 10)
  T(8, name + '.mdl')
  const table = (p, n, size) => {
    I(p, n)
    const start = alloc(n * size)
    I(p + 4, start)
    return start
  }
  const bone = table(140, bones.length, 112)
  bones.forEach((b, i) => {
    const p = bone + i * 112
    T(p, b.label)
    I(p + 32, b.parent)
    I(p + 36, 3)
    for (let j = 0; j < 6; j++) I(p + 40 + 4 * j, -1)
    F(p + 64, ...b.value)
    F(p + 88, ...b.scale)
  })
  if (boxes.length) {
    const start = table(156, boxes.length, 32)
    boxes.forEach(([bone, coords], i) => {
      const offset = start + i * 32
      I(offset, bone)
      I(offset + 4, 0)
      F(offset + 8, ...coords)
    })
  }
  const desc = table(164, seq.length, 176),
    group = table(172, 1, 104)
  T(group, 'default')
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  seq.forEach((s, i) => {
    const p = desc + i * 176
    T(p, s.label)
    F(p + 32, s.fps)
    I(p + 36, 1)
    I(p + 56, s.frames.length)
    if (s.events.length) {
      const start = table(p + 48, s.events.length, 76)
      s.events.forEach((event, k) => {
        const off = start + k * 76
        I(off, event.frame)
        I(off + 4, event.event)
        T(off + 12, event.option)
      })
    }
    const bb = bounds(parts, s)
    F(p + 96, ...bb)
    bb.forEach((x, j) => (box[j] = j < 3 ? Math.min(box[j], x) : Math.max(box[j], x)))
    I(p + 120, 1)
    const anim = alloc(bones.length * 12)
    I(p + 124, anim)
    bones.forEach((b, k) =>
      b.value.forEach((v, j) => {
        const values = s.frames.map((f) => Math.round((f[k][j] - v) / b.scale[j]))
        if (!values.some(Boolean)) return
        const base = anim + 12 * k
        S(base + 2 * j, alloc(0, 2) - base)
        // mstudioanimvalue_t: literal samples followed by repetitions of the last one.
        for (let z = 0; z < values.length;) {
          const limit = Math.min(255, values.length - z)
          let valid = 1
          while (valid < limit) {
            if (
              valid + 1 < limit &&
              values[z + valid - 1] === values[z + valid] &&
              values[z + valid] === values[z + valid + 1]
            )
              break
            valid++
          }
          let total = valid
          while (total < limit && values[z + total] === values[z + valid - 1]) total++
          const q = alloc(2 + valid * 2, 2)
          B(q, valid)
          B(q + 1, total)
          for (let a = 0; a < valid; a++) S(q + 2 + a * 2, values[z + a])
          z += total
        }
      }),
    )
  })
  F(88, ...box)
  F(112, ...box)
  let base = 1
  const body = table(204, parts.length, 76)
  parts.forEach((part, i) => {
    const variants = part.optional ? 2 : 1,
      m = alloc(112 * variants),
      p = body + i * 76
    T(p, part.label)
    I(p + 64, variants)
    I(p + 68, base)
    if (part.optional) T(m + 112, 'blank')
    base *= variants
    I(p + 72, m)
    T(m, part.label)
    F(m + 68, Math.max(...box.map(Math.abs)) * 1.733)
    const mesh = table(m + 72, part.groups.size, 20)
    const verts = [...part.v.values()],
      norms = [],
      ids = new Map([...part.v.keys()].map((k, i) => [k, i]))
    let gi = 0
    for (const [mi, tris] of part.groups) {
      const q = mesh + gi++ * 20,
        ns = new Map(),
        start = norms.length
      I(q, tris.length)
      I(q + 8, mi)
      let a = alloc(tris.length * 26 + 2)
      I(q + 4, a)
      for (const t of tris) {
        S(a, 3)
        a += 2
        for (const c of t.corners) {
          const k = [c.b, ...c.n].join(',')
          if (!ns.has(k)) {
            ns.set(k, norms.length)
            norms.push(c)
          }
          S(a, ids.get([c.b, ...c.p].join(',')))
          S(a + 2, ns.get(k))
          c.st.forEach((v, j) => {
            check(v <= 32767, 'UV exceeds signed 16-bit limit')
            S(a + 4 + j * 2, v)
          })
          a += 8
        }
      }
      I(q + 12, ns.size)
      I(q + 16, start)
    }
    for (const [a, list, key] of [
      [m + 80, verts, 'p'],
      [m + 92, norms, 'n'],
    ]) {
      const info = table(a, list.length, 1),
        data = alloc(list.length * 12)
      I(a + 8, data)
      list.forEach((c, j) => {
        B(info + j, c.b)
        F(data + 12 * j, ...c[key])
      })
    }
  })
  const texture = table(180, tex.length, 80)
  I(192, tex.length)
  const skin = table(196, tex.swap ? 2 : 1, tex.length * 2)
  if (tex.swap) tex.swap.forEach((v, i) => S(skin + 2 * (tex.length + i), v))
  I(188, alloc(0))
  tex.forEach((t, i) => {
    S(skin + i * 2, i)
    const p = texture + i * 80
    T(p, t.name)
    I(p + 64, t.masked ? 64 : 0)
    I(p + 68, t.w)
    I(p + 72, t.h)
    const q = alloc(t.idx.length + 768)
    I(p + 76, q)
    put(q, t.idx)
    put(q + t.idx.length, t.pal)
  })
  I(72, alloc(0))
  return finish()
}
function source(name, parts, bones, seq, tex, files, boxes) {
  const head =
      'version 1\nnodes\n' +
      bones.map((b, i) => `${i} "${b.label}" ${b.parent}`).join('\n') +
      '\nend\nskeleton\n',
    frame = (a, j) => `time ${j}\n` + a.map((v, i) => i + ' ' + v.join(' ')).join('\n') + '\n'
  let qc = `$modelname "${name}.mdl"\n$cd "."\n$cdtexture "."\n$scale 1\n`
  for (const [b, coords] of boxes) qc += `$hbox 0 "${bones[b].label}" ${coords.join(' ')}\n`
  const world = []
  bones.forEach(({ value: [x, y, z, r, s, t], parent }, i) => {
    const m = new Matrix4().makeRotationFromEuler(new Euler(r, s, t, 'ZYX')).setPosition(x, y, z)
    if (i) m.premultiply(world[parent])
    world.push(m)
  })
  parts.forEach((p) => {
    qc += p.optional
      ? `$bodygroup "${p.label}" {\n studio "body_${p.label}"\n blank\n}\n`
      : `$body "${p.label}" "body_${p.label}"\n`
    let txt =
      head +
      frame(
        bones.map((b) => b.value),
        0,
      ) +
      'end\ntriangles\n'
    for (const t of p.tris) {
      txt += tex[t.mi].name + '\n'
      for (const c of [...t.corners].reverse())
        txt +=
          [
            c.b,
            ...c.wp,
            ...new Vector3(...c.n).transformDirection(world[c.b]).toArray(),
            c.uv[0],
            1 - c.uv[1],
          ].join(' ') + '\n'
    }
    files['body_' + p.label + '.smd'] = strToU8(txt + 'end\n')
  })
  if (tex.swap)
    qc += `$texturegroup skinfamilies\n{\n { ${tex.map((t) => t.name).join(' ')} }\n { ${tex.swap.map((i) => tex[i].name).join(' ')} }\n}\n`
  seq.forEach((s) => {
    qc += `$sequence "${s.label}" "anim_${s.label}" fps ${s.fps} loop ${s.events.map((e) => `{ event ${e.event} ${e.frame} ${e.option ? '"' + e.option + '"' : ''} }`).join(' ')}\n`
    files['anim_' + s.label + '.smd'] = strToU8(head + s.frames.map(frame).join('') + 'end\n')
  })
  files[name + '.qc'] = strToU8(qc)
}
export function compile(input, log) {
  const { bones, seq, textures, opt, warnings } = input,
    files = {},
    outputs = []
  const bypass = opt.mode === 'Bypass'
  OUTPUT_LIMIT = (bypass ? 480 : 128) * 1024 * 1024
  if (bypass) {
    // Bypass keeps every triangle, UV, weight and texel. Switchable parts multiply the bodygroup base
    // (an int32 value), so only the first 24 can stay switchable.
    let kept = 0
    for (const p of input.parts)
      if (p.optional && ++kept > 24) p.optional = false
    if (kept > 24)
      warnings.push('Bypass: only the first 24 switchable parts stay switchable; the rest are always visible.')
  }
  check(
    opt.mode !== 'Merge' || !input.parts.some((p) => p.optional),
    'Merging would remove optional bodygroups. Clear optional parts or choose split files.',
  )
  const parts = plan(input.parts, opt.mode === 'Merge')
  const batches = []
  let units = 0
  for (const part of parts) {
    const cost = part.optional ? 2 : 1
    if (!units || (!bypass && units + cost > 32)) {
      units = 0
      batches.push([])
    }
    batches.at(-1).push(part)
    units += cost
  }
  if (batches.length > 1 && opt.mode !== 'Split') return { overflow: parts.length }
  check(seq.length <= 2048, 'Sequence limit: 2048')
  log('Indexing diffuse textures • 8-bit palettes')
  textures.forEach((t, i) => {
    Object.assign(t, palette(t, opt.dither))
    t.name = (t.masked ? '{' : '') + 'material_' + i + '.bmp'
    files[t.name] = t.bmp
    if (t.colors > 256 - t.masked) warnings.push(t.name + ': ' + t.colors + ' colors quantized')
  })
  labelEntries(parts)
  labelEntries(bones)
  labelEntries(seq)
  bones.forEach((b, i) => {
    b.scale = b.value.map((v, k) => {
      let delta = 0.00001
      for (const s of seq) for (const f of s.frames) delta = Math.max(delta, Math.abs(f[i][k] - v))
      return delta / 32760
    })
  })
  for (const clip of seq) {
    // Reserve enough space for each active channel's worst case RLE stream.
    const source = clip.frames
    let channels = 0
    bones.forEach((bone, i) =>
      bone.value.forEach((x, k) => {
        if (source.some((f) => Math.round((f[i][k] - x) / bone.scale[k]))) channels++
      }),
    )
    const limit = Math.floor((65000 - 12 * bones.length) / Math.max(1, channels) / 3) - 2
    if (source.length > limit) {
      const factor = (limit - 1) / (source.length - 1)
      clip.frames = Array.from({ length: limit }, (_, i) => source[Math.round(i / factor)])
      clip.fps *= factor
      for (const event of clip.events) event.frame = Math.round(event.frame * factor)
      warnings.push(
        clip.name + ': resampled to ' + clip.fps.toFixed(2) + ' FPS for 16-bit animation offsets',
      )
    }
  }
  seq.forEach((s, i) => {
    s.parents = bones.map((b) => b.parent)
  })
  if (bypass && parts.length > 32)
    warnings.push(
      `Bypass: ${parts.length} bodyparts in one MDL (the SDK compiler limit is 32). Every triangle is kept, but this is outside SDK limits: test it in your target game before sharing.`,
    )
  log(`Compiling IDST v10 • ${parts.length} bodyparts • ${seq.length} sequences`)
  for (const [i, batch] of batches.entries()) {
    const name = opt.name + (batches.length > 1 ? '_' + (i + 1) : '')
    const refs = [...new Set(batch.flatMap((p) => [...p.groups.keys()]))]
    const alt = Number(opt.swap || 0)
    if (alt) {
      check(
        textures[alt] && textures[0].w === textures[alt].w && textures[0].h === textures[alt].h,
        'Skin swap requires identical converted texture dimensions.',
      )
      for (const k of [0, alt]) if (!refs.includes(k)) refs.push(k)
    }
    const localTextures = refs.map((k) => textures[k])
    if (alt) localTextures.swap = refs.map((k) => refs.indexOf(k === 0 ? alt : k === alt ? 0 : k))
    for (const part of batch) {
      part.groups = new Map([...part.groups].map(([mi, tris]) => [refs.indexOf(mi), tris]))
      for (const t of part.tris) t.mi = refs.indexOf(t.mi)
    }
    const boxes = opt.hitboxes ? hitboxes(batch) : []
    const data = write(name, batch, bones, seq, localTextures, boxes)
    log('Reading back ' + name + '.mdl')
    const report = validate(data, batch, bones, seq, localTextures, boxes)
    outputs.push({ name: name + '.mdl', data, report })
    files[name + '.mdl'] = data
    source(name, batch, bones, seq, localTextures, files, boxes)
  }
  const report = JSON.stringify(
    {
      target: 'GoldSrc Studio v10',
      settings: opt,
      warnings,
      outputs: outputs.map(({ name, report }) => ({ name, ...report })),
    },
    null,
    2,
  )
  files['report.json'] = strToU8(report)
  files['NOTICE.txt'] = strToU8(licenses)
  log('Packaging sources and textures')
  return { outputs, warnings, files, zip: zipSync(files, { level: 5 }) }
}
