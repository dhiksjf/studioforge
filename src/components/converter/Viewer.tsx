// @ts-nocheck
import React, { useRef, useState, useEffect } from 'react'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import {
  Box,
  Boxes,
  Maximize,
  Minimize,
  Grid2X2,
  ChevronDown,
  Play,
  Pause,
  Repeat,
  ZoomIn,
  ZoomOut,
  Scan,
  Cuboid,
  Hand,
  Orbit,
  Bone,
} from 'lucide-react'
export function Icon({ title, active, children, ...props }) {
  return (
    <button
      type="button"
      className={'icon ' + (active ? 'active' : '')}
      title={title}
      aria-label={title}
      {...props}
    >
      {children}
    </button>
  )
}
function wireMaterial() {
  const m = new T.MeshStandardMaterial({
    color: 0x9f4018,
    flatShading: true,
    side: T.DoubleSide,
    roughness: 1,
    emissive: 0x361504,
  })
  m.onBeforeCompile = (s) => {
    s.vertexShader =
      'attribute vec3 bary; varying vec3 edges;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nedges=bary;')
    s.fragmentShader =
      'varying vec3 edges;\n' +
      s.fragmentShader.replace(
        '#include <dithering_fragment>',
        `vec3 line=smoothstep(vec3(0.),fwidth(edges)*1.15,edges);float strength=1.-min(line.x,min(line.y,line.z));gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(1.,.57,.225),strength*.97);`,
      )
  }
  return m
}
function grid() {
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `varying vec3 pos;void main(){pos=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`,
    fragmentShader: `varying vec3 pos;void main(){vec2 uv=pos.xz*12.;vec2 w=fwidth(uv);vec2 s=abs(fract(uv-.5)-.5)/w;float a=1.-min(min(s.x,s.y),1.);vec3 color=vec3(.42,.45,.5);if(abs(uv.x)<w.x*.65)color=vec3(.26,.51,.94);if(abs(uv.y)<w.y*.65)color=vec3(.96,.31,.26);gl_FragColor=vec4(color,a*.46*(1.-smoothstep(.22,1.65,length(pos.xz))));}`,
  })
  const g = new T.Mesh(new T.PlaneGeometry(12, 12), m)
  g.rotation.x = -Math.PI / 2
  return g
}
export default function Viewer({ s, back, busy, full, setFull, isSample }) {
  const host = useRef(),
    api = useRef({}),
    gizmo = useRef(),
    [mode, setMode] = useState(2),
    [show, setShow] = useState(true),
    [rig, setRig] = useState(false),
    [pan, setPan] = useState(false),
    [clip, setClip] = useState(0),
    [play, setPlay] = useState(false),
    [time, setTime] = useState(0),
    [loop, setLoop] = useState(true),
    [err, setErr] = useState(''),
    [view, setView] = useState('Perspective')
  const duration = s?.clips[clip]?.duration || 0
  const skinned = !back && s?.meshes.some((m) => m.isSkinnedMesh)
  const sample = isSample && s?.path === 'Fox.glb' && s.clips[1]?.name === 'Walk'
  useEffect(() => {
    const el = host.current
    let renderer
    try {
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
    } catch {
      setErr('WebGL unavailable. Local conversion is still available.')
      return
    }
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(32, 1, 0.001, 80),
      ctrl = new OrbitControls(camera, renderer.domElement),
      floor = grid()
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    el.appendChild(renderer.domElement)
    scene.add(floor)
    let environment
    if (s?.materials.some((m) => m.isMeshStandardMaterial && (m.metalness || m.metalnessMap))) {
      const room = new RoomEnvironment(),
        gen = new T.PMREMGenerator(renderer)
      environment = gen.fromScene(room, 0.04)
      scene.environment = environment.texture
      scene.environmentIntensity = 0.85
      room.dispose()
      gen.dispose()
    }
    const light = new T.DirectionalLight(0xfff8ee, 2.05)
    light.position.set(2, 5, 3)
    const fill = new T.DirectionalLight(0xffe7cb, 1.2)
    fill.position.set(-3, 2, -4)
    scene.add(light, fill, new T.HemisphereLight(0xffffff, 0xcdd4e6, 1.62))
    const ground = new T.Mesh(
      new T.PlaneGeometry(6, 6),
      new T.ShadowMaterial({ opacity: 0.34, depthWrite: false }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.y = 0.0001
    if (sample) {
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = T.PCFShadowMap
      light.castShadow = true
      Object.assign(light.shadow.camera, { left: -0.82, right: 0.82, top: 0.82, bottom: -0.82 })
      light.shadow.camera.updateProjectionMatrix()
      light.shadow.radius = 5
      ground.receiveShadow = true
      scene.add(ground)
    }
    const group = new T.Group()
    scene.add(group)
    const solid = new T.MeshStandardMaterial({ color: 0xbac0cc, side: T.DoubleSide, roughness: 0.8 }),
      wire = wireMaterial()
    let preview,
      mix,
      action,
      height = 0.5,
      depth = 1,
      width = 1
    const models = []
    if (s) {
      preview = clone(s.root)
      group.add(preview)
      preview.updateMatrixWorld(true)
      const copies = []
      preview.traverse((o) => {
        if (o.isMesh) copies.push(o)
      })
      for (const m of copies) {
        if (m.isSkinnedMesh || m.morphTargetInfluences) m.frustumCulled = false
        if (sample) m.castShadow = true
        const orig = m.geometry
        const twoSided = (mat) => {
          if (!mat || mat.side !== T.FrontSide || (mat.transparent && mat.opacity < 1)) return mat
          const copy = mat.clone()
          copy.side = T.DoubleSide
          return copy
        }
        const material = Array.isArray(m.material) ? m.material.map(twoSided) : twoSided(m.material)
        models.push({ m, orig, flat: null, material, inverses: m.skeleton?.boneInverses })
      }
      mix = new T.AnimationMixer(preview)
    }
    const skeleton = new T.SkeletonHelper(group)
    skeleton.material.depthTest = false
    skeleton.renderOrder = 100
    skeleton.visible = rig
    scene.add(skeleton)
    function frame(v = 'Perspective') {
      if (preview) {
        group.position.setScalar(0)
        group.scale.setScalar(1)
        group.updateMatrixWorld(true)
        const box = new T.Box3(),
          point = new T.Vector3()
        for (const { m, orig } of models) {
          if (!m.visible) continue
          const saved = m.geometry
          m.geometry = orig
          for (let i = 0; i < orig.attributes.position.count; i++) {
            m.getVertexPosition(i, point)
            box.expandByPoint(point.applyMatrix4(m.matrixWorld))
          }
          m.geometry = saved
        }
        const center = box.getCenter(new T.Vector3()),
          size = box.getSize(new T.Vector3())
        const scale = 1 / (Math.max(...size.toArray()) || 1)
        height = size.y * scale
        depth = size.z * scale
        width = size.x * scale
        group.scale.setScalar(scale)
        group.position.set(-center.x * scale, box.isEmpty() ? 0 : -box.min.y * scale, -center.z * scale)
        group.updateMatrixWorld(true)
      }
      const pos = {
        Perspective: [1, 0.28, 0.75],
        Front: [0, 0, 1],
        Side: [1, 0, 0],
        Top: [0, 1, 0.0001],
      }[v]
      const direction = new T.Vector3(...pos).normalize()
      const right = new T.Vector3().crossVectors(camera.up, direction).normalize()
      const up = new T.Vector3().crossVectors(direction, right)
      let distance = 0.6
      const tangent = Math.tan(T.MathUtils.degToRad(camera.fov / 2))
      for (const x of [-width / 2, width / 2])
        for (const y of [-height / 2, height / 2])
          for (const z of [-depth / 2, depth / 2]) {
            const corner = new T.Vector3(x, y, z)
            distance = Math.max(
              distance,
              corner.dot(direction) +
                (Math.max(Math.abs(corner.dot(right)) / camera.aspect, Math.abs(corner.dot(up))) *
                  1.32) /
                  tangent,
            )
          }
      if (sample && v === 'Perspective') distance = Math.max(1.5, 2.02 / camera.aspect)
      ctrl.target.set(0, height * 0.44, 0)
      if (sample && v === 'Perspective') ctrl.target.addScaledVector(right, -0.075)
      camera.position
        .set(...pos)
        .normalize()
        .multiplyScalar(distance)
        .add(ctrl.target)
      ctrl.update()
    }
    const ro = new ResizeObserver(() => {
      dirty = true
      if (!el.clientHeight) return
      renderer.setSize(el.clientWidth, el.clientHeight)
      camera.aspect = el.clientWidth / el.clientHeight
      camera.updateProjectionMatrix()
      frame(api.current.view)
    })
    ro.observe(el)
    ctrl.minDistance = 0.065
    ctrl.maxDistance = 10
    ctrl.enableDamping = true
    let dirty = true
    ctrl.addEventListener('change', () => (dirty = true))
    const a = (api.current = {
      frame,
      skeleton,
      view,
      style(mode) {
        dirty = true
        for (const model of models) {
          const { m, orig, material } = model
          if (mode === 0 && !model.flat) {
            const flat = orig.index ? orig.toNonIndexed() : orig.clone()
            const a = new Float32Array(flat.attributes.position.count * 3)
            for (let i = 0; i < a.length; i += 3) a[i + ((i / 3) % 3)] = 1
            flat.setAttribute('bary', new T.BufferAttribute(a, 3))
            model.flat = flat
          }
          m.geometry = mode === 0 ? model.flat : orig
          m.material = [wire, solid, material][mode]
        }
      },
      floor,
      ctrl,
      zoom(f) {
        camera.position.sub(ctrl.target).multiplyScalar(f).add(ctrl.target)
      },
      select(i) {
        dirty = true
        if (!mix) return
        mix.stopAllAction()
        // Keep source inverse binds immutable. Rebase only the preview for rigs
        // whose exported bone transforms disagree with the bind matrices.
        group.position.setScalar(0)
        group.scale.setScalar(1)
        group.updateMatrixWorld(true)
        for (const { m, inverses } of models)
          if (m.isSkinnedMesh) {
            m.skeleton.boneInverses =
              i === -2 ? m.skeleton.bones.map((b) => b.matrixWorld.clone().invert()) : inverses
          }
        action = s.clips[i] ? mix.clipAction(s.clips[i]).play() : null
        mix.update(0)
        frame(a.view)
      },
      seek(t) {
        dirty = true
        if (action) {
          action.time = Math.min(t, Math.max(0, action.getClip().duration - 0.000001))
          mix.update(0)
        }
      },
      play: false,
      loop: true,
    })
    setMode(2)
    a.style(2)
    const start = sample ? 1 : back && s.clips.length ? 0 : -1
    a.select(start)
    setTime(0)
    setPlay(false)
    setClip(start)
    setView('Perspective')
    let lastFrame = performance.now()
    let id
    function render() {
      const now = performance.now()
      const dt = Math.min((now - lastFrame) / 1000, 0.1)
      lastFrame = now
      if (action && a.play) {
        let t = action.time + dt
        const end = action.getClip().duration
        if (t >= end && !a.loop) {
          a.play = false
          setPlay(false)
          t = end - 0.00001
        }
        a.seek(a.loop && end ? t % end : t)
        setTime(action.time)
      }
      models.forEach(({ m }, i) => {
        if (m.visible !== s.meshes[i].visible) dirty = true
        m.visible = s.meshes[i].visible
      })
      ctrl.update()
      if (!dirty) {
        id = requestAnimationFrame(render)
        return
      }
      dirty = false
      renderer.render(scene, camera)
      const ctx = gizmo.current?.getContext('2d')
      if (ctx) {
        ctx.clearRect(0, 0, 160, 160)
        ;['X', 'Y', 'Z']
          .map((l, i) => ({
            l,
            c: ['#f27670', '#80ce8b', '#639dff'][i],
            v: new T.Vector3().setComponent(i, 1).applyQuaternion(camera.quaternion.clone().invert()),
          }))
          .sort((a, b) => a.v.z - b.v.z)
          .forEach(({ l, c, v }) => {
            const x = 80 + v.x * 51,
              y = 80 - v.y * 51
            ctx.beginPath()
            ctx.moveTo(80, 80)
            ctx.lineTo(x, y)
            ctx.strokeStyle = c
            ctx.lineWidth = 3
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(x, y, 15, 0, Math.PI * 2)
            ctx.fillStyle = c
            ctx.fill()
            ctx.font = 'bold 19px Arial'
            ctx.fillStyle = '#141619'
            ctx.textAlign = 'center'
            ctx.fillText(l, x, y + 7)
          })
      }
      id = requestAnimationFrame(render)
    }
    render()
    return () => {
      cancelAnimationFrame(id)
      ro.disconnect()
      ctrl.dispose()
      mix?.stopAllAction()
      if (s) {
        group.remove(preview)
        models.forEach(({ m }) => m.skeleton?.dispose())
      }
      for (const { m, orig, material, flat } of models) {
        m.material = material
        m.geometry = orig
        flat?.dispose()
      }
      models.forEach(({ material }, i) =>
        [].concat(material).forEach((mat) => {
          if (![].concat(s.meshes[i].material).includes(mat)) mat?.dispose()
        }),
      )
      environment?.dispose()
      light.shadow.dispose()
      ground.geometry.dispose()
      ground.material.dispose()
      floor.geometry.dispose()
      floor.material.dispose()
      skeleton.dispose()
      wire.dispose()
      solid.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      api.current = {}
    }
  }, [s])
  useEffect(() => {
    const a = api.current
    a.view = view
    a.style?.(mode)
    if (a.skeleton) a.skeleton.visible = rig
    if (a.floor) a.floor.visible = show
    if (a.ctrl) a.ctrl.mouseButtons.LEFT = pan ? T.MOUSE.PAN : T.MOUSE.ROTATE
    a.play = play && !busy
    a.loop = loop
  }, [s, mode, show, rig, pan, play, loop, busy, view])
  useEffect(() => {
    api.current.select?.(clip)
    setTime(0)
  }, [clip])
  useEffect(() => {
    if (busy) {
      setTime(0)
      setPlay(false)
      api.current.select?.(-1)
    } else api.current.select?.(clip)
  }, [busy])
  return (
    <section className={'viewer ' + (full ? 'full' : '')}>
      <div className="bar">
        {back ? (
          <button className="text-xs text-orange-400" onClick={back}>
            ← Back to source
          </button>
        ) : (
          <h2>
            <Box />
            3D Viewport
          </h2>
        )}
        <div className="flex items-center gap-2">
          <div className="segment">
            {[Boxes, Box, Cuboid].map((C, i) => (
              <Icon
                key={i}
                title={['Wireframe', 'Solid', 'Textured'][i]}
                active={mode === i}
                onClick={() => setMode(i)}
              >
                <C />
              </Icon>
            ))}
          </div>
          <i className="vline" />
          <Icon title="Show skeleton" active={rig} onClick={() => setRig(!rig)}>
            <Bone />
          </Icon>
          <Icon title="Toggle grid" active={show} onClick={() => setShow(!show)}>
            <Grid2X2 />
          </Icon>
          <Icon title={full ? 'Exit fullscreen' : 'Fullscreen'} onClick={() => setFull(!full)}>
            {full ? <Minimize /> : <Maximize />}
          </Icon>
        </div>
      </div>
      <div className="stage">
        <div ref={host} className="canvas" />
        {err && <p className="absolute inset-1/4">{err}</p>}
        <div className="cam">
          {back ? s.path + ' · ' : ''}
          {view}
          <ChevronDown />
          <select
            aria-label="Camera angle"
            value={view}
            onChange={(e) => {
              setView(e.target.value)
              api.current.frame?.(e.target.value)
            }}
          >
            {['Perspective', 'Front', 'Side', 'Top'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <canvas className="gizmo" width="160" height="160" ref={gizmo} />
        <div className="tools">
          <Icon title="Orbit" active={!pan} onClick={() => setPan(false)}>
            <Orbit />
          </Icon>
          <Icon title="Pan" active={pan} onClick={() => setPan(true)}>
            <Hand />
          </Icon>
          <i className="vline" />
          <Icon title="Zoom out" onClick={() => api.current.zoom?.(1.22)}>
            <ZoomOut />
          </Icon>
          <Icon title="Zoom in" onClick={() => api.current.zoom?.(0.82)}>
            <ZoomIn />
          </Icon>
          <Icon title="Frame model" onClick={() => api.current.frame?.(view)}>
            <Scan />
          </Icon>
        </div>
      </div>
      {(s?.clips.length > 0 || skinned) && (
        <div className="timeline">
          <Icon
            title={play ? 'Pause' : 'Play animation'}
            disabled={busy || !s.clips.length}
            onClick={() => {
              if (clip < 0) setClip(0)
              setPlay(!play)
            }}
          >
            {play ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </Icon>
          <label className="pick">
            <select
              aria-label="Animation clip"
              value={clip}
              onChange={(e) => {
                setPlay(false)
                setClip(+e.target.value)
              }}
            >
              <option value={-1}>Source pose</option>
              {skinned && <option value={-2}>Bind pose</option>}
              {s.clips.map((c, i) => (
                <option value={i} key={i}>
                  {c.name || 'Clip ' + i}
                </option>
              ))}
            </select>
            <ChevronDown />
          </label>
          <input
            aria-label="Animation time"
            type="range"
            min={0}
            max={duration}
            step="0.001"
            value={time}
            disabled={busy || !duration}
            onChange={(e) => {
              api.current.seek?.(+e.target.value)
              setTime(+e.target.value)
            }}
          />
          <code>
            {time.toFixed(2)} <span>/ {duration.toFixed(2)}s</span>
          </code>
          <Icon title="Loop playback" active={loop} onClick={() => setLoop(!loop)}>
            <Repeat />
          </Icon>
        </div>
      )}
    </section>
  )
}
