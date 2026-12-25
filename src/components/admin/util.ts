"use client";
import { useCallback, useEffect, useRef, useState } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export async function api(url: string, init?: RequestInit & { json?: unknown }) {
  const res = await fetch(url, {
    ...init,
    headers: init?.json ? { "Content-Type": "application/json" } : undefined,
    body: init?.json ? JSON.stringify(init.json) : init?.body,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as Row;
  if (res.status === 401) window.dispatchEvent(new Event("sf-unauthorized"));
  return { ok: res.ok, status: res.status, data };
}

export function useLive(url: string, ms = 5000) {
  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const urlRef = useRef(url);
  urlRef.current = url;
  const load = useCallback(async () => {
    const target = urlRef.current;
    const r = await api(target);
    if (target === urlRef.current && r.ok) setData(r.data);
    setLoading(false);
  }, []);
  useEffect(() => {
    setLoading(true);
    load();
    const t = setInterval(() => !document.hidden && load(), ms);
    return () => clearInterval(t);
  }, [url, ms, load]);
  return { data, loading, reload: load };
}

export const ago = (d: string | Date | null | undefined) => {
  if (!d) return "—";
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 10) return "just now";
  if (s < 60) return Math.floor(s) + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return Math.floor(s / 86400) + "d ago";
};
export const when = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";
export const bytes = (n: number | string | null | undefined) => {
  const v = Number(n || 0);
  if (v > 1073741824) return (v / 1073741824).toFixed(2) + " GB";
  if (v > 1048576) return (v / 1048576).toFixed(1) + " MB";
  if (v > 1024) return (v / 1024).toFixed(1) + " KB";
  return v + " B";
};
export const short = (id: string | null | undefined) => (id ? id.slice(0, 8) : "—");
export const copy = (t: string) => navigator.clipboard?.writeText(t).catch(() => {});
export const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const EVENT_META: Record<string, { label: string; tone: string }> = {
  visit: { label: "Visit", tone: "sky" },
  grant: { label: "Free tokens", tone: "emerald" },
  admin_password: { label: "Password changed", tone: "indigo" },
  new_device: { label: "New device", tone: "violet" },
  upload: { label: "Upload", tone: "slate" },
  redeem_ok: { label: "Redeemed", tone: "emerald" },
  redeem_fail: { label: "Redeem failed", tone: "rose" },
  convert_start: { label: "Convert started", tone: "amber" },
  convert_ok: { label: "Convert OK", tone: "emerald" },
  convert_fail: { label: "Convert failed", tone: "rose" },
  convert_refund: { label: "Refunded", tone: "amber" },
  no_tokens: { label: "No tokens", tone: "orange" },
  paused_attempt: { label: "Blocked: paused", tone: "orange" },
  blocked_attempt: { label: "Blocked device", tone: "rose" },
  bypass_used: { label: "Bypass used", tone: "fuchsia" },
  overflow_dialog: { label: "Limit dialog", tone: "slate" },
  admin_login: { label: "Admin login", tone: "indigo" },
  admin_login_fail: { label: "Admin login failed", tone: "rose" },
  admin_settings: { label: "Settings changed", tone: "indigo" },
  admin_codes_created: { label: "Codes created", tone: "indigo" },
  admin_device_update: { label: "Device edited", tone: "indigo" },
};
export const TONES: Record<string, string> = {
  sky: "bg-sky-500/15 text-sky-300",
  violet: "bg-violet-500/15 text-violet-300",
  slate: "bg-slate-500/20 text-slate-300",
  emerald: "bg-emerald-500/15 text-emerald-300",
  rose: "bg-rose-500/15 text-rose-300",
  amber: "bg-amber-500/15 text-amber-300",
  orange: "bg-orange-500/15 text-orange-300",
  fuchsia: "bg-fuchsia-500/15 text-fuchsia-300",
  indigo: "bg-indigo-500/15 text-indigo-300",
};
export function describeEvent(type: string, d: Row | null) {
  if (!d) return "";
  switch (type) {
    case "grant": return `${d.kind} bonus → +${d.tokens} tokens`;
    case "redeem_ok": return `${d.code} → +${d.tokens} tokens`;
    case "redeem_fail": return `${d.code || "—"}: ${d.error}`;
    case "convert_start": return `${d.source || "?"} · mode ${d.mode || "?"}${d.bypass ? " · BYPASS" : ""}`;
    case "convert_ok": return `${d.triangles ?? "?"} tris · ${d.bodyparts ?? "?"} bodyparts · ${bytes(d.bytes)}`;
    case "convert_fail": return String(d.error || "");
    case "convert_refund": return `${d.status}`;
    case "upload": return `${d.files} files · ${bytes(d.bytes)} · ${d.archives} archive(s) · ${d.models} model(s)`;
    case "visit": return `${d.path || "/"}${d.referrer ? " ← " + d.referrer : ""}`;
    case "new_device": return `${d.browser} · ${d.os} · ${d.type}`;
    case "overflow_dialog": return `${d.parts} bodyparts`;
    default: return Object.entries(d).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(" · ");
  }
}
