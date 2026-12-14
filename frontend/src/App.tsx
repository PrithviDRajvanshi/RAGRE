import { useCallback, useEffect, useRef, useState } from "react";
import Heatwave from "./components/Heatwave";
import StaggeredMenu from "./components/StaggeredMenu";

type View = "hero" | "workspace";
type Phase = "idle" | "hero-out" | "background-out" | "workspace-in" | "workspace-out" | "hero-in";
const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

type Run = {
  id: string;
  label: string;
  model: string;
  status: string;
  created_at: string;
  aggregate_metrics?: { metrics: Record<string, number | null> } | null;
  latency?: { p50: number | null } | null;
};
type Detail = Run & {
  config: Record<string, unknown>;
  progress: { done: number; total: number };
  error_summary: string | null;
};
type Row = {
  queryId: string;
  queryText: string;
  scores: Record<string, number | null> | null;
  status: string;
  firstCorrectRank: number | null;
};
type QueryDocument = { documentId: string; title: string };
type RetrievedDocument = QueryDocument & {
  rank: number;
  score?: number;
  correct: boolean;
};
type QueryDetail = {
  queryText: string;
  status: string;
  answerKeyDocuments: QueryDocument[];
  retrieved: RetrievedDocument[];
  missedRelevantDocuments: QueryDocument[];
};

const fmt = (value: number | null | undefined) => value == null ? "—" : value.toFixed(4);
const fmtLatency = (value: number | null | undefined) => value == null ? "—" : `${Math.round(value)}`;
const fmtAbsolute = (value: number | null | undefined) => value == null ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(4)}`;
const fmtRelative = (value: number | null | undefined) => value == null ? "—" : `${value >= 0 ? "+" : ""}${(value * 100).toFixed(2)}%`;
const metricLabel = (key: string) => key === "rr" ? "MRR" : key;
const val = (run: Run, key: string) => run.aggregate_metrics?.metrics?.[key] ?? null;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${url}`, init);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.message ?? `HTTP ${response.status}`);
  return body.data as T;
}

