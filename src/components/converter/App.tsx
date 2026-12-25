// @ts-nocheck
import React, { useState, useRef, useEffect } from 'react'
import {
  CloudUpload,
  FolderOpen,
  Plus,
  FileBox,
  File,
  Boxes,
  Box,
  Triangle,
  Waypoints,
  Layers,
  Image,
  Bone,
  Film,
  Component,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  RotateCcw,
  Terminal,
  Trash2,
  BookOpen,
  ShieldCheck,
  Cpu,
  Check,
  CheckCircle2,
  Download,
  Archive,
  X,
  Eye,
  EyeOff,
  LoaderCircle,
  Package,
  FolderTree,
  ScanLine,
  FileDown,
  Coins,
  KeyRound,
  Search,
  FolderUp,
  Pause,
  Star,
  Clock,
  Zap,
  TriangleAlert,
  ScanSearch,
  Gift,
  History,
  FileSearch,
} from 'lucide-react'
import { inspectMdl } from '@/lib/sf/inspect'
import { convertBatch, BATCH_LIMIT } from '@/lib/sf/batch'
import { HistoryPanel, Presets, MdlReport, InstallGuide, BatchReport } from './extras'
import { candidate, collect, load, dispose } from '@/lib/sf/import'
import { filesFromDrop } from '@/lib/sf/archive'
import { useGate } from './gate'
import { runCompiler } from '@/lib/sf/run-compiler'
import { readback } from '@/lib/sf/readback'
import { prepare } from '@/lib/sf/scene'
import Viewer, { Icon } from './Viewer'
import './converter.css'
import '@fontsource-variable/inter'
const defaults = {
  optional: [],
  events: '',
  swap: 0,
  center: '',
  scale: 1,
  up: 'Y',
  yaw: 0,
  origin: [0, 0, 0],
  mode: 'Preserve',
  max: 512,
  dither: false,
  animate: true,
  hitboxes: false,
  fps: 30,
  target: 'GoldSrc (v10)',
  name: 'model',
}
const size = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(1) + ' KB')
const base = (p) => p.split('/').pop(),
  stem = (p) =>
    base(p)
      .replace(/\.[^.]*$/, '')
      .replace(/[^\w-]/g, '_')
      .slice(0, 47) || 'model'
