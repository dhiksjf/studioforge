// @ts-nocheck
import { loadGoldsrc } from '../../../node_modules/@gmvjs/goldsrc/dist/mdl.js'
export function validate(bytes, parts, bones, clips, textures, boxes = []) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.length),
    I = (p) => d.getInt32(p, true),
    S = (p) => d.getUint16(p, true),
    F = (p) => d.getFloat32(p, true),
    B = (p) => d.getUint8(p)
  const assert = (ok, field) => {
      if (!ok) throw Error('MDL validation: ' + field)
    },
    ptr = (p, n) => {
      const a = I(p)
      assert(a >= 244 && a + n <= bytes.length, 'range at ' + p)
      return a
    },
    eq = (p, v) => assert(F(p) === Math.fround(v), 'float at ' + p)
  assert(I(0) === 0x54534449 && I(4) === 10 && I(72) === bytes.length, 'IDST v10 header')
  assert(
    I(140) === bones.length &&
      I(164) === clips.length &&
      I(172) === 1 &&
      I(180) === textures.length &&
      I(192) === textures.length &&
      I(196) === (textures.swap ? 2 : 1) &&
      I(204) === parts.length,
    'section counts',
  )
  assert(I(156) === boxes.length, 'hitbox count')
  if (boxes.length) {
    const start = ptr(160, boxes.length * 32)
    boxes.forEach(([bone, coords], i) => {
      const p = start + 32 * i
      assert(I(p) === bone && bone < bones.length && I(p + 4) === 0, 'hitbox bone')
      coords.forEach((v, k) => eq(p + 8 + k * 4, v))
    })
  }
  ptr(176, 104)
  const bone = ptr(144, 112 * bones.length)
  bones.forEach((b, i) => {
    const p = bone + 112 * i
    assert(I(p + 32) === b.parent && b.parent < i, 'bone parent')
    b.value.forEach((v, k) => eq(p + 64 + 4 * k, v))
  })
  const anim = ptr(168, 176 * clips.length)
  clips.forEach((clip, i) => {
    const p = anim + i * 176
    eq(p + 32, clip.fps)
    assert(I(p + 48) === clip.events.length, 'event count')
    if (clip.events.length) {
      const start = ptr(p + 52, 76 * clip.events.length)
      clip.events.forEach((e, k) => {
        const o = start + 76 * k
        assert(
          I(o) === e.frame &&
            I(o + 4) === e.event &&
            new TextDecoder().decode(bytes.slice(o + 12, o + 12 + e.option.length)) === e.option,
          'animation event',
        )
      })
    }
    assert(I(p + 56) === clip.frames.length && I(p + 120) === 1, 'sequence ' + i)
    const a = ptr(p + 124, 12 * bones.length)
    bones.forEach((b, k) =>
      b.value.forEach((v, j) => {
        const base = a + 12 * k,
          offset = S(base + j * 2),
          scale = F(bone + 112 * k + 88 + j * 4)
        let q = base + offset,
          l = 0
        while (l < clip.frames.length) {
          const n = offset ? B(q + 1) : clip.frames.length,
            valid = offset ? B(q) : n
          assert(valid > 0 && valid <= n && l + n <= clip.frames.length, 'animation run')
          for (let z = 0; z < n; z++) {
            const delta = offset ? d.getInt16(q + 2 + 2 * Math.min(z, valid - 1), true) : 0
            assert(
              Math.abs(clip.frames[l++][k][j] - v - delta * scale) <= scale * 0.51 + 1e-7,
              'animation sample',
            )
          }
          q += 2 + 2 * valid
        }
      }),
    )
  })
  const skin = ptr(200, textures.length * 2 * I(196)),
    tex = ptr(184, textures.length * 80)
  textures.forEach((t, i) => {
    const p = tex + 80 * i
    if (textures.swap) assert(S(skin + 2 * (textures.length + i)) === textures.swap[i], 'alternate skin')
    assert(
      S(skin + 2 * i) === i && I(p + 68) === t.w && I(p + 72) === t.h && t.w % 8 === 0 && t.h % 8 === 0,
      'texture ' + i,
    )
    const a = ptr(p + 76, t.idx.length + 768)
    assert(
      t.idx.every((v, j) => B(a + j) === v) && t.pal.every((v, j) => B(a + t.idx.length + j) === v),
      'palette/pixels',
    )
  })
  let triangles = 0,
    vertices = 0,
    base = 1
  const body = ptr(208, parts.length * 76)
  parts.forEach((part, i) => {
    const p = body + 76 * i,
      m = ptr(p + 72, 112),
      nv = I(m + 80),
      nn = I(m + 92),
      nm = I(m + 72)
    if (part.optional) assert(I(m + 112 + 72) === 0, 'blank submodel')
    assert(
      I(p + 64) === (part.optional ? 2 : 1) &&
        I(p + 68) === base &&
        nm === part.groups.size &&
        nv === part.v.size &&
        nn === part.n.size &&
        nv <= 2048 &&
        nn <= 2048,
      'bodypart ' + i,
    )
    base *= I(p + 64)
    vertices += nv
    const v = ptr(m + 88, nv * 12),
      n = ptr(m + 100, nn * 12),
      vb = ptr(m + 84, nv),
      nb = ptr(m + 96, nn),
      mesh = ptr(m + 76, nm * 20)
    let j = 0
    for (const [mi, list] of part.groups) {
      const a = mesh + j++ * 20
      assert(I(a) === list.length && I(a + 8) === mi && mi < textures.length, 'mesh material')
      let q = ptr(a + 4, 26 * list.length + 2)
      for (const t of list) {
        assert(S(q) === 3, 'triangle command')
        q += 2
        triangles++
        for (const c of t.corners) {
          const x = S(q),
            y = S(q + 2)
          assert(
            x < nv && y < nn && B(vb + x) === c.b && B(nb + y) === c.b && c.b < bones.length,
            'vertex binding',
          )
          c.p.forEach((f, z) => eq(v + 12 * x + 4 * z, f))
          c.n.forEach((f, z) => eq(n + 12 * y + 4 * z, f))
          assert(d.getInt16(q + 4, true) === c.st[0] && d.getInt16(q + 6, true) === c.st[1], 'UV')
          q += 8
        }
      }
      assert(S(q) === 0, 'strip terminator')
    }
  })
  const decoded = loadGoldsrc(bytes.buffer)
  assert(
    decoded.meshes.reduce((n, m) => n + m.indices.length / 3, 0) === triangles,
    'GMV triangle count',
  )
  assert(
    decoded.meshes.every((m) => m.image && m.pos.every(Number.isFinite) && m.nor.every(Number.isFinite)),
    'GMV mesh decoding',
  )
  assert(
    decoded.skeleton.n === bones.length && decoded.motions.length === clips.length,
    'GMV skeleton / clip count',
  )
  for (const [i, motion] of decoded.motions.entries()) {
    assert(
      motion.frames === clips[i].frames.length && motion.name === clips[i].label,
      'GMV sequence metadata',
    )
    for (const [k, track] of motion.chan) {
      for (const [frame, pos] of track.pos) {
        const target = clips[i].frames[frame][k]
        assert(
          pos.every(
            (v, j) => Math.abs(v - target[j]) < bones[k].scale[j] + 1e-5 * Math.max(1, Math.abs(v)),
          ),
          'GMV position track',
        )
      }
    }
  }
  return {
    reader: '@gmvjs/goldsrc 0.1.2',
    bytes: bytes.length,
    triangles,
    vertices,
    bodyparts: parts.length,
    optional: parts.filter((p) => p.optional).map((p) => p.label),
    skins: I(196),
    bones: bones.length,
    textures: textures.length,
    sequences: clips.map((c) => ({
      name: c.label,
      events: c.events,
      frames: c.frames.length,
      fps: c.fps,
    })),
    validation: 'Read-back matched geometry, UVs, bindings, indexed textures and sampled channels.',
  }
}
