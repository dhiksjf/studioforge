// @ts-nocheck
import * as T from 'three'
import { loadGoldsrc } from '../../../node_modules/@gmvjs/goldsrc/dist/mdl.js'

// The reader decodes IDST command streams, palette data and compressed pose channels.
// Studio vertices live in bone space, so no inverse bind transform is needed.
export function readback({ data, name }) {
  const model = loadGoldsrc(data.buffer),
    root = new T.Group(),
    meshes = [],
    materials = [],
    textures = []
  root.rotation.x = -Math.PI / 2
  const bones = model.skeleton.nodes.map((n, i) => {
    const b = new T.Bone()
    b.name = 'joint_' + i
    new T.Matrix4().fromArray(n.local).decompose(b.position, b.quaternion, b.scale)
    return b
  })
  bones.forEach((b, k) => {
    const parent = model.skeleton.nodes[k].parent
    ;(parent < 0 ? root : bones[parent]).add(b)
  })
  const skeleton = new T.Skeleton(
    bones,
    bones.map(() => new T.Matrix4()),
  )
  for (const m of model.meshes) {
    const g = new T.BufferGeometry()
    for (const [attr, values, itemSize] of [
      ['position', m.pos, 3],
      ['normal', m.nor, 3],
      ['uv', m.uv, 2],
      ['skinIndex', new Uint16Array(m.bone), 4],
      ['skinWeight', m.weight, 4],
    ])
      g.setAttribute(attr, new T.BufferAttribute(values, itemSize))
    g.setIndex(new T.BufferAttribute(m.indices.reverse(), 1))
    let mat = materials.find((t) => t.name === m.texture)
    if (!mat) {
      const map = new T.DataTexture(m.image.rgba, m.image.width, m.image.height)
      map.colorSpace = T.SRGBColorSpace
      map.wrapT = map.wrapS = T.RepeatWrapping
      map.magFilter = map.minFilter = T.LinearFilter
      map.needsUpdate = true
      textures.push(map)
      mat = new T.MeshStandardMaterial({ name: m.texture, map, alphaTest: 0.5 })
      materials.push(mat)
    }
    const mesh = new T.SkinnedMesh(g, mat)
    mesh.name = m.name
    mesh.bind(skeleton, new T.Matrix4())
    meshes.push(mesh)
    root.add(mesh)
  }
  root.updateMatrixWorld(true)
  const clips = model.motions
    .filter((m) => m.frames > 1)
    .map((m) => {
      const tracks = []
      for (const [id, channel] of m.chan) {
        const times = channel.pos.map(([f]) => f / m.tps)
        tracks.push(
          new T.VectorKeyframeTrack(
            'joint_' + id + '.position',
            times,
            channel.pos.flatMap((v) => v[1]),
          ),
          new T.QuaternionKeyframeTrack(
            'joint_' + id + '.quaternion',
            times,
            channel.rot.flatMap(([, [w, x, y, z]]) => [x, y, z, w]),
          ),
        )
      }
      return new T.AnimationClip(m.name, -1, tracks)
    })
  return { path: name, meshes, materials, bones, root, textures, clips }
}
