// @ts-nocheck
import { assetResolver, describe, imagePath } from './assets'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js'
import { TDSLoader } from 'three/addons/loaders/TDSLoader.js'
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js'
import { TGALoader } from 'three/addons/loaders/TGALoader.js'
import { TIFFLoader } from 'three/addons/loaders/TIFFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js'
import { AMFLoader } from 'three/addons/loaders/AMFLoader.js'
import { MD2Loader } from 'three/addons/loaders/MD2Loader.js'
import { loadSMD } from './smd'
import { extract } from './archive'
import { scanProject, candidate } from './finder'
export { candidate }
const dir = (p) => p.slice(0, p.lastIndexOf('/') + 1)
export async function collect(files, signal, log) {
  const { map, report } = await extract(files, signal, log)
  for (const [name, f] of map)
    if (/\.smd$/i.test(name)) f.animationOnly = !/^\s*triangles\s*$/m.test(await f.text())
  if (![...map.keys()].some((p) => candidate.test(p) && !map.get(p).animationOnly)) {
    const kinds = [...new Set([...map.keys()].map((p) => p.split('.').pop().toLowerCase()))].slice(0, 12)
    const failed = report.failed.length ? ' ' + report.failed.length + ' entries could not be read.' : ''
    throw Error(
      `No model found among ${map.size} extracted file(s) (${kinds.join(', ') || 'none'}).${failed} Supported: GLB, GLTF, FBX, OBJ, DAE, SMD, STL, PLY, 3DS, 3MF, AMF, MD2, VRM, DRC.`,
    )
  }
  const scan = await scanProject(map, report, log)
  map.scan = scan
  map.report = report
  return map
}
export async function load(map, path) {
  const manager = new T.LoadingManager(),
    urls = [],
    errors = [],
    warnings = [],
    used = new Set(),
    cache = new Map()
  let pending
  const matches = new Set()
  const { resolve, related } = assetResolver(map, (original, found) =>
    matches.add(original + ' → ' + found),
  )
  const substitutes = new Set()
  manager.setURLModifier((r) => {
    if (/^(data|blob):/i.test(r)) return r
    let k
    try {
      k = resolve(r)
    } catch (e) {
      if (imagePath.test(r.split(/[?#]/)[0]) && !/\.(tga|tiff?)$/i.test(r)) {
        const { role } = describe(r)
        if (role === 'alpha' && !e.message.startsWith('Ambiguous')) {
          warnings.push(
            'No separate opacity image: ' + r + ' — keeping base color alpha and material opacity',
          )
        } else
          warnings.push(
            e.message.startsWith('Ambiguous')
              ? e.message
              : 'No separate image for ' + r + ' — using material fallback',
          )
        const pixel = document.createElement('canvas')
        pixel.width = pixel.height = 1
        const ctx = pixel.getContext('2d')
        ctx.fillStyle =
          role === 'normal' ? '#8080ff' : role === 'metal' || role === 'emit' ? '#000' : '#fff'
        ctx.fillRect(0, 0, 1, 1)
        const url = pixel.toDataURL()
        substitutes.add(url)
        return url
      }
      errors.push(e.message)
      throw e
    }
    used.add(k)
    if (!cache.has(k)) {
      const u = URL.createObjectURL(map.get(k))
      urls.push(u)
      cache.set(k, u)
    }
    return cache.get(k)
  })
  manager.addHandler(/\.tga$/i, new TGALoader(manager))
  manager.addHandler(/\.tiff?$/i, new TIFFLoader(manager))
  manager.onError = (u) => errors.push([...cache].find((a) => a[1] === u)?.[0] || u.slice(0, 80))
  manager.onStart = () => {
    pending = new Promise((r) => (manager.onLoad = r))
  }
  try {
    const bin = await map.get(path).arrayBuffer(),
      text = () => new TextDecoder().decode(bin),
      d = dir(path),
      ext = path.split('.').pop().toLowerCase()
    let root, clips
    if (ext === 'smd') ({ root, clips } = await loadSMD(map, path, manager, used, warnings, resolve))
    if (['glb', 'gltf', 'vrm', 'drc'].includes(ext)) {
      const draco = new DRACOLoader().setDecoderPath('/').setDecoderConfig({ type: 'js' })
      try {
        if (ext === 'drc')
          root = new T.Mesh(
            await new Promise((ok, fail) => draco.parse(bin, ok, fail)),
            new T.MeshStandardMaterial(),
          )
        else {
          const g = await new GLTFLoader(manager)
            .setDRACOLoader(draco)
            .setMeshoptDecoder(MeshoptDecoder)
            .parseAsync(bin, d)
          root = g.scene
          clips = g.animations
        }
      } finally {
        draco.dispose()
      }
    }
    if (ext === '3mf') root = new ThreeMFLoader(manager).parse(bin)
    if (ext === 'amf') root = new AMFLoader(manager).parse(bin)
    if (ext === 'md2') {
      const geo = new MD2Loader(manager).parse(bin)
      root = new T.Mesh(geo, new T.MeshStandardMaterial())
      clips = geo.animations
    }
    if (ext === 'obj') {
      const str = text(),
        loader = new OBJLoader(manager),
        refs = [...str.matchAll(/^\s*mtllib[ \t]+(.+)$/gim)].map((m) => d + m[1].trim())
      if (!refs.length) {
        const sibling = path.replace(/obj$/i, 'mtl')
        if (map.has(sibling)) refs.push(sibling)
      }
      const libs = []
      for (const ref of refs) {
        let p
        try {
          p = resolve(ref)
        } catch (e) {
          warnings.push(e.message + ' Using default material.')
          continue
        }
        used.add(p)
        const m = new MTLLoader(manager).parse(await map.get(p).text(), dir(p))
        m.preload()
        libs.push(m)
      }
      loader.setMaterials({
        create(n) {
          const m = libs.find((x) => Object.hasOwn(x.materialsInfo, n))
          if (!m && n) warnings.push('Default material substituted for ' + n)
          return m?.create(n)
        },
      })
      root = loader.parse(str)
    }
    if (ext === 'fbx') {
      const reader = new FBXLoader(manager)
      try {
        root = reader.parse(bin, d)
      } catch (e) {
        // Some exporters tag vertex colors IndexToDirect but omit the required ColorIndex array.
        const text = new TextDecoder('latin1').decode(bin)
        if (
          !text.startsWith('Kaydara FBX Binary') ||
          !text.includes('LayerElementColor') ||
          text.includes('ColorIndex') ||
          !e.message.includes('undefined')
        )
          throw Error('FBX parsing failed: ' + e.message + '. Try triangulating and exporting to GLB.')
        const copy = new Uint8Array(bin.slice(0))
        for (const hit of text.matchAll(/LayerElementColor/g)) copy[hit.index] = 88
        root = reader.parse(copy.buffer, d)
        warnings.push('FBX color layer had no readable index array. Imported without vertex colors.')
      }
    }
    if (ext === 'dae') root = new ColladaLoader(manager).parse(text(), d).scene
    if (ext === '3ds') root = new TDSLoader(manager).parse(bin, d)
    if (ext === 'ply' || ext === 'stl') {
      const g = (ext === 'ply' ? new PLYLoader() : new STLLoader()).parse(bin)
      if (ext === 'ply' && !g.index) throw Error('Point clouds need triangulated faces.')
      root = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: !!g.attributes.color }))
    }
    await pending
    if (errors.length) throw Error('Unable to decode: ' + errors.join(', '))
    // FBXLoader reads classic Phong slots but skips metallic and roughness links.
    // Recover only maps with the same material stem as a resolved diffuse image.
    if (ext === 'fbx') {
      const converted = new Map(),
        jobs = []
      const sources = new Map([...cache].map(([name, url]) => [url, name]))
      function upgrade(m) {
        if (!m || converted.has(m)) return converted.get(m) || m
        converted.set(m, m)
        for (const slot of ['alphaMap', 'normalMap', 'emissiveMap', 'bumpMap', 'displacementMap']) {
          if (substitutes.has(m[slot]?.image?.src)) m[slot] = null
        }
        const file = sources.get(m.map?.image?.src)
        if (!file) return m
        const { family } = describe(file)
        if (!family) return m
        const find = (role) => {
          try {
            return related(family, role)
          } catch (e) {
            warnings.push(e.message)
          }
        }
        const metal = find('metal'),
          rough = find('rough'),
          normal = !m.normalMap && find('normal')
        if (!metal && !rough && !normal) return m
        const out = new T.MeshStandardMaterial()
        for (const k of [
          'name',
          'color',
          'map',
          'normalMap',
          'normalScale',
          'alphaMap',
          'alphaTest',
          'opacity',
          'transparent',
          'aoMap',
          'bumpMap',
          'bumpScale',
          'emissive',
          'emissiveIntensity',
          'emissiveMap',
          'side',
          'vertexColors',
          'depthWrite',
        ])
          if (m[k] !== undefined) out[k] = m[k]
        out.roughness = rough ? 1 : 0.65
        const loaded = new Map()
        for (const [slot, key] of [
          ['metalnessMap', metal],
          ['roughnessMap', rough],
          ['normalMap', normal],
        ]) {
          if (!key) continue
          const loader = manager.getHandler(key) || new T.TextureLoader(manager)
          if (!loaded.has(key)) loaded.set(key, loader.loadAsync(key))
          jobs.push(
            loaded
              .get(key)
              .then((t) => {
                t.wrapS = m.map.wrapS
                t.wrapT = m.map.wrapT
                t.repeat.copy(m.map.repeat)
                t.offset.copy(m.map.offset)
                out[slot] = t
                if (slot === 'metalnessMap') out.metalness = 1
              })
              .catch(() => warnings.push('Could not decode optional map: ' + key)),
          )
        }
        converted.set(m, out)
        return out
      }
      root.traverse((o) => {
        if (o.isMesh)
          o.material = Array.isArray(o.material) ? o.material.map(upgrade) : upgrade(o.material)
      })
      await Promise.all(jobs)
    }
    clips ??= root.animations || []
    const meshes = [],
      materials = new Set(),
      textures = new Set(),
      bones = [],
      objects = []
    let triangles = 0,
      vertices = 0
    const instances = []
    root.traverse((o) => {
      if (o.isInstancedMesh) instances.push(o)
    })
    let expanded = 0
    for (const o of instances) {
      if (
        (expanded += o.count) > 5000 ||
        (o.geometry.index?.count ?? o.geometry.attributes.position.count) * o.count > 1920000
      )
        throw Error('Too many instances. Split the model into smaller scenes.')
      const group = new T.Group()
      group.name = o.name
      group.applyMatrix4(o.matrix)
      for (let i = 0; i < o.count; i++) {
        const mesh = new T.Mesh(o.geometry, o.material)
        o.getMatrixAt(i, mesh.matrix)
        mesh.matrixAutoUpdate = false
        mesh.name = o.name + '_' + i
        group.add(mesh)
      }
      if (o.parent) {
        o.parent.add(group)
        o.removeFromParent()
      } else root = group
    }
    if (expanded) warnings.push('Expanded ' + expanded + ' instances to individual meshes')
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      objects.push(o)
      if (o.isBone) bones.push(o)
      if (o.isLine || o.isPoints) warnings.push('Lines and points cannot be exported: ' + o.name)
      if (!o.isMesh) return

      const g = o.geometry,
        a = g.attributes.position,
        n = g.index?.count ?? a?.count
      if (!n || n % 3 || !a) throw Error('Invalid triangle list: ' + o.name)
      for (let i = 0; i < n; i++) {
        const j = g.index ? g.index.getX(i) : i
        if (j >= a.count || !Number.isFinite(a.getX(j) + a.getY(j) + a.getZ(j)))
          throw Error('Invalid vertex or index ' + j + ' in ' + o.name)
      }
      if (!g.attributes.normal) g.computeVertexNormals()
      // Three skips array-material meshes without groups and silently drops
      // groups that reference absent material slots.
      if (Array.isArray(o.material)) {
        const fallback = o.material.find(Boolean) || new T.MeshStandardMaterial()
        if (!g.groups.length || !o.material.length) {
          o.material = fallback
          warnings.push('No face assignments; using one material for ' + o.name)
        } else {
          o.material = Array.from(o.material, (m) => m || fallback)
          let end = 0
          const groups = []
          for (const group of g.groups) {
            if (group.start > end)
              groups.push({ start: end, count: group.start - end, materialIndex: 0 })
            const materialIndex = o.material[group.materialIndex] ? group.materialIndex : 0
            groups.push({ ...group, materialIndex })
            end = Math.max(end, group.start + group.count)
          }
          if (end < n) groups.push({ start: end, count: n - end, materialIndex: 0 })
          if (
            groups.length !== g.groups.length ||
            groups.some((group, i) => group.materialIndex !== g.groups[i]?.materialIndex)
          ) {
            // Geometry may be shared by nodes with different material tables.
            o.geometry = g.clone()
            o.geometry.groups = groups
            warnings.push('Restored unassigned faces on ' + o.name)
          }
        }
      }
      if (o.isSkinnedMesh) {
        const { skinIndex, skinWeight } = g.attributes
        const bones = o.skeleton?.bones
        if (!bones?.length || !skinIndex || !skinWeight) throw Error('Incomplete skin on ' + o.name)
        let repaired = false
        for (let v = 0; v < a.count; v++) {
          for (let slot = 0; slot < 4; slot++) {
            const weight = skinWeight.getComponent(v, slot)
            if (!bones[skinIndex.getComponent(v, slot)] || weight < 0 || !Number.isFinite(weight)) {
              skinIndex.setComponent(v, slot, 0)
              skinWeight.setComponent(v, slot, 0)
              repaired = true
            }
          }
        }
        o.normalizeSkinWeights()
        if (repaired) warnings.push('Removed invalid joint influences on ' + o.name)
      }
      meshes.push(o)
      triangles += n / 3
      vertices += a.count
      for (const m of [].concat(o.material)) {
        materials.add(m)
        for (const x of Object.values(m))
          if (x?.isTexture) {
            textures.add(x)
            if (!x.image) throw Error('Undecoded texture on ' + m.name)
          }
      }
    })
    if (triangles > 640000)
      throw Error(
        'More than 640,000 triangles. Split the input project for this browser memory profile.',
      )
    if (!meshes.length) throw Error('No triangle meshes in ' + path)
    return {
      path,
      root,
      meshes,
      clips,
      materials: [...materials],
      textures: [...textures],
      bones,
      objects,
      triangles,
      vertices,
      used,
      matches: [...matches],
      warnings: [...new Set(warnings)],
    }
  } finally {
    urls.forEach((u) => URL.revokeObjectURL(u))
  }
}
export function dispose(s) {
  if (!s) return
  s.meshes.forEach((m) => m.geometry.dispose())
  s.materials.forEach((m) => m.dispose())
  s.textures.forEach((t) => {
    t.image?.close?.()
    t.dispose()
  })
}
