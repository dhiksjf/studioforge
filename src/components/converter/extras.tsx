'use client'
import { useEffect, useState } from 'react'
import { Download, Save, Trash2 } from 'lucide-react'
import type { MdlInfo } from '@/lib/sf/inspect'

const kb = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(1) + ' KB')

/* ------------------------------------------------------------------ history */
type History = {
  tokens: number
  totalConversions: number
  conversions: {
    id: string
    status: string
    source: string | null
    output: string | null
    refunded: boolean
    cost: number
    triangles: number | null
    bytes: number | null
    at: string
  }[]
  credits: { label: string; tokens: number; at: string }[]
}

export function HistoryPanel({ load }: { load: () => Promise<History | null> }) {
  const [data, setData] = useState<History | null | undefined>(undefined)
  useEffect(() => {
    load().then(setData)
  }, [load])
  if (data === undefined) return <p>Loading…</p>
  if (!data) return <p className="redtext">Could not load your history. Try again.</p>
  return (
    <>
      <div className="tiles">
        <div>
          <b>{data.tokens}</b>tokens
        </div>
        <div>
          <b>{data.totalConversions}</b>models converted
        </div>
      </div>
      <h3>Conversions</h3>
      {data.conversions.length === 0 && <p className="muted">Nothing converted yet.</p>}
      {data.conversions.map((c) => (
        <div className="row" key={c.id}>
          <span className={'pill ' + (c.status === 'success' ? 'good' : 'bad')}>{c.status}</span>
          <span className="grow2">
            {c.output || 'model'}.mdl
            <small>
              {c.source} · {new Date(c.at).toLocaleString()}
              {c.triangles ? ` · ${c.triangles.toLocaleString()} tris` : ''}
              {c.bytes ? ` · ${kb(c.bytes)}` : ''}
            </small>
          </span>
          <span className="muted">{c.refunded ? 'refunded' : `−${c.cost}`}</span>
        </div>
      ))}
      <h3>Tokens received</h3>
      {data.credits.length === 0 && <p className="muted">No tokens received yet.</p>}
      {data.credits.map((c, i) => (
        <div className="row" key={i}>
          <span className="grow2">
            {c.label}
            <small>{new Date(c.at).toLocaleString()}</small>
          </span>
          <span className="pill good">+{c.tokens}</span>
        </div>
      ))}
      <p className="muted">Files are never uploaded, so past downloads cannot be re-fetched. Keep your ZIPs.</p>
    </>
  )
}

/* ------------------------------------------------------------------ presets */
const KEYS = ['scale', 'up', 'yaw', 'center', 'mode', 'max', 'dither', 'animate', 'hitboxes', 'fps', 'target'] as const
type Opt = Record<string, unknown>
const BUILT_IN: Record<string, Opt> = {
  'Player model': { center: 'floor', hitboxes: true, animate: true, max: 512, mode: 'Preserve', scale: 1 },
  'Static prop': { center: 'floor', hitboxes: false, animate: false, max: 256, mode: 'Merge', scale: 1 },
  'Low memory': { max: 256, fps: 15, dither: true, mode: 'Fit' },
}
const STORE = 'sf_presets'

export function Presets({ opt, apply }: { opt: Opt; apply: (patch: Opt) => void }) {
  const [mine, setMine] = useState<Record<string, Opt>>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORE) || '{}')
    } catch {
      return {}
    }
  })
  const [chosen, setChosen] = useState('')
  const [naming, setNaming] = useState<string | null>(null)
  const persist = (next: Record<string, Opt>) => {
    setMine(next)
    try {
      localStorage.setItem(STORE, JSON.stringify(next))
    } catch {}
  }
  const commit = () => {
    const name = naming?.trim().slice(0, 30)
    if (!name) return setNaming(null)
    persist({ ...mine, [name]: Object.fromEntries(KEYS.map((k) => [k, opt[k]])) })
    setChosen(name)
    setNaming(null)
  }
  return (
    <div className="presets">
      {naming === null ? (
        <>
          <select
            aria-label="Preset"
            value={chosen}
            onChange={(e) => {
              setChosen(e.target.value)
              const p = mine[e.target.value] ?? BUILT_IN[e.target.value]
              if (p) apply(p)
            }}
          >
            <option value="">Apply a preset…</option>
            {Object.keys({ ...BUILT_IN, ...mine }).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <button type="button" title="Save current settings as a preset" onClick={() => setNaming('')}>
            <Save />
          </button>
          {mine[chosen] && (
            <button
              type="button"
              title="Delete this preset"
              onClick={() => {
                const { [chosen]: _, ...rest } = mine
                persist(rest)
                setChosen('')
              }}
            >
              <Trash2 />
            </button>
          )}
        </>
      ) : (
        <>
          <input
            autoFocus
            aria-label="Preset name"
            placeholder="Preset name, then Enter"
            value={naming}
            onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit()
              if (e.key === 'Escape') setNaming(null)
            }}
          />
          <button type="button" title="Save preset" onClick={commit}>
            <Save />
          </button>
        </>
      )}
    </div>
  )
}

