"use client";
import { useEffect, useState } from "react";
import { api, ago, bytes, describeEvent, EVENT_META, short, toLocalInput, type Row } from "./util";
import { Badge, Card, Empty, Field, Stat, Toggle, btnCls, btnPrimary, inputCls } from "./ui";

function Bars({ series }: { series: Row[] }) {
  const max = Math.max(1, ...series.map((s) => s.ok + s.failed));
  const maxD = Math.max(1, ...series.map((s) => s.devices));
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {[
        { title: "Conversions / day", key: "conv" },
        { title: "New devices / day", key: "dev" },
      ].map((c) => (
        <div key={c.key}>
          <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
            <span>{c.title}</span>
            {c.key === "conv" && (
              <span className="flex gap-3">
                <span className="text-emerald-400">■ ok</span>
                <span className="text-rose-400">■ failed</span>
              </span>
            )}
          </div>
          <div className="flex h-32 items-end gap-1.5">
            {series.map((s) => {
              const total = c.key === "conv" ? s.ok + s.failed : s.devices;
              const h = (total / (c.key === "conv" ? max : maxD)) * 100;
              return (
                <div key={s.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${s.day}: ${c.key === "conv" ? `${s.ok} ok, ${s.failed} failed` : s.devices}`}>
                  {c.key === "conv" ? (
                    <div className="flex flex-col justify-end overflow-hidden rounded-t" style={{ height: `${h}%`, minHeight: total ? 3 : 0 }}>
                      <div className="bg-rose-500/80" style={{ flex: s.failed }} />
                      <div className="bg-emerald-500/80" style={{ flex: s.ok }} />
                    </div>
                  ) : (
                    <div className="rounded-t bg-sky-500/80" style={{ height: `${h}%`, minHeight: total ? 3 : 0 }} />
                  )}
                  <div className="mt-1 text-center text-[9px] text-slate-600">{s.day.slice(3)}</div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function EventLine({ e, openDevice }: { e: Row; openDevice: (id: string) => void }) {
  const meta = EVENT_META[e.type] || { label: e.type, tone: "slate" };
  return (
    <div className="flex items-start gap-3 py-2 text-sm">
      <div className="w-32 flex-none"><Badge tone={meta.tone}>{meta.label}</Badge></div>
      <div className="min-w-0 flex-1 break-words text-slate-300">{describeEvent(e.type, e.detail) || <span className="text-slate-600">—</span>}</div>
      {(e.deviceId || e.device_id) && (
        <button className="flex-none font-mono text-xs text-sky-400 hover:underline" onClick={() => openDevice(e.deviceId || e.device_id)}>
          {short(e.deviceId || e.device_id)}
        </button>
      )}
      <div className="w-20 flex-none text-right text-xs text-slate-500">{ago(e.createdAt || e.created_at)}</div>
    </div>
  );
}

export function Overview({
  data,
  openDevice,
  goto,
  refresh,
}: {
  data: Row | null;
  openDevice: (id: string) => void;
  goto: (t: string) => void;
  refresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  if (!data) return <Empty>Loading…</Empty>;
  const d = data.devices as Row, c = data.conversions as Row, k = data.codes as Row, s = data.settings as Row;
  const rate = c.success + c.failed ? Math.round((c.success / (c.success + c.failed)) * 100) : 100;
  return (
    <div className="space-y-6">
      <div className={`flex flex-wrap items-center gap-4 rounded-xl border p-4 ${s.paused ? "border-orange-500/40 bg-orange-500/10" : "border-emerald-500/20 bg-emerald-500/5"}`}>
        <div className={`h-3 w-3 rounded-full ${s.paused ? "bg-orange-400" : "animate-pulse bg-emerald-400"}`} />
        <div>
          <div className="font-semibold text-white">Converter is {s.paused ? "paused" : "live"}</div>
          <div className="text-xs text-slate-400">{s.paused ? "Visitors see the pause screen and cannot convert." : "Visitors can convert with tokens."}</div>
        </div>
        <button
          disabled={busy}
          className={`ml-auto ${s.paused ? btnPrimary : btnCls}`}
          onClick={async () => {
            setBusy(true);
            await api("/api/admin/settings", { method: "POST", json: { paused: !s.paused } });
            await refresh();
            setBusy(false);
          }}
        >
          {s.paused ? "Resume converter" : "Pause converter"}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Online now" value={d.online} sub={`${d.active24} active in 24h`} tone="text-emerald-400" />
        <Stat label="Devices" value={d.total} sub={`${d.new_today} new today · ${d.blocked} blocked`} />
        <Stat label="Visits" value={d.visits} />
        <Stat label="Tokens in circulation" value={d.tokens_outstanding} sub={`${d.tokens_redeemed} redeemed all-time`} tone="text-amber-300" />
        <Stat label="Conversions" value={c.success} sub={`${c.today} today · ${c.running} running`} />
        <Stat label="Success rate" value={rate + "%"} sub={`${c.failed} failed · ${c.refunded} refunded`} tone={rate > 90 ? "text-emerald-400" : "text-amber-300"} />
        <Stat label="Bypass conversions" value={c.bypass} sub={`${Number(c.triangles).toLocaleString()} triangles total`} tone="text-fuchsia-300" />
        <Stat label="Output generated" value={bytes(c.bytes)} sub={`avg ${(c.avg_ms / 1000).toFixed(1)}s`} />
        <Stat label="Codes" value={`${k.active}/${k.total}`} sub={`${k.uses} redemptions · ${k.tokens_issued} tokens issued`} />
      </div>

      <Card title="Last 14 days"><Bars series={data.series as Row[]} /></Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Devices online" right={<button className="text-xs text-sky-400" onClick={() => goto("devices")}>All devices →</button>}>
          {(data.live as Row[]).length === 0 ? <Empty>Nobody online right now</Empty> : (
            <div className="divide-y divide-white/5">
              {(data.live as Row[]).map((x) => (
                <button key={x.id} onClick={() => openDevice(x.id)} className="flex w-full items-center gap-3 py-2 text-left text-sm hover:bg-white/3">
                  <span className="h-2 w-2 flex-none animate-pulse rounded-full bg-emerald-400" />
                  <span className="font-mono text-xs text-sky-400">{short(x.id)}</span>
                  <span className="text-slate-300">{x.browser} · {x.os}</span>
                  <span className="ml-auto text-xs text-amber-300">{x.tokens} tok</span>
                </button>
              ))}
            </div>
          )}
        </Card>
        <Card title="Recent activity" right={<button className="text-xs text-sky-400" onClick={() => goto("activity")}>Live feed →</button>}>
          <div className="divide-y divide-white/5">
            {(data.recent as Row[]).map((e) => <EventLine key={e.id} e={e} openDevice={openDevice} />)}
          </div>
        </Card>
      </div>
    </div>
  );
}

function Security() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState({ ok: true, text: "" });
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card title="Change password">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await api("/api/admin/password", { method: "POST", json: { current, next } });
            setMsg({ ok: r.ok, text: r.ok ? "Password changed. Other sessions are signed out." : r.data.error || "Failed" });
            if (r.ok) {
              setCurrent("");
              setNext("");
            }
          }}
        >
          <input type="password" autoComplete="current-password" placeholder="Current password" className={inputCls} value={current} onChange={(e) => setCurrent(e.target.value)} />
          <input type="password" autoComplete="new-password" placeholder="New password (10+ characters)" className={inputCls} value={next} onChange={(e) => setNext(e.target.value)} />
          <button className={btnCls} disabled={!current || next.length < 10}>Update password</button>
          {msg.text && <p className={`text-sm ${msg.ok ? "text-emerald-400" : "text-rose-400"}`}>{msg.text}</p>}
        </form>
      </Card>
      <Card title="Export data (CSV)">
        <div className="flex flex-wrap gap-2">
          {["codes", "redemptions", "devices", "conversions"].map((type) => (
            <a key={type} className={btnCls} href={`/api/admin/export?type=${type}`} download>
              ⬇ {type}
            </a>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function ControlTab({ settings, refresh }: { settings?: Row; refresh: () => void }) {
  const [f, setF] = useState<Row | null>(null);
  const [saved, setSaved] = useState("");
  useEffect(() => {
    if (settings && !f) setF({ ...settings, resumeAt: settings.resumeAt ? toLocalInput(new Date(settings.resumeAt)) : "" });
  }, [settings, f]);
  if (!f || !settings) return <Empty>Loading…</Empty>;
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v });
  const save = async (extra: Row = {}) => {
    const body = { ...f, ...extra, resumeAt: (extra.resumeAt ?? f.resumeAt) ? new Date(extra.resumeAt ?? f.resumeAt).toISOString() : null };
    const r = await api("/api/admin/settings", { method: "POST", json: body });
    setSaved(r.ok ? "Saved ✓" : "Failed");
    refresh();
    setTimeout(() => setSaved(""), 2500);
  };
  const eta = (mins: number) => set("resumeAt", toLocalInput(new Date(Date.now() + mins * 60000)));
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6">
        <Card title="Converter availability">
          <div className="space-y-4">
            <Toggle
              on={f.paused}
              onChange={(v) => {
                set("paused", v);
                save({ paused: v });
              }}
              label={f.paused ? "Converter is PAUSED" : "Converter is live"}
              sub="Takes effect immediately. Users see the pause screen within ~10 seconds and the API rejects new conversions."
            />
            <Field label="Pause title"><input className={inputCls} value={f.pauseTitle} onChange={(e) => set("pauseTitle", e.target.value)} /></Field>
            <Field label="Message shown to users">
              <textarea rows={3} className={inputCls} value={f.pauseMessage} onChange={(e) => set("pauseMessage", e.target.value)} />
            </Field>
            <Field label="Back online at (optional countdown)">
              <div className="flex flex-wrap gap-2">
                <input type="datetime-local" className={inputCls + " !w-auto flex-1"} value={f.resumeAt} onChange={(e) => set("resumeAt", e.target.value)} />
                {[15, 60, 360, 1440].map((m) => (
                  <button key={m} type="button" className={btnCls} onClick={() => eta(m)}>+{m >= 60 ? m / 60 + "h" : m + "m"}</button>
                ))}
                <button type="button" className={btnCls} onClick={() => set("resumeAt", "")}>Clear</button>
              </div>
            </Field>
          </div>
        </Card>
        <Card title="Pricing & features">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Tokens per conversion" hint="Failed / cancelled runs are always refunded.">
              <input type="number" min={1} max={100} className={inputCls} value={f.tokenCost} onChange={(e) => set("tokenCost", Number(e.target.value))} />
            </Field>
            <Field label="Announcement banner" hint="Shown on top of the converter. Leave empty to hide.">
              <input className={inputCls} value={f.announcement} onChange={(e) => set("announcement", e.target.value)} placeholder="e.g. 2× tokens weekend!" />
            </Field>
            <Field label="Free tokens for new visitors" hint="Granted once per device. 0 turns it off.">
              <input type="number" min={0} max={1000} className={inputCls} value={f.welcomeTokens} onChange={(e) => set("welcomeTokens", Number(e.target.value))} />
            </Field>
            <Field label="Daily bonus tokens" hint="Claimable once per UTC day. 0 turns it off.">
              <input type="number" min={0} max={1000} className={inputCls} value={f.dailyTokens} onChange={(e) => set("dailyTokens", Number(e.target.value))} />
            </Field>
            <Toggle on={f.redeemEnabled} onChange={(v) => set("redeemEnabled", v)} label="Redeeming enabled" sub="Turn off to temporarily stop all code redemption" />
            <Toggle on={f.bypassEnabled} onChange={(v) => set("bypassEnabled", v)} label="Bypass mode enabled" sub="Unlimited-bodypart conversion for huge models" />
          </div>
        </Card>
        <div className="flex items-center gap-3">
          <button className={btnPrimary} onClick={() => save()}>Save changes</button>
          <span className="text-sm text-emerald-400">{saved}</span>
        </div>
        <Security />
      </div>
      <Card title="What users see">
        <div className="rounded-xl border border-orange-900/50 bg-gradient-to-b from-[#211a14] to-[#17161a] p-6 text-center">
          <div className="mb-2 text-3xl text-orange-400">⏸</div>
          <div className="text-lg font-semibold text-white">{f.pauseTitle || "Converter paused"}</div>
          <p className="mt-2 whitespace-pre-wrap text-sm text-slate-300">{f.pauseMessage}</p>
          {f.resumeAt && <div className="mx-auto mt-4 inline-block rounded-full bg-orange-500/15 px-4 py-1.5 text-sm text-orange-300">Back at {new Date(f.resumeAt).toLocaleString()}</div>}
        </div>
        <p className="mt-3 text-xs text-slate-500">Preview of the full-screen overlay. It appears over the converter while paused; the header (token balance + redeem) stays visible.</p>
      </Card>
    </div>
  );
}
