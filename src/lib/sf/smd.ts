// @ts-nocheck
import * as T from 'three'

function parse(text) {
  const nodes = new Map(),
    frames = [],
    triangles = []
  let section = '',
    frame
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('//')) continue
    if (!section) {
      if (['nodes', 'skeleton', 'triangles'].includes(line)) section = line
      continue
    }
    if (line === 'end') {
      section = ''
      continue
    }
    if (section === 'nodes') {
      const m = line.match(/^(\d+)\s+"(.*)"\s+(-?\d+)/)
      if (m) nodes.set(+m[1], { name: m[2], parent: +m[3] })
    } else if (section === 'skeleton') {
      if (line.startsWith('time ')) {
        frame = { time: Number(line.slice(5)), pose: new Map() }
        frames.push(frame)
      } else if (frame) {
        const [id, ...values] = line.split(/\s+/).map(Number)
        if (values.length >= 6 && values.every(Number.isFinite)) frame.pose.set(id, values)
      }
    } else triangles.push(line)
  }
  return { nodes, frames, triangles }
}
const rotation = (a) => new T.Quaternion().setFromEuler(new T.Euler(a[3], a[4], a[5], 'ZYX'))
export async function loadSMD(map, path, manager, used, warnings, resolve) {
  const { nodes, frames, triangles } = parse(await map.get(path).text())
  if (!triangles.length)
    throw Error('Choose a reference SMD with triangles alongside the animation files.')
  if (!nodes.size || nodes.size > 2048 || triangles.length % 4)
    throw Error('Check the SMD node and triangle sections.')
  const root = new T.Group(),
    ids = [...nodes.keys()],
    names = new Map(),
    indices = new Map()
  const bones = ids.map((id, i) => {
    const b = new T.Bone(),
      n = nodes.get(id),
      pose = frames[0]?.pose.get(id)
    b.name = T.PropertyBinding.sanitizeNodeName(n.name) || 'joint_' + i
    if (pose) {
      b.position.fromArray(pose)
      b.quaternion.copy(rotation(pose))
    }
    names.set(n.name, b)
    indices.set(id, i)
    return b
  })
  ids.forEach((id, i) => {
    let parent = nodes.get(id).parent
    const visited = new Set([id])
    while (nodes.has(parent)) {
      if (visited.has(parent)) throw Error('Circular SMD bone hierarchy')
      visited.add(parent)
      parent = nodes.get(parent).parent
    }
    ;(bones[indices.get(nodes.get(id).parent)] || root).add(bones[i])
  })
  const geometry = new T.BufferGeometry(),
    mats = [],
    slots = new Map(),
    positions = [],
    normals = [],
    uv = [],
    skin = [],
    weights = []
  const loader = new T.TextureLoader(manager)
  for (let i = 0; i < triangles.length; i += 4) {
    const name = triangles[i].replace(/^"|"$/g, '')
    if (!slots.has(name)) {
      const m = new T.MeshStandardMaterial({ name, side: T.DoubleSide })
      let key
      try {
        const file = /\.[^.]+$/.test(name) ? name : name + '.bmp'
        key = resolve(path.slice(0, path.lastIndexOf('/') + 1) + file)
      } catch (e) {
        warnings.push(e.message)
      }
      if (key) {
        m.map = (manager.getHandler(key) || loader).load(key)
        m.map.colorSpace = T.SRGBColorSpace
        m.map.wrapS = m.map.wrapT = T.RepeatWrapping
      } else warnings.push('Using solid color for ' + name)
      slots.set(name, mats.length)
      mats.push(m)
    }
    const last = geometry.groups.at(-1)
    if (last?.materialIndex === slots.get(name)) last.count += 3
    else geometry.addGroup(positions.length / 3, 3, slots.get(name))
    for (let j = 1; j <= 3; j++) {
      const [id, x, y, z, nx, ny, nz, u, v, n, ...links] = triangles[i + j].split(/\s+/).map(Number)
      positions.push(x, y, z)
      normals.push(nx, ny, nz)
      uv.push(u, v)
      let joint = id,
        max = 0
      for (let l = 0; l < Math.min(n || 0, links.length / 2); l++)
        if (links[l * 2 + 1] > max) {
          joint = links[l * 2]
          max = links[l * 2 + 1]
        }
      skin.push(indices.get(joint) ?? 0, 0, 0, 0)
      weights.push(1, 0, 0, 0)
    }
  }
  for (const [name, a, size] of [
    ['position', positions, 3],
    ['normal', normals, 3],
    ['uv', uv, 2],
    ['skinWeight', weights, 4],
  ])
    geometry.setAttribute(name, new T.Float32BufferAttribute(a, size))
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(skin, 4))
  const mesh = new T.SkinnedMesh(geometry, mats)
  root.add(mesh)
  root.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones))
  root.rotation.x = -Math.PI / 2
  const clips = []
  for (const [file, blob] of map) {
    if (file === path || !file.toLowerCase().endsWith('.smd')) continue
    const anim = parse(await blob.text())
    if (anim.triangles.length || !anim.frames.length) continue
    const tracks = []
    for (const [id, node] of anim.nodes) {
      const b = names.get(node.name)
      if (!b) continue
      const times = [],
        pos = [],
        rot = []
      for (const frame of anim.frames) {
        const a = frame.pose.get(id)
        if (!a) continue
        times.push((frame.time - anim.frames[0].time) / 30)
        pos.push(...a.slice(0, 3))
        rot.push(...rotation(a).toArray())
      }
      if (times.length)
        tracks.push(
          new T.VectorKeyframeTrack(b.name + '.position', times, pos),
          new T.QuaternionKeyframeTrack(b.name + '.quaternion', times, rot),
        )
    }
    if (tracks.length) {
      used.add(file)
      clips.push(
        new T.AnimationClip(
          file
            .split('/')
            .pop()
            .replace(/\.smd$/i, ''),
          -1,
          tracks,
        ),
      )
    }
  }
  if (clips.length) warnings.push('SMD animation timing assumes 30 FPS.')
  return { root, clips }
}