export default function App() {
  const [view, setView] = useState<View>(() => window.location.hash === "#workspace" ? "workspace" : "hero");
  const [phase, setPhase] = useState<Phase>("idle");
  const [heatwaveMounted, setHeatwaveMounted] = useState(() => window.location.hash !== "#workspace");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [compact, setCompact] = useState(false);
  const workspaceHeading = useRef<HTMLHeadingElement>(null);
  const transitionTimers = useRef<number[]>([]);
  const phaseRef = useRef<Phase>("idle");
  const setTransitionPhase = (next: Phase) => { phaseRef.current = next; setPhase(next); };
  const clearTransitionTimers = () => { transitionTimers.current.forEach(window.clearTimeout); transitionTimers.current = []; };
  const instant = reducedMotion || compact;
  const goWorkspace = useCallback((pushHash = true) => {
    clearTransitionTimers();
    if (pushHash && window.location.hash !== "#workspace") window.history.pushState(null, "", "#workspace");
    if (instant) {
      setHeatwaveMounted(false); setView("workspace"); setTransitionPhase("idle");
      return;
    }
    setView("hero"); setHeatwaveMounted(true); setTransitionPhase("hero-out");
    transitionTimers.current.push(window.setTimeout(() => setTransitionPhase("background-out"), 600));
    transitionTimers.current.push(window.setTimeout(() => { setHeatwaveMounted(false); setView("workspace"); setTransitionPhase("workspace-in"); }, 1200));
    transitionTimers.current.push(window.setTimeout(() => { setTransitionPhase("idle"); workspaceHeading.current?.focus(); }, 1700));
  }, [instant]);
  const goHome = useCallback((pushHash = true) => {
    clearTransitionTimers();
    if (pushHash && window.location.hash === "#workspace") window.history.pushState(null, "", window.location.pathname + window.location.search);
    if (instant) {
      setHeatwaveMounted(false); setView("hero"); setTransitionPhase("idle");
      return;
    }
    setTransitionPhase("workspace-out");
    transitionTimers.current.push(window.setTimeout(() => { setView("hero"); setHeatwaveMounted(true); setTransitionPhase("hero-in"); }, 500));
    transitionTimers.current.push(window.setTimeout(() => setTransitionPhase("idle"), 1000));
  }, [instant]);
  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
  };
  const openWorkspaceSection = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    if (view === "workspace") {
      scrollToSection(id);
      return;
    }
    goWorkspace();
    transitionTimers.current.push(window.setTimeout(() => scrollToSection(id), instant ? 0 : 1750));
  };

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const width = window.matchMedia("(max-width: 767px)");
    const update = () => { setReducedMotion(motion.matches); setCompact(width.matches); };
    update(); motion.addEventListener("change", update); width.addEventListener("change", update);
    return () => { motion.removeEventListener("change", update); width.removeEventListener("change", update); };
  }, []);
  useEffect(() => {
    const onHash = () => window.location.hash === "#workspace" ? goWorkspace(false) : goHome(false);
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("hashchange", onHash); clearTransitionTimers(); };
  }, [goHome, goWorkspace]);
  useEffect(() => {
    document.documentElement.classList.toggle("view-transition-lock", phase !== "idle");
    return () => document.documentElement.classList.remove("view-transition-lock");
  }, [phase]);
  const [models, setModels] = useState<string[]>([]);
  const [demoMode, setDemoMode] = useState<boolean | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [weak, setWeak] = useState(false);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState<QueryDetail | null>(null);
  const [queryOpen, setQueryOpen] = useState(false);
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState("");
  const [compareIds, setCompareIds] = useState<[string, string]>(["", ""]);
  const [comparison, setComparison] = useState<any>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [runsLoading, setRunsLoading] = useState(true);
  const [label, setLabel] = useState("");
  const [model, setModel] = useState("");
  const [topK, setTopK] = useState(10);

  const refresh = () => {
    setRunsLoading(true);
    api<Run[]>("/api/v1/experiments")
      .then(setRuns)
      .catch((cause: unknown) => setError((cause as Error).message))
      .finally(() => setRunsLoading(false));
  };

  useEffect(() => {
    fetch(`${API_BASE}/api/v1/config`)
      .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json() as Promise<{ demoMode: boolean }>; })
      .then(config => setDemoMode(config.demoMode))
      .catch((cause: unknown) => setError((cause as Error).message));
    api<string[]>("/api/v1/models")
      .then(available => { setModels(available); setModel(available[0] ?? ""); })
      .catch((cause: unknown) => setError((cause as Error).message));
    refresh();
  }, []);

  useEffect(() => {
    if (!selected) return;
    let alive = true;
    const tick = () => {
      api<Detail>(`/api/v1/experiments/${selected}`)
        .then(value => { if (alive) { setDetail(value); refresh(); } })
        .catch((cause: unknown) => { if (alive) setError((cause as Error).message); });
    };
    tick();
    const timer = setInterval(tick, 2000);
    return () => { alive = false; clearInterval(timer); };
  }, [selected]);

  useEffect(() => {
    if (!selected) return;
    api<{ rows: Row[] }>(`/api/v1/experiments/${selected}/results?weak=${weak}&page=${page}&pageSize=25`)
      .then(value => setRows(value.rows))
      .catch((cause: unknown) => setError((cause as Error).message));
  }, [selected, weak, page, detail?.progress.done]);

  useEffect(() => {
    if (!queryOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeQuery();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [queryOpen]);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await api<{ id: string }>("/api/v1/experiments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label, model, topK, ks: [1, 5, 10].filter(k => k <= topK) }),
      });
      setSelected(result.id);
      setLabel("");
      refresh();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function closeQuery() {
    setQueryOpen(false);
    setQuery(null);
    setQueryError("");
    setQueryLoading(false);
  }

  async function openQuery(id: string, runId = selected) {
    if (!runId) return;
    setQueryOpen(true);
    setQuery(null);
    setQueryError("");
    setQueryLoading(true);
    try {
      setQuery(await api<QueryDetail>(`/api/v1/experiments/${runId}/results/${id}`));
    } catch (cause) {
      setQueryError((cause as Error).message || "Could not load query details.");
    } finally {
      setQueryLoading(false);
    }
  }

  async function doCompare() {
    setError("");
    try {
      setComparison(await api(`/api/v1/compare?baseline=${compareIds[0]}&candidate=${compareIds[1]}`));
    } catch (cause) {
      setComparison(null);
      setError((cause as Error).message);
    }
  }

  return <>
    <StaggeredMenu
      position="right"
      displaySocials={true}
      displayItemNumbering={true}
      menuButtonColor="#fff"
      openMenuButtonColor="#fff"
      changeMenuColorOnOpen={true}
      colors={["#0b3d2e", "#2e9e6b"]}
      accentColor="#2e9e6b"
      isFixed={true}
      items={[
        { label: "Home", ariaLabel: "Go home", link: "#", onClick: event => { event.preventDefault(); if (view === "workspace") goHome(); } },
        { label: "Benchmark", ariaLabel: "Open benchmark workspace", link: "#workspace", onClick: event => { event.preventDefault(); if (view === "hero") goWorkspace(); } },
        { label: "Runs", ariaLabel: "Go to runs", link: "#workspace-runs", onClick: event => openWorkspaceSection(event, "workspace-runs") },
        { label: "Compare", ariaLabel: "Go to compare", link: "#workspace-compare", onClick: event => openWorkspaceSection(event, "workspace-compare") },
        { label: "README", ariaLabel: "Open the RAGRE README", link: "https://github.com/PrithviDRajvanshi/RAGRE#readme", target: "_blank" },
      ]}
      socialItems={[
        { label: "GitHub", link: "https://github.com/PrithviDRajvanshi/RAGRE" },
        { label: "LinkedIn", link: "https://www.linkedin.com/in/YOUR-HANDLE" },
      ]}
    />
    {view === "hero" && <div className={`hero-view ${instant ? "static-backdrop" : ""} ${phase === "hero-out" ? "hero-content-out" : ""} ${phase === "hero-in" ? "hero-content-in" : ""}`}>
      {heatwaveMounted && !instant && <div className={`hero-animation ${phase === "background-out" ? "animation-out" : ""}`}><Heatwave colors={["#040906", "#0b3d2e", "#2e9e6b", "#c8e26b", "#f5e6a8"]} source="bottom" spacing={0.65} spread={0.6} heat={0.8} speed={1} mouseInteraction={true} clickWave={false} stretch={1.8} fill={0.29} haze={0.35} grain={0.11} fade={0.51} mouseStrength={0.45} paused={document.hidden} /></div>}
      <div className="hero-overlay" />
      <section className="hero-content">
        <p className="eyebrow">RAG RELIABILITY ENGINE · v1</p>
        <h1>Benchmark your retrieval. See what actually changed.</h1>
        <p className="hero-subline">Reproducible retrieval benchmarks on BEIR SciFact.</p>
        <div className="hero-actions"><button className="hero-primary" disabled={phase !== "idle"} onClick={() => goWorkspace()}>Try it yourself</button><a href="https://github.com/PrithviDRajvanshi/RAGRE" target="_blank" rel="noreferrer">GitHub ↗</a></div>
        <div className="hero-stats"><span>300 claims</span><span>5,183 abstracts</span><span>2 models compared</span><span>55 improved · 51 regressed</span></div>
        <p className="hero-next">v2: bring your own dataset and models.</p>
      </section>
    </div>}
    {view === "workspace" && <main className={`workspace-view ${phase === "workspace-in" ? "workspace-enter" : ""} ${phase === "workspace-out" ? "workspace-leave" : ""}`}>
    <header>
      <p className="eyebrow">RAG RELIABILITY ENGINE</p>
      <h1 ref={workspaceHeading} tabIndex={-1}>Benchmark workspace</h1>
      <p>Run and inspect retrieval experiments on SciFact.</p>
    </header>
    {error && <div className="error" role="alert">{error}</div>}

    <section>
      <h2>Start a run</h2>
      {demoMode === null ? <p className="muted">Loading demo settings…</p> : demoMode ? <p className="muted">Read-only demo: saved v1 results on BEIR SciFact. Run it locally to benchmark your own models.</p> : <form onSubmit={start} className="form">
        <label>Label<input value={label} onChange={event => setLabel(event.target.value)} required maxLength={120} /></label>
        <label>Embedding model<select value={model} onChange={event => setModel(event.target.value)} required>{models.map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Top K<input type="number" min={1} max={100} value={topK} onChange={event => setTopK(Number(event.target.value))} /></label>
        <button disabled={busy || !models.length}>{busy ? "Starting…" : "Start benchmark"}</button>
      </form>}
      {detail && ["queued", "running"].includes(detail.status) && <p role="status">{detail.status}: {detail.progress.done}/{detail.progress.total} queries complete</p>}
    </section>

    <section id="workspace-runs" className="workspace-anchor">
      <h2>Runs</h2>
      {runsLoading ? <p className="muted">Loading runs…</p> : runs.length === 0 ? <p className="muted">No runs yet.</p> :
        <div className="scroll"><table><thead><tr><th>Run</th><th>Status</th><th>nDCG@10</th><th>MRR</th><th>Recall@10</th><th>p50 ms</th></tr></thead>
          <tbody>{runs.map(run => <tr key={run.id} className={selected === run.id ? "selected" : ""} onClick={() => { setSelected(run.id); setPage(1); }} tabIndex={0} onKeyDown={event => event.key === "Enter" && setSelected(run.id)}>
            <td>{run.label}</td><td>{run.status}</td><td>{fmt(val(run, "ndcg@10"))}</td><td>{fmt(val(run, "rr"))}</td><td>{fmt(val(run, "recall@10"))}</td><td>{fmtLatency(run.latency?.p50)}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>

    {detail && <section>
      <h2>Run detail · {detail.label}</h2>
      <p className="muted">{detail.status} · {detail.progress.done}/{detail.progress.total} complete {detail.error_summary && `· ${detail.error_summary}`}</p>
      <div className="metrics">{Object.entries(detail.aggregate_metrics?.metrics ?? {}).map(([key, value]) => <div key={key}><small>{metricLabel(key)}</small><strong>{fmt(value)}</strong></div>)}
        <div><small>p50 latency (ms)</small><strong>{fmtLatency(detail.latency?.p50)}</strong></div>
      </div>
      <p className="note">SciFact results only; not evidence for other corpora.</p>
      <label className="check"><input type="checkbox" checked={weak} onChange={event => { setWeak(event.target.checked); setPage(1); }} /> Weak only (MRR &lt; 1)</label>
      {rows.length === 0 ? <p className="muted">No query results on this page.</p> :
        <div className="scroll"><table><thead><tr><th>Query ID</th><th>Query</th><th>Status</th><th>MRR</th><th>First correct rank</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.queryId} className="query-row" onClick={() => openQuery(row.queryId)} tabIndex={0} role="button" aria-label={`Open query ${row.queryId}`} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); openQuery(row.queryId); } }}>
            <td>{row.queryId}</td><td>{row.queryText}</td><td>{row.status}</td><td>{fmt(row.scores?.rr)}</td><td>{row.firstCorrectRank ?? "—"}</td>
          </tr>)}</tbody>
        </table></div>}
      <div className="pager"><button onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1}>Previous</button><span>Page {page}</span><button onClick={() => setPage(page + 1)} disabled={rows.length < 25}>Next</button></div>
    </section>}

    <section id="workspace-compare" className="workspace-anchor">
      <h2>Compare runs</h2>
      <div className="form">
        <label>Baseline<select value={compareIds[0]} onChange={event => setCompareIds([event.target.value, compareIds[1]])}><option value="">Select run</option>{runs.map(run => <option key={run.id} value={run.id}>{run.label}</option>)}</select></label>
        <label>Candidate<select value={compareIds[1]} onChange={event => setCompareIds([compareIds[0], event.target.value])}><option value="">Select run</option>{runs.map(run => <option key={run.id} value={run.id}>{run.label}</option>)}</select></label>
        <button onClick={doCompare} disabled={!compareIds[0] || !compareIds[1]}>Compare</button>
      </div>
      {comparison && <>
        <div className="scroll"><table><thead><tr><th>Metric</th><th>Baseline</th><th>Candidate</th><th>Absolute Δ</th><th>Relative Δ</th></tr></thead>
          <tbody>{Object.entries(comparison.metrics).map(([key, value]: [string, any]) => <tr key={key}><td>{metricLabel(key)}</td><td>{fmt(value.baseline)}</td><td>{fmt(value.candidate)}</td><td>{fmtAbsolute(value.absolute)}</td><td>{fmtRelative(value.relative)}</td></tr>)}</tbody>
        </table></div>
        <h3>Improved queries</h3>{comparison.improvedQueryIds.map((id: string) => <button className="textButton" key={id} onClick={() => { setSelected(compareIds[1]); openQuery(id, compareIds[1]); }}>{id}</button>)}
        <h3>Regressed queries</h3>{comparison.regressedQueryIds.map((id: string) => <button className="textButton" key={id} onClick={() => { setSelected(compareIds[1]); openQuery(id, compareIds[1]); }}>{id}</button>)}
      </>}
    </section>

    {queryOpen && <div className="query-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) closeQuery(); }}>
      <section className="query-dialog" role="dialog" aria-modal="true" aria-labelledby="query-dialog-title">
        <button className="close" onClick={closeQuery} autoFocus aria-label="Close query details">Close</button>
        <h2 id="query-dialog-title">Query detail</h2>
        {queryLoading && <p role="status">Loading query details…</p>}
        {queryError && <div className="error" role="alert">Could not load query details: {queryError}</div>}
        {query && <>
          <h3>Claim</h3><p>{query.queryText}</p>
          <p className="muted">Result status: {query.status}</p>
          <h3>Answer-key documents</h3>
          {query.answerKeyDocuments.length ? <ul>{query.answerKeyDocuments.map(document => <li key={document.documentId}>{document.documentId} · {document.title}</li>)}</ul> : <p className="muted">No relevant documents in the answer key.</p>}
          <h3>Ranked retrieved documents</h3>
          {query.retrieved.length ? <div className="scroll"><table><thead><tr><th>Rank</th><th>Document ID</th><th>Title</th><th>Score</th></tr></thead><tbody>
            {query.retrieved.map(document => <tr key={document.documentId} className={document.correct ? "correct" : ""}><td>{document.rank}</td><td>{document.documentId}</td><td>{document.title}</td><td>{fmt(document.score)}</td></tr>)}
          </tbody></table></div> : <p className="muted">No documents were retrieved.</p>}
          <h3>Missed relevant documents</h3>
          {query.missedRelevantDocuments.length ? <ul>{query.missedRelevantDocuments.map(document => <li key={document.documentId}>{document.documentId} · {document.title}</li>)}</ul> : <p className="muted">No relevant documents were missed.</p>}
        </>}
      </section>
    </div>}
  </main>}
  </>;
}