/* ---------------------------------------------------------------- inspector */
export function MdlReport({ info }: { info: MdlInfo }) {
  const tris = info.bodyparts.reduce((n, b) => n + b.triangles, 0)
  return (
    <>
      <p>
        <b>{info.file}</b> · internal name {info.name || '—'} · {kb(info.bytes)}
      </p>
      <div className="tiles">
        {[
          ['triangles', tris],
          ['bodyparts', info.bodyparts.length],
          ['bones', info.bones.length],
          ['sequences', info.sequences.length],
          ['textures', info.textures.length],
          ['skins', info.skinFamilies],
          ['hitboxes', info.hitboxes],
          ['attachments', info.attachments],
        ].map(([label, n]) => (
          <div key={label}>
            <b>{n.toLocaleString()}</b>
            {label}
          </div>
        ))}
      </div>
      <h3>Engine check</h3>
      {info.problems.length ? (
        info.problems.map((p) => (
          <p key={p} className="redtext">
            {p}
          </p>
        ))
      ) : (
        <p className="goodtext">No limit problems found.</p>
      )}
      {info.textures.length > 0 && (
        <>
          <h3>Textures (click to save as PNG)</h3>
          <div className="thumbs">
            {info.textures.map((t) => (
              <a key={t.name} href={t.url} download={t.name.replace(/\.\w+$/, '') + '.png'}>
                <img src={t.url} alt={t.name} />
                <small>
                  {t.name} · {t.width}×{t.height}
                </small>
              </a>
            ))}
          </div>
        </>
      )}
      <h3>Sequences</h3>
      {info.sequences.map((s, i) => (
        <p key={i}>
          {i} · {s.name} · {s.frames} frames @ {s.fps.toFixed(1)} fps
        </p>
      ))}
      <h3>Bodyparts</h3>
      {info.bodyparts.map((b, i) => (
        <p key={i}>
          {b.name} · {b.triangles.toLocaleString()} tris · {b.vertices.toLocaleString()} verts · {b.models} submodel(s)
        </p>
      ))}
    </>
  )
}

/* ------------------------------------------------------------ install guide */
export function InstallGuide({ name }: { name: string }) {
  const paths = [
    ['Player model', `cstrike/models/player/${name}/${name}.mdl`],
    ['Weapon (view / player / world)', `cstrike/models/v_…, p_…, w_….mdl`],
    ['Map prop (cycler_sprite, env_model)', `cstrike/models/${name}.mdl`],
  ]
  return (
    <details className="install">
      <summary>How to use it in game</summary>
      {paths.map(([label, path]) => (
        <p key={label}>
          {label}
          <code>{path}</code>
        </p>
      ))}
      <p className="muted">
        Player and weapon models must provide the sequence order, bone setup and events the game expects. Test offline first.
        The .zip also holds SMD and QC sources if you want to adjust and recompile with studiomdl.
      </p>
    </details>
  )
}

export function BatchReport({ result, download }: { result: { rows: { name: string; ok: boolean; note: string }[]; done: number; zip: Uint8Array | null }; download: () => void }) {
  return (
    <>
      <p>
        {result.done} of {result.rows.length} models converted.
      </p>
      {result.zip && (
        <button className="btn" onClick={download}>
          <Download />
          Download all (.zip) · {kb(result.zip.length)}
        </button>
      )}
      {result.rows.map((r) => (
        <div className="row" key={r.name}>
          <span className={'pill ' + (r.ok ? 'good' : 'bad')}>{r.ok ? 'ok' : 'failed'}</span>
          <span className="grow2">
            {r.name}
            <small>{r.note}</small>
          </span>
        </div>
      ))}
    </>
  )
}
