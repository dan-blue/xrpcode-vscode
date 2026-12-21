import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
declare function acquireVsCodeApi(): { postMessage(data: unknown): void };
const host = acquireVsCodeApi();
function Dashboard() {
  const [samples, set] = useState<Record<string, number[]>>({});
  const [live, toggle] = useState(false);
  useEffect(() => {
    window.onmessage = (e) =>
      set((prev) => {
        const copy = { ...prev };
        for (const [k, v] of Object.entries(e.data))
          if (
            typeof v === "number" &&
            Number.isFinite(v) &&
            !Object.hasOwn(Object.prototype, k)
          )
            copy[k] = [...(prev[k] || []).slice(-99), v];
        return copy;
      });
  }, []);
  return (
    <>
      <h1>Sensor dashboard</h1>
      <p>
        Sample reflectance and distance (cm) while idle, or print{" "}
        <code>XRP:Speed=12</code> from a running program.
      </p>
      <button
        onClick={() => {
          toggle(!live);
          host.postMessage(!live);
        }}
      >
        {live ? "Pause polling" : "Sample sensors"}
      </button>
      {Object.entries(samples).map(([name, arr]) => {
        const min = Math.min(...arr),
          max = Math.max(...arr);
        return (
          <section key={name}>
            <h2>
              {name} · {arr.at(-1)?.toFixed(2)}
            </h2>
            <svg viewBox="0 0 500 105" width="100%">
              <polyline
                fill="none"
                stroke="var(--vscode-charts-blue)"
                strokeWidth={2}
                points={arr
                  .map((v, i) =>
                    [i * 5 + 2, 101 - (98 * (v - min)) / (max - min || 1)].join(
                      ",",
                    ),
                  )
                  .join(" ")}
              />
            </svg>
            <small>
              Min {min.toFixed(2)} / Max {max.toFixed(2)}
            </small>
          </section>
        );
      })}
    </>
  );
}
function Pad() {
  const [state, set] = useState<number[]>([]);
  useEffect(() => {
    const keys = new Set<string>();
    let last = "";
    function update(values: number[]) {
      if (JSON.stringify(values) === last) return;
      last = JSON.stringify(values);
      set(values);
      host.postMessage(values);
    }
    function release() {
      keys.clear();
      last = "";
      update(Array(18).fill(0));
    }
    window.onblur = window.ongamepaddisconnected = release;
    window.onkeydown = (e) => keys.add(e.key.toLowerCase());
    window.onkeyup = (e) => keys.delete(e.key.toLowerCase());
    const axis = (a: string, b: string) =>
      Number(keys.has(b)) - Number(keys.has(a));
    const timer = setInterval(() => {
      if (!document.hasFocus()) return;
      const pad = navigator.getGamepads()[0];
      update(
        pad
          ? [
              ...Array.from({ length: 4 }, (_, i) => pad.axes[i] || 0),
              ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15].map(
                (i) => pad.buttons[i]?.value || 0,
              ),
            ]
          : [
              axis("a", "d"),
              axis("w", "s"),
              axis("j", "l"),
              axis("i", "k"),
              ...Array.from("1234567890", (k) => Number(keys.has(k))),
              0,
              0,
              0,
              0,
            ],
      );
    }, 70);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <h1>Gamepad</h1>
      <p>
        Run an XRPLib gamepad program over Bluetooth. Focus this panel to
        control it. Use WASD, IJKL and number keys or a controller.
      </p>
      {state.map((value, i) => (
        <section key={i}>
          {
            [
              "Left X",
              "Left Y",
              "Right X",
              "Right Y",
              "A",
              "B",
              "X",
              "Y",
              "LB",
              "RB",
              "LT",
              "RT",
              "Back",
              "Start",
              "Up",
              "Down",
              "Left",
              "Right",
            ][i]
          }{" "}
          <meter min={i < 4 ? -1 : 0} max={1} value={value} />{" "}
          {value.toFixed(2)}
        </section>
      ))}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <main style={{ maxWidth: 650, margin: "24px auto" }}>
    <style>
      {
        "button{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:none;padding:8px 16px;cursor:pointer}section{border-bottom:1px solid var(--vscode-panel-border);padding:10px 0}meter{width:55%}"
      }
    </style>
    {document.body.dataset.mode === "gamepad" ? <Pad /> : <Dashboard />}
  </main>,
);
