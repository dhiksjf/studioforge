"use client";
import { useState } from "react";
import { EventLine } from "./tabs-a";
import { api, ago, bytes, copy, EVENT_META, short, toLocalInput, useLive, when, type Row } from "./util";
import { Badge, Card, Empty, Field, btnCls, btnPrimary, inputCls } from "./ui";

/* ------------------------------------------------------------------ codes */
export function CodesTab({ openDevice }: { openDevice: (id: string) => void }) {
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const { data, reload } = useLive(`/api/admin/codes?filter=${filter}&q=${encodeURIComponent(q)}`, 6000);
  const [f, setF] = useState({ tokens: 10, count: 1, maxUses: 1, expiresAt: "", prefix: "", custom: "", note: "" });
  const [made, setMade] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const exp = (days: number) => setF({ ...f, expiresAt: days ? toLocalInput(new Date(Date.now() + days * 86400000)) : "" });
  const create = async () => {
    setBusy(true);
    setErr("");
    const r = await api("/api/admin/codes", {
      method: "POST",
      json: { ...f, expiresAt: f.expiresAt ? new Date(f.expiresAt).toISOString() : null },
    });
    setBusy(false);
    if (r.ok) {
      setMade(r.data.codes);
      setF({ ...f, custom: "" });
      reload();
    } else setErr(r.data.error || "Failed");
  };
  const status = (c: Row) =>
    c.disabled ? ["rose", "disabled"]
    : c.expiresAt && new Date(c.expiresAt) < new Date() ? ["orange", "expired"]
    : c.uses >= c.maxUses ? ["slate", "used up"]
    : ["emerald", "active"];
  return (
    <div className="space-y-6">
      <Card title="Generate redeem codes">
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Tokens per code"><input type="number" min={1} className={inputCls} value={f.tokens} onChange={(e) => setF({ ...f, tokens: Number(e.target.value) })} /></Field>
          <Field label="How many codes" hint="Bulk up to 200"><input type="number" min={1} max={200} className={inputCls} value={f.count} onChange={(e) => setF({ ...f, count: Number(e.target.value) })} /></Field>
          <Field label="Max uses per code" hint="1 = single use. Each device can redeem a code once."><input type="number" min={1} className={inputCls} value={f.maxUses} onChange={(e) => setF({ ...f, maxUses: Number(e.target.value) })} /></Field>
          <Field label="Expires at">
            <input type="datetime-local" className={inputCls} value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} />
          </Field>
          <div className="flex flex-wrap items-end gap-2 md:col-span-4">
            <span className="text-xs text-slate-500">Expiry presets:</span>
            {[[1, "24h"], [7, "7 days"], [30, "30 days"], [90, "90 days"], [0, "Never"]].map(([d, l]) => (
              <button key={l} type="button" className={btnCls} onClick={() => exp(d as number)}>{l}</button>
            ))}
          </div>
          <Field label="Custom code (optional)" hint="Single code only"><input className={inputCls} value={f.custom} onChange={(e) => setF({ ...f, custom: e.target.value.toUpperCase() })} placeholder="WELCOME-2026" /></Field>
          <Field label="Prefix (optional)"><input className={inputCls} value={f.prefix} onChange={(e) => setF({ ...f, prefix: e.target.value })} placeholder="VIP" /></Field>
          <div className="md:col-span-2"><Field label="Note"><input className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Who is this for?" /></Field></div>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <button className={btnPrimary} disabled={busy} onClick={create}>{busy ? "Creating…" : `Generate ${f.count > 1 ? f.count + " codes" : "code"}`}</button>
          {err && <span className="text-sm text-rose-400">{err}</span>}
        </div>
        {made.length > 0 && (
          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="text-emerald-300">{made.length} code(s) created</span>
              <button className={btnCls} onClick={() => copy(made.join("\n"))}>Copy all</button>
            </div>
            <pre className="max-h-48 overflow-auto font-mono text-sm text-white">{made.join("\n")}</pre>
          </div>
        )}
      </Card>

      <Card
        title="All codes"
        right={
          <div className="flex gap-2">
            <input className={inputCls + " !w-44"} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className={inputCls + " !w-32"} value={filter} onChange={(e) => setFilter(e.target.value)}>
              {["all", "active", "used", "expired", "disabled"].map((x) => <option key={x}>{x}</option>)}
            </select>
          </div>
        }
      >
        {!data ? <Empty>Loading…</Empty> : (data.codes as Row[]).length === 0 ? <Empty>No codes</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr><th className="py-2 pr-3">Code</th><th className="pr-3">Tokens</th><th className="pr-3">Uses</th><th className="pr-3">Expires</th><th className="pr-3">Status</th><th className="pr-3">Note</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {(data.codes as Row[]).map((c) => {
                  const [tone, label] = status(c);
                  return (
                    <tr key={c.id}>
                      <td className="py-2 pr-3"><button className="font-mono text-white hover:text-orange-300" title="Copy" onClick={() => copy(c.code)}>{c.code}</button></td>
                      <td className="pr-3 text-amber-300">{c.tokens}</td>
                      <td className="pr-3">{c.uses}/{c.maxUses}</td>
                      <td className="pr-3 text-xs text-slate-400">{c.expiresAt ? when(c.expiresAt) : "never"}</td>
                      <td className="pr-3"><Badge tone={tone}>{label}</Badge></td>
                      <td className="max-w-48 truncate pr-3 text-xs text-slate-500">{c.note}{c.batch ? ` · ${c.batch}` : ""}</td>
                      <td className="whitespace-nowrap text-right">
                        <button className={btnCls} onClick={async () => { await api("/api/admin/codes", { method: "PATCH", json: { id: c.id, disabled: !c.disabled } }); reload(); }}>{c.disabled ? "Enable" : "Disable"}</button>{" "}
                        <button className={btnCls + " !text-rose-300"} onClick={async () => { if (confirm("Delete " + c.code + "?")) { await api("/api/admin/codes?id=" + c.id, { method: "DELETE" }); reload(); } }}>Delete</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Recent redemptions">
        {!data || (data.redemptions as Row[]).length === 0 ? <Empty>Nothing redeemed yet</Empty> : (
          <div className="divide-y divide-white/5 text-sm">
            {(data.redemptions as Row[]).map((r) => (
              <div key={r.id} className="flex items-center gap-3 py-2">
                <span className="font-mono">{r.code}</span>
                <span className="text-amber-300">+{r.tokens}</span>
                <button className="font-mono text-xs text-sky-400" onClick={() => openDevice(r.deviceId)}>{short(r.deviceId)}</button>
                <span className="ml-auto text-xs text-slate-500">{ago(r.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- devices */
export function DevicesTab({ openDevice }: { openDevice: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("lastSeen");
  const [page, setPage] = useState(0);
  const { data } = useLive(`/api/admin/devices?q=${encodeURIComponent(q)}&filter=${filter}&sort=${sort}&page=${page}`, 5000);
  return (
    <Card
      title={`Devices${data ? ` (${data.total})` : ""}`}
      right={
        <div className="flex flex-wrap gap-2">
          <input className={inputCls + " !w-52"} placeholder="Search id, IP, browser, note…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          <select className={inputCls + " !w-36"} value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }}>
            {[["all", "All"], ["online", "Online now"], ["tokens", "Has tokens"], ["converted", "Converted"], ["redeemed", "Redeemed"], ["blocked", "Blocked"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className={inputCls + " !w-36"} value={sort} onChange={(e) => setSort(e.target.value)}>
            {[["lastSeen", "Last seen"], ["firstSeen", "Oldest"], ["tokens", "Most tokens"], ["conversions", "Most conversions"], ["visits", "Most visits"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      }
    >
      {!data ? <Empty>Loading…</Empty> : (data.devices as Row[]).length === 0 ? <Empty>No devices match</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr><th className="py-2 pr-3">Device</th><th className="pr-3">Platform</th><th className="pr-3">IP / country</th><th className="pr-3">Tokens</th><th className="pr-3">Conv.</th><th className="pr-3">Redeemed</th><th className="pr-3">Visits</th><th>Last seen</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {(data.devices as Row[]).map((d) => (
                <tr key={d.id} className="cursor-pointer hover:bg-white/3" onClick={() => openDevice(d.id)}>
                  <td className="py-2 pr-3">
                    <span className={`mr-2 inline-block h-2 w-2 rounded-full ${d.online ? "animate-pulse bg-emerald-400" : "bg-slate-600"}`} />
                    <span className="font-mono text-xs text-sky-400">{short(d.id)}</span>
                    {d.blocked && <span className="ml-2"><Badge tone="rose">blocked</Badge></span>}
                    {d.sharedFp > 1 && <span className="ml-2" title="Other device IDs share this browser fingerprint"><Badge tone="amber">×{d.sharedFp} same browser</Badge></span>}
                    {d.note && <div className="text-xs text-slate-500">{d.note}</div>}
                  </td>
                  <td className="pr-3 text-slate-300">{d.browser} · {d.os}<div className="text-xs text-slate-500">{d.deviceType} · {d.screen}</div></td>
                  <td className="pr-3 text-xs text-slate-400">{d.ip}{d.country ? ` · ${d.country}` : ""}{d.sharedIp > 1 && <div className="text-amber-400">{d.sharedIp} devices on this IP</div>}</td>
                  <td className="pr-3 font-semibold text-amber-300">{d.tokens}</td>
                  <td className="pr-3">{d.totalConversions}{d.failedConversions > 0 && <span className="text-rose-400"> / {d.failedConversions}✕</span>}</td>
                  <td className="pr-3">{d.totalRedeemed}</td>
                  <td className="pr-3">{d.visits}</td>
                  <td className="whitespace-nowrap text-xs text-slate-400">{ago(d.lastSeen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span>Page {page + 1} of {Math.max(1, Math.ceil(data.total / 50))}</span>
            <span className="flex gap-2">
              <button className={btnCls} disabled={page === 0} onClick={() => setPage(page - 1)}>Prev</button>
              <button className={btnCls} disabled={(page + 1) * 50 >= data.total} onClick={() => setPage(page + 1)}>Next</button>
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}

/* --------------------------------------------------------------- activity */
export function ActivityTab({ openDevice }: { openDevice: (id: string) => void }) {
  const [type, setType] = useState("all");
  const { data } = useLive(`/api/admin/activity?type=${encodeURIComponent(type)}&limit=150`, 3000);
  const groups = [["all", "Everything"], ["convert*", "Conversions"], ["redeem*", "Redeems"], ["upload", "Uploads"], ["visit", "Visits"], ["new_device", "New devices"], ["admin*", "Admin"], ["no_tokens", "No tokens"], ["paused_attempt", "Paused attempts"]];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {groups.map(([v, l]) => (
          <button key={v} onClick={() => setType(v)} className={`rounded-full border px-3 py-1 text-xs ${type === v ? "border-orange-400 bg-orange-500/15 text-orange-300" : "border-white/10 text-slate-400 hover:text-white"}`}>{l}</button>
        ))}
        <span className="ml-auto flex items-center gap-2 text-xs text-slate-500"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />live · every 3s</span>
      </div>
      {data && (
        <div className="flex flex-wrap gap-2 text-xs text-slate-400">
          {(data.counts as Row[]).slice(0, 10).map((c) => <span key={c.type} className="rounded bg-white/5 px-2 py-1">{(EVENT_META[c.type]?.label || c.type)}: <b className="text-white">{c.n}</b> <span className="text-slate-600">/24h</span></span>)}
        </div>
      )}
      <Card>
        {!data ? <Empty>Loading…</Empty> : (data.events as Row[]).length === 0 ? <Empty>No events yet</Empty> : (
          <div className="divide-y divide-white/5">
            {(data.events as Row[]).map((e) => <EventLine key={e.id} e={e} openDevice={openDevice} />)}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------ conversions */
export function ConversionsTab({ openDevice }: { openDevice: (id: string) => void }) {
  const [status, setStatus] = useState("all");
  const { data } = useLive(`/api/admin/conversions?status=${status}`, 5000);
  const tone: Record<string, string> = { success: "emerald", failed: "rose", started: "amber", cancelled: "slate", needs_choice: "slate", expired: "orange" };
  return (
    <Card
      title="Conversions"
      right={
        <select className={inputCls + " !w-40"} value={status} onChange={(e) => setStatus(e.target.value)}>
          {["all", "success", "failed", "started", "cancelled", "needs_choice", "expired"].map((x) => <option key={x}>{x}</option>)}
        </select>
      }
    >
      {!data ? <Empty>Loading…</Empty> : (data.conversions as Row[]).length === 0 ? <Empty>No conversions</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr><th className="py-2 pr-3">When</th><th className="pr-3">Device</th><th className="pr-3">Source → output</th><th className="pr-3">Mode</th><th className="pr-3">Result</th><th className="pr-3">Status</th><th>Time</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {(data.conversions as Row[]).map((c) => (
                <tr key={c.id}>
                  <td className="whitespace-nowrap py-2 pr-3 text-xs text-slate-400">{ago(c.startedAt)}</td>
                  <td className="pr-3"><button className="font-mono text-xs text-sky-400" onClick={() => openDevice(c.deviceId)}>{short(c.deviceId)}</button></td>
                  <td className="max-w-64 truncate pr-3 text-slate-300" title={c.sourceName}>{c.sourceName?.split("/").pop()} → {c.outputName}.mdl</td>
                  <td className="pr-3">{c.bypass ? <Badge tone="fuchsia">bypass</Badge> : <span className="text-xs text-slate-400">{c.mode}</span>}</td>
                  <td className="pr-3 text-xs text-slate-400">{c.status === "success" ? `${c.triangles?.toLocaleString()} tris · ${c.bodyparts} parts · ${bytes(c.outputBytes)}` : <span className="text-rose-300">{c.error}</span>}</td>
                  <td className="pr-3"><Badge tone={tone[c.status] || "slate"}>{c.status}{c.refunded ? " · refunded" : ""}</Badge></td>
                  <td className="text-xs text-slate-500">{c.durationMs ? (c.durationMs / 1000).toFixed(1) + "s" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/* ----------------------------------------------------------------- drawer */
export function DeviceDrawer({ id, onClose, openDevice }: { id: string; onClose: () => void; openDevice: (id: string) => void }) {
  const { data, reload } = useLive(`/api/admin/devices/${id}`, 4000);
  const [amount, setAmount] = useState(5);
  const [note, setNote] = useState<string | null>(null);
  const d = data?.device as Row | undefined;
  const patch = async (json: Row) => {
    await api(`/api/admin/devices/${id}`, { method: "PATCH", json });
    reload();
  };
  const online = d && Date.now() - new Date(d.lastSeen).getTime() < 120000;
  const info: [string, string][] = d
    ? [
        ["Device ID", d.id], ["IP", `${d.ip}${d.country ? " · " + d.country : ""}`], ["Browser", `${d.browser} · ${d.os} · ${d.deviceType}`],
        ["Screen", d.screen || "—"], ["Language / TZ", `${d.language || "—"} · ${d.timezone || "—"}`], ["CPU / RAM", `${d.cores ?? "?"} cores · ${d.memory ?? "?"} GB`],
        ["GPU", d.gpu || "—"], ["Fingerprint", d.fingerprint || "—"], ["Referrer", d.referrer || "direct"], ["First seen", when(d.firstSeen)],
        ["Last seen", `${when(d.lastSeen)} (${ago(d.lastSeen)})`], ["Last page", d.lastPath || "—"],
      ]
    : [];
  const conv = (data?.conversions ?? []) as Row[];
  const reds = (data?.redemptions ?? []) as Row[];
  const evs = (data?.events ?? []) as Row[];
  const related = (data?.related ?? []) as Row[];
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/60" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="h-full w-full max-w-2xl overflow-y-auto border-l border-white/10 bg-[#121317] p-5">
        <div className="mb-4 flex items-center gap-3">
          <h2 className="text-lg font-semibold text-white">Device <span className="font-mono text-sky-400">{short(id)}</span></h2>
          {d && <Badge tone={online ? "emerald" : "slate"}>{online ? "online" : "offline"}</Badge>}
          {d?.blocked && <Badge tone="rose">blocked</Badge>}
          <button className={btnCls + " ml-auto"} onClick={onClose}>Close ✕</button>
        </div>
        {!d ? <Empty>Loading…</Empty> : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[["Tokens", d.tokens, "text-amber-300"], ["Conversions", d.totalConversions, ""], ["Failed", d.failedConversions, "text-rose-300"], ["Visits", d.visits, ""], ["Redeemed", d.totalRedeemed, ""], ["Spent", d.tokensSpent, ""], ["Uploads", d.uploads, ""]].map(([l, v, t]) => (
                <div key={l as string} className="rounded-lg border border-white/8 bg-[#15161a] p-3"><div className="text-[11px] uppercase text-slate-500">{l as string}</div><div className={`text-xl font-semibold ${t}`}>{v as number}</div></div>
              ))}
            </div>

            <Card title="Manage">
              <div className="flex flex-wrap items-center gap-2">
                <input type="number" className={inputCls + " !w-24"} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
                <button className={btnCls} onClick={() => patch({ addTokens: amount })}>+ Add</button>
                <button className={btnCls} onClick={() => patch({ addTokens: -amount })}>− Remove</button>
                <button className={btnCls} onClick={() => patch({ setTokens: amount })}>Set to {amount}</button>
                <button className={`${btnCls} ml-auto ${d.blocked ? "" : "!text-rose-300"}`} onClick={() => patch({ blocked: !d.blocked })}>{d.blocked ? "Unblock" : "Block device"}</button>
              </div>
              <div className="mt-3 flex gap-2">
                <input className={inputCls} placeholder="Private note…" value={note ?? d.note ?? ""} onChange={(e) => setNote(e.target.value)} />
                <button className={btnCls} onClick={() => patch({ note: note ?? "" })}>Save note</button>
              </div>
            </Card>

            <Card title="Details">
              <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[130px_1fr]">
                {info.map(([k, v]) => (<div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd className="break-all text-slate-200">{v}</dd></div>))}
              </dl>
            </Card>

            {related.length > 0 && (
              <Card title="Possibly the same person (same IP or browser fingerprint)">
                <div className="divide-y divide-white/5 text-sm">
                  {related.map((r) => (
                    <button key={r.id} className="flex w-full items-center gap-3 py-2 text-left" onClick={() => openDevice(r.id)}>
                      <span className="font-mono text-xs text-sky-400">{short(r.id)}</span><span className="text-slate-400">{r.ip}</span>
                      <span className="text-amber-300">{r.tokens} tok</span><span className="ml-auto text-xs text-slate-500">{ago(r.last_seen)}</span>
                    </button>
                  ))}
                </div>
              </Card>
            )}

            <Card title={`Conversions (${conv.length})`}>
              {conv.length === 0 ? <Empty>None yet</Empty> : (
                <div className="divide-y divide-white/5 text-sm">
                  {conv.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                      <Badge tone={c.status === "success" ? "emerald" : c.status === "failed" ? "rose" : "amber"}>{c.status}</Badge>
                      {c.bypass && <Badge tone="fuchsia">bypass</Badge>}
                      <span className="text-slate-300">{c.sourceName?.split("/").pop()}</span>
                      <span className="text-xs text-slate-500">{c.status === "success" ? `${c.triangles?.toLocaleString()} tris · ${c.bodyparts} parts · ${bytes(c.outputBytes)}` : c.error}</span>
                      <span className="ml-auto text-xs text-slate-500">{ago(c.startedAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title={`Redeemed codes (${reds.length})`}>
              {reds.length === 0 ? <Empty>None</Empty> : (
                <div className="divide-y divide-white/5 text-sm">
                  {reds.map((r) => (
                    <div key={r.id} className="flex items-center gap-3 py-2"><span className="font-mono">{r.code}</span><span className="text-amber-300">+{r.tokens}</span><span className="ml-auto text-xs text-slate-500">{when(r.createdAt)}</span></div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Timeline">
              <div className="divide-y divide-white/5">
                {evs.map((e) => <EventLine key={e.id} e={e} openDevice={openDevice} />)}
              </div>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
