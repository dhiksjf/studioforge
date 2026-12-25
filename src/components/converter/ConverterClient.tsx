"use client";
import dynamic from "next/dynamic";

const App = dynamic(() => import("./App"), {
  ssr: false,
  loading: () => (
    <div style={{ background: "#111215", color: "#999da8", height: "100dvh", display: "grid", placeItems: "center", font: "14px sans-serif" }}>
      Loading StudioForge…
    </div>
  ),
});

export default function ConverterClient() {
  return <App />;
}
