"use client";
import { useEffect, useState } from "react";
import { api, useLive, type Row } from "./util";
import { Overview, ControlTab } from "./tabs-a";
import { CodesTab, DevicesTab, ActivityTab, ConversionsTab, DeviceDrawer } from "./tabs-b";

const TABS = [
  ["overview", "Overview", "◧"],
  ["control", "Converter control", "⏻"],
  ["codes", "Redeem codes", "✦"],
  ["devices", "Devices", "▣"],
  ["activity", "Live activity", "≋"],
  ["conversions", "Conversions", "⚙"],
] as const;
type Tab = (typeof TABS)[number][0];

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid min-h-dvh place-items-center bg-[radial-gradient(ellipse_at_top,#2a1a10,#0d0e11_60%)] p-4">
      <form
        className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#15161a]/90 p-7 shadow-2xl backdrop-blur"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          const r = await api("/api/admin/login", { method: "POST", json: { password: pw } });
          setBusy(false);
          if (r.ok) onDone();
          else setErr(r.data.error || "Login failed");
        }}
      >
        <div className="mb-1 flex items-center gap-2 text-lg font-semibold text-white">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-orange-500/20 text-orange-400">⌁</span>
          Control room
        </div>
        <p className="mb-5 text-sm text-slate-400">Restricted area. Enter the access password.</p>
        <input
          type="password"
          autoFocus
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          placeholder="Password"
          className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2.5 text-white outline-none focus:border-orange-400"
        />
        {err && <p className="mt-2 text-sm text-rose-400">{err}</p>}
        <button
          disabled={busy || !pw}
          className="mt-4 w-full rounded-lg bg-gradient-to-b from-orange-400 to-orange-500 py-2.5 font-semibold text-black disabled:opacity-50"
        >
          {busy ? "Checking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}

export default function AdminApp({ initialAuthed }: { initialAuthed: boolean }) {
  const [authed, setAuthed] = useState(initialAuthed);
  const [tab, setTab] = useState<Tab>("overview");
  const [device, setDevice] = useState<string | null>(null);
  useEffect(() => {
    const h = () => setAuthed(false);
    window.addEventListener("sf-unauthorized", h);
    return () => window.removeEventListener("sf-unauthorized", h);
  }, []);
  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  return <Shell tab={tab} setTab={setTab} device={device} setDevice={setDevice} onLogout={() => setAuthed(false)} />;
}

function Shell({
  tab,
  setTab,
  device,
  setDevice,
  onLogout,
}: {
  tab: Tab;
  setTab: (t: Tab) => void;
  device: string | null;
  setDevice: (id: string | null) => void;
  onLogout: () => void;
}) {
  const { data, reload } = useLive("/api/admin/overview", 4000);
  const settings = data?.settings as Row | undefined;
  const paused = !!settings?.paused;
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-dvh bg-[#0d0e11] text-slate-200">
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col border-r border-white/8 bg-[#131418] p-4 transition-transform md:static md:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="mb-6 flex items-center gap-2 px-2 text-base font-semibold text-white">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-orange-500/20 text-orange-400">⌁</span>
          Control room
        </div>
        <nav className="flex flex-1 flex-col gap-1">
          {TABS.map(([id, label, icon]) => (
            <button
              key={id}
              onClick={() => {
                setTab(id);
                setOpen(false);
              }}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${tab === id ? "bg-orange-500/15 text-orange-300" : "text-slate-400 hover:bg-white/5 hover:text-white"}`}
            >
              <span className="w-4 text-center opacity-80">{icon}</span>
              {label}
            </button>
          ))}
        </nav>
        <div className="space-y-2 border-t border-white/8 pt-4 text-xs">
          <div className={`flex items-center gap-2 rounded-lg px-3 py-2 ${paused ? "bg-orange-500/15 text-orange-300" : "bg-emerald-500/10 text-emerald-300"}`}>
            <span className={`h-2 w-2 rounded-full ${paused ? "bg-orange-400" : "bg-emerald-400 animate-pulse"}`} />
            Converter {paused ? "PAUSED" : "live"}
          </div>
          <a href="/" className="block rounded-lg px-3 py-2 text-slate-400 hover:bg-white/5 hover:text-white">
            ↗ Open converter
          </a>
          <button
            onClick={async () => {
              await api("/api/admin/logout", { method: "POST" });
              onLogout();
            }}
            className="block w-full rounded-lg px-3 py-2 text-left text-slate-400 hover:bg-white/5 hover:text-white"
          >
            ⎋ Log out
          </button>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-20 bg-black/60 md:hidden" onClick={() => setOpen(false)} />}
      <main className="min-w-0 flex-1">
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-white/8 bg-[#0d0e11]/90 px-4 py-3 backdrop-blur md:px-8">
          <button className="rounded-lg border border-white/10 px-2.5 py-1 md:hidden" onClick={() => setOpen(true)}>
            ☰
          </button>
          <h1 className="text-lg font-semibold text-white">{TABS.find((t) => t[0] === tab)?.[1]}</h1>
          <span className="ml-auto flex items-center gap-2 text-xs text-slate-400">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            {data ? `${(data.devices as Row).online} online now` : "connecting…"}
          </span>
        </div>
        <div className="mx-auto max-w-7xl p-4 md:p-8">
          {tab === "overview" && <Overview data={data} openDevice={setDevice} goto={(t) => setTab(t as Tab)} refresh={reload} />}
          {tab === "control" && <ControlTab settings={settings} refresh={reload} />}
          {tab === "codes" && <CodesTab openDevice={setDevice} />}
          {tab === "devices" && <DevicesTab openDevice={setDevice} />}
          {tab === "activity" && <ActivityTab openDevice={setDevice} />}
          {tab === "conversions" && <ConversionsTab openDevice={setDevice} />}
        </div>
      </main>
      {device && <DeviceDrawer id={device} onClose={() => setDevice(null)} openDevice={setDevice} />}
    </div>
  );
}
