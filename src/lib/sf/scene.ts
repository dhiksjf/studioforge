// @ts-nocheck
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import * as T from 'three'
const vec = () => new T.Vector3(),
  mat = () => new T.Matrix4(),
  tick = () => new Promise((r) => setTimeout(r, 0))
function image(m, opt, warn) {
  const t = m.map,
    im = t?.image,
    src = im?.width || 8,
    sy = im?.height || 8,
    r = Math.min(1, opt.max / Math.max(src, sy)),
    w = Math.ceil((src * r) / 8) * 8,
    h = Math.ceil((sy * r) / 8) * 8
  if (w !== src || h !== sy)
    warn.add(`${m.name || 'Texture'}: ${src}×${sy} → ${w}×${h} (8 pixel alignment and size setting)`)
  for (const k of Object.keys(m))
    if (m[k]?.isTexture && k !== 'map' && k !== 'alphaMap')
      warn.add(`${m.name}: ${k} not representable; using base color`)
  if (m.emissive?.getHex()) warn.add('Emissive lighting is not exported')
  if (m.metalness || m.roughness) warn.add('PBR surface properties are not exported')
  function pixels(i) {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const x = c.getContext('2d')
    if (!i) {
      x.fillStyle = 'white'
      x.fillRect(0, 0, w, h)
    } else {
      if (i.data) {
        if (i.data.length !== 4 * i.width * i.height || i.data.BYTES_PER_ELEMENT !== 1)
          throw Error('Expected 8-bit RGBA image')
        const a = document.createElement('canvas')
        a.width = i.width
        a.height = i.height
        a.getContext('2d').putImageData(
          new ImageData(new Uint8ClampedArray(i.data), a.width, a.height),
          0,
          0,
        )
        i = a
      }
      x.drawImage(i, 0, 0, w, h)
    }
    return x.getImageData(0, 0, w, h).data
  }
  const data = pixels(im),
    alpha = m.alphaMap && pixels(m.alphaMap.image),
    color = m.color.clone().convertLinearToSRGB().toArray()
  let masked = false
  for (let i = 0; i < data.length; i += 4) {
    for (let j = 0; j < 3; j++) data[i + j] *= color[j]
    const a = data[i + 3] * m.opacity * (alpha ? alpha[i + 1] / 255 : 1)
    if (a > 0 && a < 255) warn.add('Partial opacity thresholded to a binary mask')
    if (a < (m.alphaTest || 0.5) * 255) {
      data[i + 3] = 0
      masked = true
    }
  }
  return { w, h, data, masked }
}
// Keep source vertex IDs so UVs, bone weights and morph channels still match.
function reduceMesh(g, ratio, multi, warn) {
  const a = g.attributes.position,
    count = g.index?.count ?? a.count
  const indices = Uint32Array.from({ length: count }, (_, i) => (g.index ? g.index.getX(i) : i))
  const positions = new Float32Array(a.count * 3)
  for (let i = 0; i < a.count; i++)
    vec()
      .fromBufferAttribute(a, i)
      .toArray(positions, i * 3)
  const groups = multi && g.groups.length ? g.groups : [{ start: 0, count, materialIndex: 0 }]
  const result = { ids: [], groups: [] }
  for (const group of groups) {
    const input = indices.subarray(group.start, group.start + group.count)
    if (input.length < 3 || input.length % 3) continue
    const target = Math.max(3, 3 * Math.floor((input.length / 3) * ratio))
    let [output] = MeshoptSimplifier.simplify(input, positions, 3, target, 1, ['Permissive'])
    if (output.length > target || !output.length) {
      const [rough] = MeshoptSimplifier.simplifySloppy(input, positions, 3, null, target, 1)
      if (rough.length && (!output.length || rough.length < output.length)) {
        output = rough
        warn.add('Aggressive simplification used. Inspect small details and texture seams.')
      }
    }
    if (!output.length) output = input
    result.groups.push({ start: result.ids.length, materialIndex: group.materialIndex })
    for (const v of output) result.ids.push(v)
  }
  return result
}
export async function prepare(s, opt, log, signal) {
  const warn = new Set(s.warnings),
    { root, meshes, clips } = s
  root.updateMatrixWorld(true)
  if (!Number.isFinite(opt.scale) || opt.scale <= 0) throw Error('Scale must be positive')
  const basis = mat()
    .makeRotationX(opt.up === 'Y' ? Math.PI / 2 : opt.up === 'X' ? -Math.PI / 2 : 0)
    .premultiply(mat().makeRotationZ((opt.yaw * Math.PI) / 180))
    .scale(vec().setScalar(opt.scale))
  if (opt.center === 'custom') basis.setPosition(...opt.origin)
  if (opt.center === 'floor') {
    const box = new T.Box3().setFromObject(root, true).applyMatrix4(basis),
      mid = box.getCenter(vec())
    basis.setPosition(-mid.x, -mid.y, -box.min.z)
  }
  const animated = clips.length && opt.animate,
    needed = new Set()
  function include(n) {
    while (n) {
      needed.add(n)
      n = n.parent
    }
  }
  for (const b of s.bones) include(b)
  if (animated) for (const m of meshes) if (!m.isSkinnedMesh) include(m)
  let selected = s.objects.filter((n) => needed.has(n))
  // Keep the most influential nodes when the source exceeds the studio bone table.
  if (selected.length > 127) {
    const score = new Map()
    for (const o of meshes) {
      const a = o.geometry.attributes
      if (!o.isSkinnedMesh) score.set(o, a.position.count)
      else
        for (let v = 0; v < a.position.count; v++)
          for (let k = 0; k < 4; k++) {
            const b = o.skeleton.bones[a.skinIndex.getComponent(v, k)]
            score.set(b, (score.get(b) || 0) + a.skinWeight.getComponent(v, k))
          }
    }
    const keep = new Set(
      [...selected].sort((a, b) => (score.get(b) || 0) - (score.get(a) || 0)).slice(0, 127),
    )
    selected = selected.filter((n) => keep.has(n))
    warn.add(
      'Rig reduced to 127 source transforms; less influential joints follow their nearest retained ancestor.',
    )
  }
  const nodes = [null, ...selected],
    indices = new Map(nodes.map((n, i) => [n, i]))
  function id(n) {
    while (n && !indices.has(n)) n = n.parent
    return indices.get(n) || 0
  }
  const parents = nodes.map((n, i) => (i ? id(n.parent) : -1)),
    helpers = [],
    clusters = new Map()
  const tracks = animated ? clips.flatMap((c) => c.tracks) : []
  const deform = tracks.some(
    (t) =>
      t.name.includes('morphTargetInfluences') ||
      (/\.scale/.test(t.name) &&
        t.values.some(
          (x, i) => Math.abs(x - t.values[i % t.getValueSize()]) > 1e-5 || Math.abs(x - 1) > 1e-5,
        )),
  )
  function pose() {
    const world = nodes.map((n) => {
      if (!n) return mat()
      const pos = vec(),
        q = new T.Quaternion(),
        scale = vec()
      const w = mat().multiplyMatrices(basis, n.matrixWorld)
      w.decompose(pos, q, scale)
      if (!Number.isFinite(q.lengthSq())) n.getWorldQuaternion(q)
      if (!Number.isFinite(q.lengthSq())) q.identity()
      return mat().makeRotationFromQuaternion(q.normalize()).setPosition(pos)
    })
    const values = world.map((w, i) => {
      const a = i ? world[parents[i]].clone().invert().multiply(w) : w,
        e = new T.Euler().setFromRotationMatrix(a, 'ZYX')
      return [...vec().setFromMatrixPosition(a).toArray(), e.x, e.y, e.z]
    })
    for (const { object, v, parent, bindPoint } of helpers) {
      const point = object
        .getVertexPosition(v, vec())
        .applyMatrix4(object.matrixWorld)
        .applyMatrix4(basis)
      point.applyMatrix4(world[parent].clone().invert()).sub(bindPoint)
      values.push([...point.toArray(), 0, 0, 0])
    }
    return { world, values }
  }
  const bind = pose(true),
    bones = nodes.map((n, i) => ({
      name: i ? n.name || 'node' + i : 'origin',
      parent: parents[i],
      value: bind.values[i],
    }))
  log('Preparing ' + s.materials.length + ' material(s)')
  const shared = new Map(),
    slots = new Map(),
    textures = []
  let pixels = 0
  for (const m of s.materials) {
    const key =
      !m.name && !Object.values(m).some((value) => value?.isTexture)
        ? m.color.getHexString() + ':' + m.opacity + ':' + m.alphaTest + ':' + m.type
        : m
    if (!shared.has(key)) {
      if (textures.length >= (opt.mode === 'Bypass' ? 255 : 100))
        throw Error('More than 100 distinct materials. Atlas the textures before export.')
      shared.set(key, textures.length)
      const texture = image(m, opt, warn)
      pixels += texture.w * texture.h
      if (pixels > 32 * 1024 ** 2)
        throw Error('Decoded texture budget exceeded. Reduce the maximum texture size.')
      textures.push(texture)
    }
    slots.set(m, shared.get(key))
  }
  if (opt.swap) {
    opt = { ...opt, swap: slots.get(s.materials[opt.swap]) }
    if (!opt.swap) throw Error('The two selected materials resolve to the same texture.')
  }
  const fit = opt.mode === 'Fit'
  const ratio = fit ? Math.min(1, 20000 / s.triangles) : 1
  if (fit) {
    opt = { ...opt, mode: 'Merge', optional: [] }
    warn.add('Fit one MDL merges object boundaries and removes optional part switches.')
    if (ratio < 1) {
      log('Simplifying geometry for one MDL')
      await MeshoptSimplifier.ready
    }
  }
  const parts = []
  let multi = 0,
    deg = 0
  log('Building bone-local geometry')
  for (const [index, o] of meshes.entries()) {
    signal.throwIfAborted()
    if (index % 16 === 0) await tick()
    const g = o.geometry,
      a = g.attributes,
      ms = [].concat(o.material),
      tris = [],
      reduced = ratio < 1 ? reduceMesh(g, ratio, ms.length > 1, warn) : null,
      groups = reduced?.groups ?? g.groups,
      n = reduced?.ids.length ?? g.index?.count ?? a.position.count
    if (a.color) warn.add('Vertex colors omitted; bake into a diffuse map for fidelity')

    const transforms = new Map()
    let group = 0
    for (let j = 0; j < n; j += 3) {
      if (j && j % 12000 === 0) {
        await tick()
        signal.throwIfAborted()
      }
      while (group + 1 < groups.length && j >= groups[group + 1].start) group++
      const m = ms.length === 1 ? ms[0] : ms[groups[group]?.materialIndex]
      if (!m) throw Error('Unassigned face material in ' + o.name)
      const mi = slots.get(m),
        texture = textures[mi],
        t = m.map || m.alphaMap,
        uv = a[t?.channel ? 'uv' + t.channel : 'uv']
      if (t && !uv) warn.add('Generated planar UVs for ' + o.name)
      t?.updateMatrix()
      const corners = [0, 1, 2].map((k) => {
        const v = reduced ? reduced.ids[j + k] : g.index ? g.index.getX(j + k) : j + k
        let b = id(o)
        if (o.isSkinnedMesh) {
          let w = 0,
            slot = -1,
            count = 0
          for (let h = 0; h < 4; h++) {
            const weight = a.skinWeight.getComponent(v, h)
            if (weight > 0.0001) count++
            if (weight > w) {
              slot = a.skinIndex.getComponent(v, h)
              w = weight
            }
          }
          if (count > 1) multi++
          b = id(o.skeleton.bones[slot])
          if (!b) warn.add('Some vertices are attached to the origin')
        }
        const key = o.isSkinnedMesh ? b : 0
        if (!transforms.has(key)) {
          const world = basis.clone().multiply(o.matrixWorld),
            x = bind.world[b].clone().invert().multiply(world)
          transforms.set(key, { world, x, normal: new T.Matrix3().getNormalMatrix(x) })
        }
        const { world, x, normal } = transforms.get(key),
          p = o.getVertexPosition(v, vec()),
          wp = p.clone().applyMatrix4(world),
          u = uv ? new T.Vector2().fromBufferAttribute(uv, v) : new T.Vector2(p.x, p.y)
        if (t) u.applyMatrix3(t.matrix)
        if (!t || t.flipY) u.y = 1 - u.y
        const norm = vec().fromBufferAttribute(a.normal, v).applyNormalMatrix(normal)
        if (!Number.isFinite(u.x + u.y + norm.length() + wp.length()))
          throw Error('Non-finite normal, UV or transform in ' + o.name)
        return {
          v,
          b,
          p: p.applyMatrix4(x).toArray(),
          n: norm.toArray(),
          wp: wp.toArray(),
          uv: u.toArray(),
          st: [Math.round(u.x * texture.w), Math.round(u.y * texture.h)],
        }
      })
      for (const [axis, period] of [texture.w, texture.h].entries()) {
        const values = corners.map((c) => c.st[axis])
        if (values.some((x) => x > 32767 || x < -32768)) {
          const shift = Math.round((Math.min(...values) + Math.max(...values)) / (2 * period)) * period
          for (const c of corners) {
            const v = c.st[axis] - shift
            c.st[axis] = v > 32767 || v < -32768 ? v % period : v
            c.uv[axis] = c.st[axis] / period
          }
          warn.add('Extreme UV coordinates wrapped into the studio range')
        }
      }
      const [p, q, r] = corners.map((c) => vec().fromArray(c.wp))
      if (q.sub(p).cross(r.sub(p)).lengthSq() === 0) {
        deg++
        continue
      }
      if (o.matrixWorld.determinant() >= 0) corners.reverse()
      if (deform && nodes.length < 128)
        for (const c of corners) {
          if (!clusters.has(c.b)) clusters.set(c.b, [])
          clusters.get(c.b).push({ c, object: o })
        }
      tris.push({ mi, corners })
    }
    if (tris.length)
      parts.push({ name: o.name || 'mesh' + index, tris, optional: opt.optional?.includes(index) })
  }
  if (ratio < 1)
    warn.add(
      'Simplification: ' +
        s.triangles +
        ' → ' +
        parts.reduce((n, p) => n + p.tris.length, 0) +
        ' triangles',
    )
  if (!parts.length) throw Error('No non-degenerate faces')
  if (deg) warn.add(deg + ' zero-area faces removed')
  if (multi)
    warn.add('Single-bone weighting: strongest influence used on ' + multi + ' triangle corners')
  // Split by longest bind-space axis. Each cluster inherits its parent's
  // rotation and adds the sampled deformation of a representative point.
  if (deform) {
    function cluster(items) {
      const box = new T.Box3()
      for (const { c } of items) box.expandByPoint(vec().fromArray(c.p))
      const size = box.getSize(vec()).toArray(),
        span = Math.max(...size)
      return {
        items,
        axis: size.indexOf(span),
        score: span * Math.sqrt(items.length),
        center: box.getCenter(vec()),
      }
    }
    const budget = 128 - bones.length
    const groups = [...clusters.values()]
      .map(cluster)
      .sort((a, b) => b.score - a.score)
      .slice(0, budget)
    while (groups.length < budget) {
      groups.sort((a, b) => b.score - a.score)
      if (!groups[0]?.score) break
      const { items, axis, center } = groups.shift(),
        left = [],
        right = []
      for (const item of items) (item.c.p[axis] < center.getComponent(axis) ? left : right).push(item)
      if (!left.length || !right.length) {
        groups.push({ ...cluster(items), score: 0 })
        continue
      }
      groups.push(cluster(left), cluster(right))
    }
    for (const { items, center } of groups) {
      let rep = items[0],
        dist = Infinity
      for (const item of items) {
        const d = vec().fromArray(item.c.p).distanceToSquared(center)
        if (d < dist) {
          rep = item
          dist = d
        }
      }
      const parent = rep.c.b
      helpers.push({ parent, object: rep.object, v: rep.c.v, bindPoint: vec().fromArray(rep.c.p) })
      for (const { c } of items) c.b = bones.length
      bones.push({ name: 'bake_' + helpers.length, parent, value: [0, 0, 0, 0, 0, 0] })
    }
    warn.add(
      'Scale or morph motion approximated with ' +
        helpers.length +
        ' helper bones. Check the compiled preview for deformation loss.',
    )
  }
  const seq = []
  const total = clips.reduce((sum, c) => sum + c.duration * opt.fps, 0) * bones.length
  const sampleRatio = Math.min(1, 380000 / Math.max(1, total))
  if (animated && sampleRatio < 1) warn.add('Sample rate reduced to stay within animation memory limits')
  if (clips.length && !animated) warn.add('Animation export disabled by user')
  if (animated) {
    log('Sampling ' + clips.length + ' animation clip(s)')
    const mixer = new T.AnimationMixer(root)
    try {
      for (const clip of clips) {
        const supported = clip.tracks.filter((t) =>
          /(position|quaternion|rotation|scale|morphTargetInfluences)(\[.*\])?$/.test(t.name),
        )
        if (supported.length !== clip.tracks.length)
          warn.add(clip.name + ': non-geometric animation channels omitted')
        const frames = [],
          count = Math.min(10000, Math.max(1, Math.round(clip.duration * opt.fps * sampleRatio)))
        const action = mixer.clipAction(new T.AnimationClip(clip.name, clip.duration, supported))
        action.setLoop(T.LoopOnce, 1)
        action.clampWhenFinished = true
        action.play()
        for (let j = 0; j <= count; j++) {
          if (j % 50 === 0) {
            await tick()
            signal.throwIfAborted()
          }
          mixer.setTime((j / count) * clip.duration)
          root.updateMatrixWorld(true)
          frames.push(pose(false).values)
        }
        action.stop()
        seq.push({
          name: clip.name || 'clip' + seq.length,
          frames,
          fps: clip.duration ? count / clip.duration : opt.fps,
        })
      }
    } finally {
      mixer.stopAllAction()
      mixer.uncacheRoot(root)
      root.updateMatrixWorld(true)
    }
  }
  if (!seq.length) seq.push({ name: 'idle', frames: [bind.values], fps: 1 })
  for (const clip of seq) clip.events = []
  for (const line of (opt.events || '').split(/\n/).filter((v) => v.trim())) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)(?:\s+([a-zA-Z_0-9./ -]{1,63}))?$/)
    if (!match) throw Error('Event syntax: clip_number frame event_id [option]. Use one line per event.')
    const [, clip, frame, event, option] = match,
      c = seq[Number(clip) - 1]
    if (!c || +frame >= c.frames.length || +event > 2147483647 || c.events.length >= 1024)
      throw Error('Invalid event, clip number or frame: ' + line)
    c.events.push({ frame: +frame, event: +event, option: option || '' })
  }
  return { bones, parts, textures, seq, warnings: [...warn], opt }
}