function save(name, data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([data], { type: name.endsWith('.zip') ? 'application/zip' : 'application/octet-stream' }),
  )
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
function Pick({ value, options, change, label }) {
  return (
    <label className="pick">
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <ChevronDown />
    </label>
  )
}
function Section({ icon: C, title, children, open = false }) {
  return (
    <details open={open || undefined}>
      <summary>
        <C />
        {title}
        <ChevronDown className="ml-auto chevron" />
      </summary>
      <div className="fields">{children}</div>
    </details>
  )
}
function Logo() {
  return (
    <svg className="logo" viewBox="0 0 40 42" fill="none" aria-hidden="true">
      <path d="M20 1 38 11 20 21 2 11Z" fill="#ffad62" />
      <path d="M2 14 18.5 23.2V41L2 31.6Z" fill="#ff812f" />
      <path d="M38 14 21.5 23.2V41L38 31.6Z" fill="#df5819" />
      <path d="m20 7 7 4-7 4-7-4Z" fill="#151618" />
      <path d="m8 23 5 2.8V32l-5-3Z" fill="#151618" />
    </svg>
  )
}
export default function App() {
  const [output, setOutput] = useState(null)
  useEffect(() => () => dispose(output), [output])
  function preview(o) {
    try {
      setOutput(readback(o))
      show('')
    } catch (e) {
      log('Preview: ' + e.message, 'error')
      show('')
    }
  }
  const [s, setScene] = useState(null),
    [files, setFiles] = useState(new Map()),
    [opt, set] = useState(defaults),
    [logs, setLogs] = useState([]),
    [busy, setBusy] = useState(''),
    [sample, setSample] = useState(true),
    [modal, show] = useState(''),
    [full, setFull] = useState(false),
    [fold, setFold] = useState(false),
    [drag, setDrag] = useState(false),
    [result, setResult] = useState(null),
    [overflow, setOverflow] = useState(0),
    [error, setError] = useState(''),
    [visibility, refresh] = useState(0),
    [open, setOpen] = useState(true),
    [code, setCode] = useState(''),
    [codeMsg, setCodeMsg] = useState(null),
    [query, setQuery] = useState(''),
    [now, setNow] = useState(Date.now())
  const [mdl, setMdl] = useState(null),
    [batchResult, setBatchResult] = useState(null)
  const gate = useGate()
  const mdlInput = useRef(),
    keys = useRef({})
  const folder = useRef()
  const input = useRef(),
    consoleEl = useRef(),
    task = useRef(),
    current = useRef(),
    stage = useRef('')
  const paths = [...files.keys()],
    models = paths.filter((p) => candidate.test(p) && !files.get(p).animationOnly),
    stats = s
      ? [
          [Boxes, 'Objects', s.objects.length],
          [Box, 'Meshes', s.meshes.length],
          [Triangle, 'Triangles', s.triangles],
          [Waypoints, 'Vertices', s.vertices],
          [Layers, 'Materials', s.materials.length],
          [Image, 'Textures', s.textures.length],
          [Bone, 'Bones', s.bones.length],
          [Film, 'Animations', s.clips.length],
          [Component, 'Bodyparts', s.meshes.length],
        ]
      : []
  function log(text, type = 'info') {
    setLogs((x) => [...x.slice(-399), { text, type, time: new Date().toTimeString().slice(0, 8) }])
  }
  async function openMdl(list) {
    // "name T.mdl" companions only carry textures; inspect the main file.
    const file = list.find((f) => !/t\.mdl$/i.test(f.name)) || list[0]
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const info = inspectMdl(file.name, bytes)
      setMdl(info)
      show('MDL inspector')
      log(`Inspected ${file.name}: ${info.bodyparts.length} bodyparts, ${info.sequences.length} sequences`, 'success')
      try {
        if (info.textures.length) setOutput(readback({ data: bytes, name: file.name }))
      } catch (e) {
        log('Preview unavailable for this MDL: ' + e.message, 'warn')
      }
    } catch (e) {
      log(file.name + ': ' + e.message, 'error')
      setError(file.name + ': ' + e.message)
    }
  }
  async function runBatch() {
    const signal = begin('Batch conversion')
    setFold(false)
    setBatchResult(null)
    try {
      const done = await convertBatch({
        map: files,
        paths: models,
        opt,
        gate,
        stem,
        log,
        progress: (t) => !signal.aborted && setBusy(t),
        signal,
      })
      signal.throwIfAborted()
      setBusy('')
      setBatchResult(done)
      show('Batch results')
    } catch (e) {
      fail(e, signal)
    }
  }
  function update(k, v) {
    set((o) => ({ ...o, [k]: v }))
    setOutput(null)
    setResult(null)
    setError('')
  }
  function begin(action) {
    task.current?.abort()
    const c = new AbortController()
    task.current = c
    stage.current = action
    setBusy(action)
    setError('')
    setOutput(null)
    setResult(null)
    show('')
    return c.signal
  }
  function fail(e, signal) {
    if (signal.aborted) return
    const msg = stage.current + ': ' + (e.message || String(e))
    log(msg, 'error')
    setError(msg)
    setBusy('')
    setFold(false)
  }
  async function importFiles(list, selected = '', isSample = false, existing = null) {
    const signal = begin('Reading files')
    try {
      let map = existing
      if (!map) {
        if (isSample) {
          const res = await fetch('./Fox.glb', { signal })
          if (!res.ok) throw Error('Bundled sample unavailable')
          list = [new window.File([await res.blob()], 'Fox.glb')]
        }
        map = await collect(list, signal, log)
        signal.throwIfAborted()
        if (!isSample)
          gate.track('upload', {
            files: map.size,
            archives: map.report?.archives?.length || 0,
            bytes: map.report?.bytes || 0,
            models: map.scan?.summary.models || 0,
            names: list.slice(0, 4).map((f) => f.name),
          })
        setFiles(map)
        setSample(isSample)
        setScene(null)
        dispose(current.current)
        current.current = null
      }
      const found = [...map.keys()].filter((p) => candidate.test(p) && !map.get(p).animationOnly)
      const ranked = (map.scan?.models || []).map((m) => m.path).filter((p) => found.includes(p))
      const choices = [...ranked, ...found.filter((p) => !ranked.includes(p))]
      if (!selected && choices.length > 1 && !map.scan?.models[0]?.confident) {
        setBusy('')
        show('Choose model')
        log(`${choices.length} models detected. Select an asset.`)
        return
      }
      const path = selected || choices[0]
      if (!selected && choices.length > 1)
        log(`Best match selected automatically: ${path} (${choices.length} models found)`, 'success')
      stage.current = 'Import ' + path
      setBusy(stage.current)
      const scene = await load(map, path)
      if (signal.aborted) {
        dispose(scene)
        return
      }
      dispose(current.current)
      current.current = scene
      setScene(scene)
      set({ ...defaults, name: stem(path), up: /\.stl$/i.test(path) ? 'Z' : 'Y' })
      setBusy('')
      setOpen(true)
      log(
        `${isSample ? 'Sample model loaded' : 'Imported'}: ${base(path)} (${size(map.get(path).size)})`,
        'success',
      )
      log(
        `${scene.meshes.length} mesh${scene.meshes.length === 1 ? '' : 'es'}, ${scene.triangles.toLocaleString()} triangles, ${scene.textures.length} texture(s), ${scene.clips.length} animation(s) detected`,
      )
      scene.matches.forEach((match) => log('Matched: ' + match, 'success'))
      scene.warnings.forEach((w) => log(w, 'warn'))
      map.report?.failed.forEach((f) => log(`Could not read ${f.path}: ${f.reason}`, 'warn'))
      map.report?.renamed.forEach((f) => log(`Duplicate path kept as ${f.to}`, 'warn'))
      map.scan?.models.find((m) => m.path === path)?.missing.forEach((m) => log('Missing reference: ' + m, 'warn'))
      log('Ready for conversion.', 'success')
      if (scene.meshes.length > 32) {
        setOverflow(scene.meshes.length)
        show('Bodypart limit')
      }
    } catch (e) {
      fail(e, signal)
    }
  }
  useEffect(() => {
    setLogs([])
    log('GoldSrc Studio engine initialized (MDL v10)')
    importFiles([], '', true)
    const esc = (e) => {
      if (e.key === 'Escape') {
        show('')
        setFull(false)
      }
    }
    window.addEventListener('keydown', esc)
    return () => {
      task.current?.abort()
      dispose(current.current)
      window.removeEventListener('keydown', esc)
    }
  }, [])
  useEffect(() => {
    if (gate.welcomed) log(`Welcome! ${gate.welcomed} free token(s) added to your balance.`, 'success')
  }, [gate.welcomed])
  useEffect(() => {
    const onKey = (e) => {
      const k = keys.current
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        k.upload()
      } else if (mod && e.key === 'Enter') {
        e.preventDefault()
        k.convert()
      } else if (e.key === '?' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) show('User guide')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    if (consoleEl.current) consoleEl.current.scrollTop = consoleEl.current.scrollHeight
  }, [logs, fold])
  async function convert(settings = opt) {
    if (!s) return
    const signal = begin('Scene analysis')
    setFold(false)
    log('Analyzing ' + s.path + ' → ' + settings.name + '.mdl')
    let ticket = '',
      settled = false
    function progress(text) {
      stage.current = text
      log(text)
      setBusy(text)
    }
    try {
      if (!/^[\w-]{1,47}$/.test(settings.name))
        throw Error('Use 1–47 letters, numbers, hyphens or underscores in the output name.')
      const started = await gate.start({
        sourceName: s.path,
        outputName: settings.name,
        mode: settings.mode,
      })
      if (!started.ok) {
        setBusy('')
        stage.current = ''
        if (started.code === 'no_tokens') {
          setCodeMsg({ type: 'info', text: started.error })
          show('Redeem tokens')
        } else if (started.code !== 'paused') setError(started.error)
        log(started.error, 'warn')
        return
      }
      ticket = started.ticket
      if (settings.mode === 'Bypass') gate.track('bypass_used', { source: s.path })
      const ir = await prepare(s, settings, progress, signal)
      signal.throwIfAborted()
      ir.opt = { ...ir.opt, source: s.path }
      ir.warnings.forEach((w) => log(w, 'warn'))
      progress('Starting local compiler')
      const output = await runCompiler(ir, progress, signal)
      signal.throwIfAborted()
      setBusy('')
      if (output.overflow) {
        settled = true
        gate.finish(ticket, { status: 'needs_choice' })
        gate.track('overflow_dialog', { parts: output.overflow })
        log('No token used — choose how to handle the bodypart limit.', 'info')
        setOverflow(output.overflow)
        show('Bodypart limit')
        return
      }
      settled = true
      const first = output.outputs[0]?.report || {}
      gate.finish(ticket, {
        status: 'success',
        triangles: output.outputs.reduce((n, o) => n + o.report.triangles, 0),
        bodyparts: output.outputs.reduce((n, o) => n + o.report.bodyparts, 0),
        textures: first.textures,
        bones: first.bones,
        sequences: first.sequences?.length,
        outputBytes: output.outputs.reduce((n, o) => n + o.data.length, 0),
        outputFiles: output.outputs.length,
      })
      setResult(output)
      log(
        'Binary read-back passed: ' +
          output.outputs.map((o) => `${o.name} (${size(o.data.length)})`).join(', '),
        'success',
      )
      show('Conversion complete')
    } catch (e) {
      if (ticket && !settled) {
        settled = true
        gate.finish(ticket, {
          status: signal.aborted ? 'cancelled' : 'failed',
          error: e?.message || String(e),
        })
      }
      fail(e, signal)
    }
  }
  function choose(p) {
    importFiles([], p, sample, files)
  }
  function cancel() {
    task.current?.abort()
    setBusy('')
    log('Operation cancelled.', 'warn')
  }
  const pick = (key, label, options) => (
    <Pick
      label={label}
      value={opt[key]}
      change={(x) => update(key, typeof opt[key] === 'number' ? +x : x)}
      options={options}
    />
  )
  const field = (label, child) => (
    <div className="field">
      <span>{label}</span>
      {child}
    </div>
  )
  const upload = () => input.current?.click()
  const accept = (list) => {
    if (!list.length || busy) return
    const all = [...list]
    if (all.every((f) => /\.mdl$/i.test(f.name))) openMdl(all)
    else importFiles(all)
  }
  keys.current = {
    upload: () => !busy && upload(),
    convert: () => !busy && !modal && !gate.status.paused && !gate.blocked && convert(),
  }
  useEffect(() => {
    if (!gate.status.paused) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [gate.status.paused])
  const left = gate.status.resumeAt ? Math.max(0, Date.parse(gate.status.resumeAt) - now) : 0
  const clock = [Math.floor(left / 3600000), Math.floor(left / 60000) % 60, Math.floor(left / 1000) % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
  async function submitCode() {
    if (!code.trim()) return
    setCodeMsg({ type: 'info', text: 'Checking code…' })
    const r = await gate.redeem(code)
    if (r.ok) {
      setCodeMsg({ type: 'ok', text: `+${r.added} token${r.added === 1 ? '' : 's'} added. Balance: ${r.tokens}` })
      setCode('')
      log(`Redeemed code: +${r.added} tokens (balance ${r.tokens})`, 'success')
    } else setCodeMsg({ type: 'error', text: r.error })
  }
  const filtered = paths.filter((p) => !query || p.toLowerCase().includes(query.toLowerCase()))
  const scan = files.scan
  return (
    <div
      className="app"
      onDragOver={(e) => {
        e.preventDefault()
        if (!busy) setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        const dt = e.dataTransfer
        filesFromDrop(dt)
          .then(accept)
          .catch(() => accept(dt.files))
      }}
    >
      <header>
        <Logo />
        <strong>StudioForge</strong>
        <i className="vline" />
        <span className="subtitle">GoldSrc MDL Converter</span>
        <div className="grow" />
        {gate.dailyAvailable && (
          <button
            className="daily"
            onClick={async () => {
              const r = await gate.claimDaily()
              log(r.ok ? `Daily bonus: +${r.added} token(s).` : r.error, r.ok ? 'success' : 'warn')
            }}
          >
            <Gift />
            <span>Daily</span> +{gate.status.dailyTokens}
          </button>
        )}
        <button
          className="tokenchip"
          title="Tokens — 1 per conversion. Click to redeem a code."
          onClick={() => {
            setCodeMsg(null)
            show('Redeem tokens')
          }}
        >
          <Coins />
          <b>{gate.tokens === null ? '…' : gate.tokens}</b>
          <span>tokens</span>
          <em>
            <KeyRound /> Redeem
          </em>
        </button>
        <i className="vline" />
        <button className="guide" title="Inspect an existing .mdl" onClick={() => mdlInput.current?.click()}>
          <FileSearch />
          <span>Inspect MDL</span>
        </button>
        <button className="guide" title="My history" onClick={() => show('My history')}>
          <History />
          <span>History</span>
        </button>
        <button className="guide" title="User guide" onClick={() => show('User guide')}>
          <BookOpen />
          <span>User guide</span>
        </button>
      </header>
      {gate.status.announcement && (
        <div className="announce">
          <Zap />
          {gate.status.announcement}
        </div>
      )}
      <input
        hidden
        ref={mdlInput}
        type="file"
        accept=".mdl"
        multiple
        onChange={(e) => {
          if (e.target.files.length && !busy) openMdl([...e.target.files])
          e.target.value = ''
        }}
      />
      <input
        hidden
        ref={folder}
        type="file"
        multiple
        // @ts-ignore
        webkitdirectory=""
        onChange={(e) => {
          accept(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        hidden
        ref={input}
        type="file"
        multiple
        onChange={(e) => {
          accept(e.target.files)
          e.target.value = ''
        }}
      />
      <main>
        <aside className="assets">
          <div className="bar">
            <h2>
              <FolderOpen />
              Assets
            </h2>
            <Icon title="Import files" onClick={upload} disabled={!!busy}>
              <Plus />
            </Icon>
          </div>
          <div className="scroll">
            <button className="drop" disabled={!!busy} onClick={upload}>
              <CloudUpload />
              <b>Drop files here</b>
              <span>
                or <em>browse files</em>
              </span>
            </button>
            <button className="folderbtn" disabled={!!busy} onClick={() => folder.current?.click()}>
              <FolderUp />
              Upload a folder
            </button>
            <p className="formats">
              FBX, OBJ, GLB, SMD, DAE, STL, ZIP / TAR / TGZ{' '}
              <button className="inline-flex text-orange-400" onClick={() => show('User guide')}>
                + more
              </button>
            </p>
            <div className="fileTitle">
              <button onClick={() => setOpen(!open)}>
                <ChevronRight className={open ? 'turn' : ''} />
                Project files <small>{paths.length}</small>
              </button>
              {paths.length > 1 && (
                <Icon title="Browse project" onClick={() => show('Project files')}>
                  <FolderTree />
                </Icon>
              )}
            </div>
            {open && (
              <div className="files">
                {paths.map((p) => (
                  <button
                    title={p}
                    key={p}
                    className={'file ' + (p === s?.path ? 'selected' : '')}
                    disabled={!!busy}
                    onClick={() =>
                      models.includes(p)
                        ? p === s?.path
                          ? show('Model inspector')
                          : choose(p)
                        : show('Project files')
                    }
                  >
                    {models.includes(p) ? <FileBox /> : <File />}
                    <span className="truncate">{base(p)}</span>
                    {sample && <small>Sample</small>}
                    <span className="ml-auto weight">{size(files.get(p).size)}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="insights">
              <div className="flex items-center justify-between">
                <h3>Model statistics</h3>
                <Icon title="Model inspector" disabled={!s} onClick={() => show('Model inspector')}>
                  <ScanLine />
                </Icon>
              </div>
              {stats.map(([C, label, n]) => (
                <div className="stat" key={label}>
                  <C />
                  {label}
                  <span>{n.toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
        <Viewer
          s={output || s}
          isSample={sample && !output}
          back={output ? () => setOutput(null) : null}
          busy={!!busy}
          full={full}
          setFull={setFull}
        />
        <aside className="settings">
          <div className="bar">
            <h2>
              <SlidersHorizontal />
              Conversion settings
            </h2>
            <Icon
              title="Reset settings"
              disabled={!!busy}
              onClick={() => {
                set({ ...defaults, name: s ? stem(s.path) : 'model' })
                setOutput(null)
                setResult(null)
                log('Conversion settings reset.')
              }}
            >
              <RotateCcw />
            </Icon>
          </div>
          <fieldset disabled={!!busy} className="scroll">
            <div className="general">
              <label>Output name</label>
              <div className="input">
                <input
                  aria-label="Output name"
                  value={opt.name}
                  maxLength={47}
                  onChange={(e) => update('name', e.target.value)}
                />
                <span>.mdl</span>
              </div>
              <label>Target engine</label>
              {pick('target', 'Target engine', {
                'GoldSrc (v10)': 'GoldSrc (v10)',
                'Half-Life': 'Half-Life • v10',
                'Counter-Strike 1.6': 'Counter-Strike 1.6 • v10',
              })}
              <Presets
                opt={opt}
                apply={(patch) => {
                  set((o) => ({ ...o, ...patch }))
                  setOutput(null)
                  setResult(null)
                  setError('')
                }}
              />
            </div>
            <Section title="Geometry" icon={Box} open>
              {field(
                'Model scale',
                <div className="input">
                  <input
                    aria-label="Model scale"
                    type="number"
                    min="0.001"
                    step="0.1"
                    value={opt.scale}
                    onChange={(e) => update('scale', +e.target.value)}
                  />
                  <span>×</span>
                </div>,
              )}
              {field('Up axis', pick('up', 'Up axis', { Y: 'Y → Z', Z: 'Z (keep)', X: '−Y → Z' }))}
              {field(
                'Origin',
                pick('center', 'Origin', {
                  '': 'Original',
                  floor: 'Center at base',
                  custom: 'Custom offset',
                }),
              )}
              {opt.center === 'custom' && (
                <div className="flex gap-1">
                  {opt.origin.map((n, i) => (
                    <div className="input" key={i}>
                      <span>{'XYZ'[i]}</span>
                      <input
                        type="number"
                        value={n}
                        aria-label={'Origin ' + 'XYZ'[i]}
                        onChange={(e) =>
                          update(
                            'origin',
                            opt.origin.map((v, j) => (j === i ? +e.target.value : v)),
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
              {field(
                'Rotation',
                pick('yaw', 'Rotation', { 0: '0°', 90: '90°', 180: '180°', 270: '270°' }),
              )}
            </Section>
            <Section title="Bodyparts" icon={Component}>
              {field(
                'Strategy',
                pick('mode', 'Bodyparts', {
                  Preserve: 'Keep objects',
                  Merge: 'Merge',
                  Fit: 'Fit one MDL',
                  Split: 'Split files',
                  ...(opt.mode === 'Bypass' ? { Bypass: 'Bypass · unlimited bodyparts' } : {}),
                }),
              )}
              {field(
                'Auto hitboxes',
                <input
                  aria-label="Auto hitboxes"
                  type="checkbox"
                  checked={opt.hitboxes}
                  onChange={(e) => update('hitboxes', e.target.checked)}
                />,
              )}
              {opt.hitboxes && (
                <p>
                  One generic hitbox per weighted bone, fitted to the bind pose. Verify collision in
                  game.
                </p>
              )}
              <p>
                Identical vertices are reused. Oversized parts split at 2,048 vertices or normals. No
                decimation unless Fit one MDL is selected.
              </p>
              {opt.mode === 'Fit' && (
                <p>
                  Combines all meshes, removes optional switches and targets 20,000 triangles. Small
                  details may be lost.
                </p>
              )}
              {opt.mode === 'Bypass' && (
                <p>
                  Bypass writes every triangle into a single MDL using as many bodyparts as the model
                  needs. Nothing is merged, simplified or re-sampled.
                </p>
              )}
              {s && !['Merge', 'Fit'].includes(opt.mode) && (
                <>
                  <p>
                    Switchable objects · add a blank submodel for each checked object. Visible by
                    default.
                  </p>
                  {s.meshes.map((m, i) => (
                    <label className="choice" key={i}>
                      <input
                        type="checkbox"
                        checked={opt.optional.includes(i)}
                        onChange={(e) =>
                          update(
                            'optional',
                            e.target.checked
                              ? [...opt.optional, i]
                              : opt.optional.filter((x) => x !== i),
                          )
                        }
                      />
                      {m.name || 'Mesh ' + (i + 1)}
                    </label>
                  ))}
                </>
              )}
            </Section>
            <Section title="Textures" icon={Image}>
              {field(
                'Max size',
                pick('max', 'Max size', {
                  128: '128 px',
                  256: '256 px',
                  512: '512 px',
                  1024: '1024 px',
                }),
              )}
              {field(
                'Ordered dithering',
                <input
                  type="checkbox"
                  checked={opt.dither}
                  onChange={(e) => update('dither', e.target.checked)}
                />,
              )}
              <p>Indexed diffuse color, up to 256 colors and binary alpha. PBR maps are not baked.</p>
              {s?.materials.length > 1 && (
                <>
                  <p>
                    Alternate skin: swap the first material ({s.materials[0].name || 'Material 1'}) with
                    another of the same size.
                  </p>
                  {pick(
                    'swap',
                    'Alternate skin',
                    Object.fromEntries(
                      s.materials.map((m, i) => [i, i ? m.name || 'Material ' + (i + 1) : 'No swap']),
                    ),
                  )}
                </>
              )}
            </Section>
            <Section title="Animations" icon={Film}>
              {field(
                'Export clips',
                <input
                  type="checkbox"
                  checked={opt.animate}
                  onChange={(e) => update('animate', e.target.checked)}
                />,
              )}
              {field(
                'Sample rate',
                pick('fps', 'Sample rate', { 15: '15 FPS', 24: '24 FPS', 30: '30 FPS', 60: '60 FPS' }),
              )}
              <p>
                GoldSrc uses one bone per vertex. The strongest influence replaces blended weights. Scale
                and morph motion are approximated with spare bones. Long clips may be resampled.
              </p>
              <p>
                Sequence events (optional). One per line: clip number (from 1), frame (from 0), event ID,
                optional argument.
              </p>
              <textarea
                aria-label="Sequence events"
                placeholder="1 0 5004 sound.wav"
                value={opt.events}
                onChange={(e) => update('events', e.target.value)}
              />
            </Section>
          </fieldset>
          <div className="action">
            {error && (
              <button className="error" onClick={() => show('Diagnostics')}>
                {error}
              </button>
            )}
            {busy ? (
              <>
                <p className="truncate">{busy}</p>
                <button className="btn secondary" onClick={cancel}>
                  <LoaderCircle className="animate-spin" />
                  Cancel
                </button>
              </>
            ) : result ? (
              <button className="btn" onClick={() => show('Conversion complete')}>
                <Download />
                View downloads
              </button>
            ) : (
              <button className="btn" disabled={!s || gate.status.paused || gate.blocked} onClick={() => convert()}>
                <Package />
                Convert to MDL
                <small className="cost">
                  <Coins />
                  {gate.status.tokenCost}
                </small>
              </button>
            )}
            {!busy && models.length > 1 && !sample && (
              <button
                className="btn secondary batch"
                disabled={gate.status.paused || gate.blocked}
                onClick={runBatch}
              >
                <Boxes />
                Batch convert {Math.min(models.length, BATCH_LIMIT)} models
              </button>
            )}
          </div>
        </aside>
        <div className={'console ' + (fold ? 'fold' : '')}>
          <div className="bar">
            <button onClick={() => setFold(!fold)}>
              <h2>
                <Terminal />
                Console
              </h2>
            </button>
            <div className="flex gap-2">
              <Icon title="Clear console" onClick={() => setLogs([])}>
                <Trash2 />
              </Icon>
              <Icon title={fold ? 'Expand console' : 'Collapse console'} onClick={() => setFold(!fold)}>
                {fold ? <ChevronUp /> : <ChevronDown />}
              </Icon>
            </div>
          </div>
          <div ref={consoleEl} className="messages">
            {logs.map(({ time, text, type }, i) => (
              <div className={type} key={i}>
                <time>{time}</time>
                <b>{type === 'success' ? '✓' : type === 'info' ? '›' : '!'}</b>
                <span>{text}</span>
              </div>
            ))}
          </div>
        </div>
      </main>
      <footer>
        <span className="dot" />
        {busy ? 'Processing' : error ? 'Check console' : s ? 'Ready' : 'Awaiting files'}
        <i className="vline" />
        <ShieldCheck />
        Files stay on your device
        <div className="grow" />
        <Cpu />
        GoldSrc MDL v10
        <i className="vline" />
        v2.0.0
      </footer>
      {gate.status.paused && (
        <div className="paused" role="alert">
          <div className="pausedcard">
            <Pause />
            <h2>{gate.status.pauseTitle || 'Converter paused'}</h2>
            <p>{gate.status.pauseMessage}</p>
            {gate.status.resumeAt && left > 0 && (
              <div className="eta">
                <Clock />
                Back in <b>{clock}</b>
              </div>
            )}
            <small>This page updates automatically when the converter is back online.</small>
          </div>
        </div>
      )}
      {drag && (
        <div className="back pointer-events-none">
          <div className="drag">
            <CloudUpload />
            Drop your model and dependencies here
          </div>
        </div>
      )}
      {modal && (
        <div
          className="back"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) show('')
          }}
        >
          <section role="dialog" aria-label={modal} className="dialog">
            <div className="bar">
              <h2>{modal}</h2>
              <Icon title="Close" onClick={() => show('')}>
                <X />
              </Icon>
            </div>
            <div className="content">
              {modal === 'User guide' && (
                <>
                  <h3>Local workflow</h3>
                  <p>
                    Choose files together or drop a project ZIP. Paths are matched before unique
                    filenames. Select a model in Project files. New imports replace the current project.
                  </p>
                  <button
                    className="btn secondary"
                    disabled={!!busy}
                    onClick={() => importFiles([], '', true)}
                  >
                    <FileBox />
                    Reload Fox.glb sample
                  </button>
                  <h3>Input coverage</h3>
                  <p>
                    GLB, glTF (including Draco and Meshopt), OBJ/MTL, FBX, DAE, STL, PLY, 3DS, 3MF, AMF,
                    MD2, VRM, DRC and SMD. Include animation SMDs with their reference mesh (30 FPS).
                    Include textures alongside your model or in a ZIP. Missing images may be replaced
                    with solid colors. For .blend, .x, .ase or complex rigs, export an uncompressed
                    triangulated GLB with baked joint motion first.
                  </p>
                  <h3>Inspect and convert</h3>
                  <p>
                    Drag to orbit, right drag to pan and scroll to zoom. Use the three display modes to
                    compare wireframe, solid and textured geometry. Click the selected file for the scene
                    tree. Imported models open in their source pose. Select an animation below the
                    viewport to preview it. If a rig looks stretched, choose Bind pose to inspect the
                    undeformed geometry. Pose and visibility are preview-only. Settings affect export,
                    not the preview.
                  </p>
                  <p>
                    All targets use the same IDST v10 SDK limits: 128 transforms, 32 parts per file, 100
                    textures. Optional bodygroups, skin swaps and event IDs can be configured manually.
                    Enable generic hitboxes under Bodyparts. Game-specific events and retargeting need
                    manual setup. Check the conversion report for loss and verify in your target engine.
                  </p>
                  <p>
                    512 MiB total input, 256 MiB per asset. Large files may exceed browser memory. ZIP
                    extraction and import run locally; compilation uses a dedicated worker.
                  </p>
                  <h3>Tools and shortcuts</h3>
                  <p>
                    Inspect MDL (or drop a .mdl) to check limits, preview it and extract textures. Load a project with
                    several models to batch convert them into one ZIP. Save your settings as presets.
                  </p>
                  <p>Ctrl/⌘ + O import · Ctrl/⌘ + Enter convert · ? guide · Esc close</p>
                  <a href="./NOTICE.txt" target="_blank">
                    Sample credits and open-source licenses ↗
                  </a>
                </>
              )}
              {modal === 'Diagnostics' && (
                <>
                  <p>{error}</p>
                  <button
                    className="btn"
                    onClick={() => {
                      show('')
                      upload()
                    }}
                  >
                    Choose files again
                  </button>
                </>
              )}
              {['Project files', 'Choose model'].includes(modal) && (
                <>
                  {scan && (
                    <div className="scanbox">
                      <div>
                        <ScanSearch />
                        <b>{scan.summary.files}</b> files · <b>{scan.summary.models}</b> model
                        {scan.summary.models === 1 ? '' : 's'} · <b>{scan.summary.textures}</b> textures
                        {scan.summary.archives > 0 && <> · {scan.summary.archives} archive(s) unpacked</>}
                      </div>
                      {scan.summary.missing > 0 && (
                        <div className="warnline">
                          <TriangleAlert />
                          {scan.summary.missing} unresolved reference(s) — fallbacks will be used
                        </div>
                      )}
                      {scan.summary.unused > 0 && (
                        <div className="muted">{scan.summary.unused} texture(s) not referenced by any model</div>
                      )}
                    </div>
                  )}
                  {modal === 'Project files' && (
                    <label className="searchbox">
                      <Search />
                      <input
                        placeholder={`Search ${paths.length} files…`}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                  )}
                  {filtered
                    .filter((p) => modal === 'Project files' || models.includes(p))
                    .sort((a, b) => {
                      const ra = scan?.models.findIndex((m) => m.path === a) ?? -1,
                        rb = scan?.models.findIndex((m) => m.path === b) ?? -1
                      return (ra < 0 ? 1e6 : ra) - (rb < 0 ? 1e6 : rb) || a.localeCompare(b)
                    })
                    .slice(0, 400)
                    .map((p) => {
                      const m = scan?.models.find((x) => x.path === p)
                      return (
                        <button
                          key={p}
                          className={'file rich ' + (p === s?.path ? 'selected' : '')}
                          disabled={!models.includes(p)}
                          onClick={() => choose(p)}
                        >
                          {m?.recommended ? <Star className="gold" /> : models.includes(p) ? <FileBox /> : <File />}
                          <span className="grow2">
                            {p}
                            {m && (
                              <small className="meta">
                                {m.recommended && <i className="pill good">recommended</i>}
                                <i className="pill">{m.ext.toUpperCase()}</i>
                                {m.found.length > 0 && <i className="pill good">{m.found.length} linked</i>}
                                {m.embedded > 0 && <i className="pill good">{m.embedded} embedded</i>}
                                {m.missing.length > 0 && <i className="pill bad">{m.missing.length} missing</i>}
                              </small>
                            )}
                          </span>
                          <span className="ml-auto">{size(files.get(p).size)}</span>
                        </button>
                      )
                    })}
                  {filtered.length > 400 && <p>Showing the first 400 matches — refine the search.</p>}
                  {scan?.summary.failed.length > 0 && (
                    <>
                      <h3>Unreadable entries</h3>
                      {scan.summary.failed.map((f) => (
                        <p key={f.path}>
                          {f.path} — {f.reason}
                        </p>
                      ))}
                    </>
                  )}
                </>
              )}
              {modal === 'Redeem tokens' && (
                <>
                  <p>
                    Every conversion costs <b>{gate.status.tokenCost}</b> token
                    {gate.status.tokenCost === 1 ? '' : 's'}. Failed or cancelled runs are refunded
                    automatically. Get tokens from redeem codes
                    {gate.status.dailyTokens > 0 ? ' or the daily bonus' : ''}.
                  </p>
                  <div className="balance">
                    <Coins />
                    <b>{gate.tokens ?? '…'}</b> tokens available
                  </div>
                  {gate.blocked ? (
                    <p className="redtext">This device has been blocked.</p>
                  ) : !gate.status.redeemEnabled ? (
                    <p className="redtext">Redeeming is temporarily disabled.</p>
                  ) : (
                    <form
                      className="redeemform"
                      onSubmit={(e) => {
                        e.preventDefault()
                        submitCode()
                      }}
                    >
                      <div className="input">
                        <KeyRound />
                        <input
                          autoFocus
                          aria-label="Redeem code"
                          placeholder="XXXX-XXXX-XXXX"
                          value={code}
                          onChange={(e) => setCode(e.target.value.toUpperCase())}
                          maxLength={40}
                        />
                      </div>
                      <button className="btn" type="submit" disabled={!code.trim()}>
                        Redeem code
                      </button>
                    </form>
                  )}
                  {codeMsg && <p className={'codemsg ' + codeMsg.type}>{codeMsg.text}</p>}
                </>
              )}
              {modal === 'Model inspector' && s && (
                <>
                  <h3>Scene hierarchy</h3>
                  {s.objects.map((o, i) => {
                    let indent = 0,
                      n = o
                    while (n.parent) {
                      n = n.parent
                      indent++
                    }
                    return (
                      <div className="stat" key={i} style={{ marginLeft: Math.min(180, indent * 12) }}>
                        {o.isBone ? <Bone /> : <Box />}
                        {o.name || o.type}
                        {o.isMesh && (
                          <Icon
                            title="Toggle preview visibility"
                            onClick={() => {
                              o.visible = !o.visible
                              refresh(visibility + 1)
                            }}
                          >
                            {o.visible ? <Eye /> : <EyeOff />}
                          </Icon>
                        )}
                      </div>
                    )
                  })}
                  <h3>Materials</h3>
                  {s.materials.map((m, i) => (
                    <p key={i}>
                      {m.name || m.type} · #{m.color.getHexString()} ·{' '}
                      {m.map ? m.map.image.width + ' × ' + m.map.image.height : 'Solid color'}
                    </p>
                  ))}
                  {s.matches.length > 0 && (
                    <>
                      <h3>Matched texture paths</h3>
                      {s.matches.map((match) => (
                        <p key={match}>{match}</p>
                      ))}
                    </>
                  )}
                  <h3>External dependencies</h3>
                  <p>{[...s.used].join(', ') || 'No external files resolved.'}</p>
                </>
              )}
              {modal === 'Bodypart limit' && (
                <>
                  <p>
                    {overflow} bodyparts after object separation or mesh splitting. The selected Valve
                    SDK profile allows 32 bodyparts and 32 total submodels per file, including blank
                    options. The original structure cannot fit unchanged in a single file.
                  </p>
                  <p>
                    Merge packs triangles while retaining material assignments, but removes object
                    boundaries. Split keeps separate parts in multiple files sharing a common origin.
                  </p>
                  <p>
                    Fit one MDL merges meshes and simplifies dense geometry toward 20,000 triangles. This
                    may lose detail.
                  </p>
                  <p className="muted">No token is used until a conversion succeeds.</p>
                  {['Fit', 'Merge', 'Split'].map((mode) => (
                    <button
                      key={mode}
                      className="btn secondary"
                      onClick={() => {
                        update('mode', mode)
                        convert({ ...opt, mode })
                      }}
                    >
                      {mode === 'Fit'
                        ? 'Fit one MDL'
                        : mode === 'Merge'
                          ? 'Merge compatible geometry'
                          : 'Split into multiple MDLs'}
                    </button>
                  ))}
                  <button onClick={() => show('')}>Cancel</button>
                  {gate.status.bypassEnabled && (
                    <button
                      className="bypass"
                      title="Generate one MDL with as many bodyparts as needed — every triangle, UV and texel kept"
                      onClick={() => {
                        update('mode', 'Bypass')
                        convert({ ...opt, mode: 'Bypass' })
                      }}
                    >
                      bypass limits
                    </button>
                  )}
                </>
              )}
              {modal === 'My history' && <HistoryPanel load={gate.history} />}
              {modal === 'MDL inspector' && mdl && <MdlReport info={mdl} />}
              {modal === 'Batch results' && batchResult && (
                <BatchReport result={batchResult} download={() => save('models.zip', batchResult.zip)} />
              )}
              {modal === 'Conversion complete' && result && (
                <>
                  <h3 className="validated">
                    <CheckCircle2 />
                    Binary read-back passed
                  </h3>
                  {result.outputs.map((o) => (
                    <div key={o.name}>
                      <p>
                        {o.report.triangles} triangles · {o.report.bodyparts} bodyparts ·{' '}
                        {o.report.textures} textures · {o.report.sequences.length} sequences
                      </p>
                      <button className="btn" onClick={() => save(o.name, o.data)}>
                        <Download />
                        Download {o.name} · {size(o.data.length)}
                      </button>
                      <button className="btn secondary mt-2" onClick={() => preview(o)}>
                        <Eye />
                        Preview compiled MDL
                      </button>
                    </div>
                  ))}
                  <button className="btn secondary" onClick={() => save(opt.name + '.zip', result.zip)}>
                    <Archive />
                    Complete package (.zip)
                  </button>
                  {result.warnings.length > 0 && (
                    <>
                      <h3>Conversion notes</h3>
                      {result.warnings.map((w) => (
                        <p key={w}>{w}</p>
                      ))}
                    </>
                  )}
                  <InstallGuide name={opt.name} />
                  <h3>Source files and report</h3>
                  {Object.keys(result.files)
                    .filter((p) => !p.endsWith('.mdl'))
                    .map((p) => (
                      <button key={p} className="file" onClick={() => save(p, result.files[p])}>
                        <FileDown />
                        {p}
                      </button>
                    ))}
                  <button
                    onClick={() => {
                      show('')
                      setResult(null)
                    }}
                  >
                    Back to conversion
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
