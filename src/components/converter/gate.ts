'use client'
import { useCallback, useEffect, useRef, useState } from 'react'

export type Status = {
  paused: boolean
  pauseTitle: string
  pauseMessage: string
  resumeAt: string | null
  tokenCost: number
  announcement: string
  redeemEnabled: boolean
  bypassEnabled: boolean
  welcomeTokens: number
  dailyTokens: number
}
const initial: Status = {
  paused: false,
  pauseTitle: '',
  pauseMessage: '',
  resumeAt: null,
  tokenCost: 1,
  announcement: '',
  redeemEnabled: true,
  bypassEnabled: true,
  welcomeTokens: 0,
  dailyTokens: 0,
}
const LS = 'sf_device_id'

async function hash(text: string) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40)
  } catch {
    return String(text.length)
  }
}
async function collectInfo() {
  let gpu = ''
  let canvasSig = ''
  try {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl') as WebGLRenderingContext | null
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    gpu = ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
    const x = document.createElement('canvas').getContext('2d')
    if (x) {
      x.font = '14px Arial'
      x.fillText('StudioForge ✓ 1.6', 4, 16)
      canvasSig = x.canvas.toDataURL().slice(-64)
    }
  } catch {}
  const nav = navigator as Navigator & { deviceMemory?: number }
  const screenSig = `${screen.width}x${screen.height}@${window.devicePixelRatio}`
  const info = {
    screen: screenSig,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    language: navigator.language,
    cores: navigator.hardwareConcurrency,
    memory: nav.deviceMemory,
    gpu,
    referrer: document.referrer ? new URL(document.referrer).hostname : '',
    path: location.pathname,
    fingerprint: '',
  }
  info.fingerprint = await hash(
    [navigator.userAgent, info.language, info.timezone, screenSig, info.cores, info.memory, gpu, canvasSig].join('|'),
  )
  return info
}
const localId = () => {
  try {
    return localStorage.getItem(LS) || undefined
  } catch {
    return undefined
  }
}
async function post(url: string, body: object = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: localId(), ...body }),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, status: res.status, data }
}

export function useGate() {
  const [tokens, setTokens] = useState<number | null>(null)
  const [status, setStatus] = useState<Status>(initial)
  const [blocked, setBlocked] = useState(false)
  const [ready, setReady] = useState(false)
  const [welcomed, setWelcomed] = useState(0)
  const [dailyAvailable, setDaily] = useState(false)
  const info = useRef<Awaited<ReturnType<typeof collectInfo>> | null>(null)

  const apply = useCallback((d: {
    tokens?: number
    blocked?: boolean
    status?: Status
    deviceId?: string
    welcomed?: number
    dailyAvailable?: boolean
  }) => {
    if (typeof d.tokens === 'number') setTokens(d.tokens)
    if (typeof d.blocked === 'boolean') setBlocked(d.blocked)
    if (d.status) setStatus(d.status)
    if (d.welcomed) setWelcomed(d.welcomed)
    if (typeof d.dailyAvailable === 'boolean') setDaily(d.dailyAvailable)
    if (d.deviceId)
      try {
        localStorage.setItem(LS, d.deviceId)
      } catch {}
  }, [])

  const ping = useCallback(
    async (session = false) => {
      try {
        info.current ??= await collectInfo()
        const r = await post('/api/device/ping', { info: info.current, session })
        if (r.ok) {
          apply(r.data)
          setReady(true)
        }
      } catch {}
    },
    [apply],
  )
  useEffect(() => {
    ping(true)
    const t = setInterval(() => !document.hidden && ping(false), 10000)
    const vis = () => !document.hidden && ping(false)
    document.addEventListener('visibilitychange', vis)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [ping])

  const redeem = useCallback(
    async (code: string) => {
      const r = await post('/api/redeem', { code })
      if (r.ok && r.data.ok) {
        setTokens(r.data.tokens)
        return { ok: true as const, added: r.data.added as number, tokens: r.data.tokens as number }
      }
      return { ok: false as const, error: (r.data.error as string) || 'Could not redeem.' }
    },
    [],
  )
  const start = useCallback(
    async (meta: { sourceName?: string; outputName?: string; mode?: string }) => {
      const r = await post('/api/convert/start', meta)
      if (r.data.status) setStatus(r.data.status)
      if (r.ok && r.data.ok) {
        setTokens(r.data.tokens)
        return { ok: true as const, ticket: r.data.ticket as string }
      }
      if (r.data.code === 'blocked') setBlocked(true)
      return { ok: false as const, code: (r.data.code as string) || 'error', error: (r.data.error as string) || 'Could not start.' }
    },
    [],
  )
  const finish = useCallback(async (ticket: string, body: object) => {
    try {
      const r = await post('/api/convert/finish', { ticket, ...body })
      if (r.ok && typeof r.data.tokens === 'number') setTokens(r.data.tokens)
    } catch {}
  }, [])
  const track = useCallback((type: string, detail?: object) => {
    post('/api/event', { type, detail }).catch(() => {})
  }, [])

  const claimDaily = useCallback(async () => {
    const r = await post('/api/daily')
    setDaily(false)
    if (r.ok && r.data.ok) {
      setTokens(r.data.tokens)
      return { ok: true as const, added: r.data.added as number }
    }
    return { ok: false as const, error: (r.data.error as string) || 'Could not claim.' }
  }, [])
  const history = useCallback(async () => {
    try {
      const r = await post('/api/me')
      return r.ok ? r.data : null
    } catch {
      return null
    }
  }, [])

  return { tokens, status, blocked, ready, welcomed, dailyAvailable, claimDaily, history, redeem, start, finish, track, ping }
}
