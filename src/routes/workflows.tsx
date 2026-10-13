import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  Loader2,
  Play,
  Plus,
  Square,
  Trash2,
  Upload,
  XCircle,
  MinusCircle,
} from "lucide-react";
import { checkAgentStatus, executeTool } from "@/lib/jarvis-agent";
import { executeWebTool } from "@/lib/web-tools";
import {
  STEP_LABELS,
  extractVariables,
  runWorkflow,
  type RunMode,
  type StepKind,
  type StepResult,
  type Workflow,
} from "@/lib/workflow/engine";
import {
  deleteWorkflow,
  importWorkflows,
  listWorkflows,
  saveWorkflow,
  subscribeWorkflows,
  uid,
} from "@/lib/workflow/store";

export const Route = createFileRoute("/workflows")({
  head: () => ({
    meta: [
      { title: "Workflows — NEXUS" },
      { name: "description", content: "Build and run instant multi-step NEXUS macros on your PC, no AI needed." },
      { property: "og:title", content: "NEXUS Workflows" },
      { property: "og:description", content: "One-click desktop macros for NEXUS." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WorkflowsPage,
});

const PLACEHOLDER: Record<StepKind, string> = {
  launch_app: "notepad",
  type_text: "Hello {{name}}",
  hotkey: "ctrl+s",
  run_command: "ipconfig",
  open_url: "github.com",
  web_search: "{{topic}} news",
  delay: "500",
};

const FIELD: Record<StepKind, { label: string; hint: string }> = {
  launch_app: { label: "App to open", hint: "Name as it appears on your Desktop or Start menu." },
  type_text: { label: "Text to type", hint: "Use {{name}} to ask for a value before each run." },
  hotkey: { label: "Keys to press", hint: "Join keys with +, e.g. ctrl+shift+s or enter." },
  run_command: { label: "Command to run", hint: "Runs in a terminal on your PC." },
  open_url: { label: "Website address", hint: "Opens in your browser." },
  web_search: { label: "Search for", hint: "Searches the web and shows the results." },
  delay: { label: "Wait (milliseconds)", hint: "1000 = 1 second. Max 60000." },
};

const input =
  "w-full rounded-md border border-border bg-input/60 px-2 py-1.5 font-mono text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none";

function WorkflowsPage() {
  const [list, setList] = useState<Workflow[]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Workflow | null>(null);
  const [vars, setVars] = useState<Record<string, string>>({});
  const [results, setResults] = useState<StepResult[]>([]);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState("");
  const [online, setOnline] = useState<boolean | null>(null);
  const [mode, setMode] = useState<RunMode>("live");
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const sync = () => setList(listWorkflows());
    sync();
    const off = subscribeWorkflows(sync);
    checkAgentStatus().then((ok) => {
      setOnline(ok);
      if (!ok) setMode("simulate");
    });
    return () => void off();
  }, []);

  useEffect(() => {
    if (!selId && list.length) setSelId(list[0]!.id);
  }, [list, selId]);

  useEffect(() => {
    const wf = list.find((w) => w.id === selId) ?? null;
    setDraft(wf ? structuredClone(wf) : null);
    setResults([]);
    setSummary("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selId]);

  const variables = useMemo(() => (draft ? extractVariables(draft) : []), [draft]);
  const dirty = useMemo(() => {
    const saved = list.find((w) => w.id === draft?.id);
    return !!draft && JSON.stringify({ ...saved, updatedAt: 0 }) !== JSON.stringify({ ...draft, updatedAt: 0 });
  }, [draft, list]);

  const update = (patch: Partial<Workflow>) => draft && setDraft({ ...draft, ...patch });
  const updateStep = (i: number, patch: Partial<Workflow["steps"][number]>) =>
    draft && update({ steps: draft.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const moveStep = (i: number, d: number) => {
    if (!draft) return;
    const s = [...draft.steps];
    const j = i + d;
    if (j < 0 || j >= s.length) return;
    [s[i], s[j]] = [s[j]!, s[i]!];
    update({ steps: s });
  };

  const create = () => {
    const wf: Workflow = { id: uid(), name: "New workflow", description: "", steps: [], updatedAt: Date.now() };
    saveWorkflow(wf);
    setSelId(wf.id);
  };

  const run = async () => {
    if (!draft || running) return;
    if (dirty) saveWorkflow(draft);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setSummary("");
    setResults(draft.steps.map(() => ({ status: "pending", output: "", ms: 0 })));
    const r = await runWorkflow({
      workflow: draft,
      vars,
      mode,
      signal: ctrl.signal,
      exec: { tool: executeTool, web: executeWebTool },
      onStep: (i, res) => setResults((prev) => prev.map((p, j) => (j === i ? res : p))),
    });
    setRunning(false);
    setSummary(`${r.ok ? "Finished" : "Stopped"} in ${r.ms}ms${mode === "simulate" ? " (practice run)" : ""}`);
  };

  const exportAll = () => {
    const blob = new Blob([JSON.stringify(list, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "nexus-workflows.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="flex h-screen bg-background text-foreground">
      <aside className="panel flex w-64 shrink-0 flex-col rounded-none border-y-0 border-l-0 px-3 py-4">
        <Link to="/" className="mb-3 flex items-center gap-2 font-mono text-xs text-muted-foreground hover:text-primary">
          <ArrowLeft size={14} /> Back to chat
        </Link>
        <h1 className="px-1 pb-3 font-display text-lg tracking-widest text-primary text-glow">WORKFLOWS</h1>
        <button
          onClick={create}
          className="mb-3 flex items-center justify-center gap-2 rounded-md border border-primary/50 bg-primary/10 px-3 py-2 font-display text-sm tracking-wider text-primary hover:bg-primary/20"
        >
          <Plus size={16} /> NEW
        </button>
        <div className="flex-1 space-y-1 overflow-y-auto">
          {list.map((w) => (
            <button
              key={w.id}
              onClick={() => setSelId(w.id)}
              className={`block w-full truncate rounded-md border px-2 py-2 text-left font-mono text-xs ${
                w.id === selId
                  ? "border-primary/50 bg-primary/15 text-primary"
                  : "border-transparent text-muted-foreground hover:bg-muted/30 hover:text-foreground"
              }`}
            >
              {w.name}
              <span className="ml-1 opacity-60">· {w.steps.length}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button onClick={exportAll} className="flex flex-1 items-center justify-center gap-1 rounded-md border border-border py-1.5 text-xs text-muted-foreground hover:text-primary">
            <Download size={12} /> Export
          </button>
          <button onClick={() => fileRef.current?.click()} className="flex flex-1 items-center justify-center gap-1 rounded-md border border-border py-1.5 text-xs text-muted-foreground hover:text-primary">
            <Upload size={12} /> Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                importWorkflows(await f.text());
              } catch {
                alert("That file isn't a valid workflow export.");
              }
              e.target.value = "";
            }}
          />
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto p-6">
        {!draft ? (
          <p className="font-mono text-sm text-muted-foreground">Create a workflow to get started.</p>
        ) : (
          <div className="mx-auto max-w-3xl space-y-5">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                <input value={draft.name} onChange={(e) => update({ name: e.target.value })} className={`${input} font-display text-base`} />
                <input value={draft.description} placeholder="What does this do?" onChange={(e) => update({ description: e.target.value })} className={input} />
              </div>
              <div className="flex gap-2">
                <button
                  disabled={!dirty}
                  onClick={() => saveWorkflow(draft)}
                  className="rounded-md border border-border px-3 py-2 text-xs text-muted-foreground enabled:hover:text-primary disabled:opacity-40"
                >
                  {dirty ? "Save" : "Saved"}
                </button>
                <button
                  onClick={() => {
                    const c = { ...structuredClone(draft), id: uid(), name: `${draft.name} copy` };
                    saveWorkflow(c);
                    setSelId(c.id);
                  }}
                  title="Duplicate"
                  className="rounded-md border border-border px-2 text-muted-foreground hover:text-primary"
                >
                  <Copy size={14} />
                </button>
                <button
                  onClick={() => {
                    if (!confirm(`Delete "${draft.name}"?`)) return;
                    deleteWorkflow(draft.id);
                    setSelId(null);
                  }}
                  title="Delete"
                  className="rounded-md border border-border px-2 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            <section className="space-y-2">
              {draft.steps.map((s, i) => {
                const r = results[i];
                return (
                  <div key={s.id} className="panel rounded-md p-3">
                    <div className="flex items-center gap-2">
                      <StatusIcon status={r?.status} />
                      <span className="w-5 font-mono text-xs text-muted-foreground">{i + 1}</span>
                      <select
                        value={s.kind}
                        onChange={(e) => updateStep(i, { kind: e.target.value as StepKind })}
                        className={`${input} w-44 shrink-0`}
                      >
                        {(Object.keys(STEP_LABELS) as StepKind[]).map((k) => (
                          <option key={k} value={k}>{STEP_LABELS[k]}</option>
                        ))}
                      </select>
                      <div className="flex-1" />
                      <button onClick={() => moveStep(i, -1)} title="Move up" className="text-muted-foreground hover:text-primary"><ArrowUp size={14} /></button>
                      <button onClick={() => moveStep(i, 1)} title="Move down" className="text-muted-foreground hover:text-primary"><ArrowDown size={14} /></button>
                      <button onClick={() => update({ steps: draft.steps.filter((_, j) => j !== i) })} title="Delete step" className="text-muted-foreground hover:text-destructive"><Trash2 size={14} /></button>
                    </div>
                    <div className="mt-2 grid gap-2 pl-7 sm:grid-cols-[1fr_auto]">
                      <label className="block space-y-1">
                        <span className="font-mono text-[11px] text-primary">{FIELD[s.kind].label}</span>
                        <input
                          value={s.value}
                          type={s.kind === "delay" ? "number" : "text"}
                          min={s.kind === "delay" ? 0 : undefined}
                          placeholder={`e.g. ${PLACEHOLDER[s.kind]}`}
                          onChange={(e) => updateStep(i, { value: e.target.value })}
                          className={`${input} ${!s.value.trim() ? "border-destructive/60" : ""}`}
                        />
                        <span className="block font-mono text-[10px] text-muted-foreground">{FIELD[s.kind].hint}</span>
                      </label>
                      {(s.kind === "type_text" || s.kind === "hotkey") && (
                        <label className="block space-y-1 sm:w-44">
                          <span className="font-mono text-[11px] text-primary">In window (optional)</span>
                          <input value={s.window ?? ""} placeholder="e.g. Notepad" onChange={(e) => updateStep(i, { window: e.target.value })} className={input} />
                        </label>
                      )}
                    </div>
                    {r?.output && (
                      <pre className={`mt-2 max-h-32 overflow-auto whitespace-pre-wrap rounded bg-muted/30 p-2 font-mono text-[11px] ${r.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
                        {r.ms ? `${r.ms}ms · ` : ""}{r.output.slice(0, 1500)}
                      </pre>
                    )}
                  </div>
                );
              })}
              <button
                onClick={() => update({ steps: [...draft.steps, { id: uid(), kind: "launch_app", value: "" }] })}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-border py-2 text-xs text-muted-foreground hover:border-primary hover:text-primary"
              >
                <Plus size={14} /> Add step
              </button>
            </section>

            {variables.length > 0 && (
              <section className="panel space-y-2 rounded-md p-3">
                <p className="font-display text-xs tracking-widest text-muted-foreground">FILL IN</p>
                {variables.map((v) => (
                  <label key={v} className="flex items-center gap-2">
                    <span className="w-28 shrink-0 font-mono text-xs text-primary">{v}</span>
                    <input value={vars[v] ?? ""} onChange={(e) => setVars({ ...vars, [v]: e.target.value })} className={input} />
                  </label>
                ))}
              </section>
            )}

            <div className="flex flex-wrap items-center gap-3">
              {running ? (
                <button onClick={() => abortRef.current?.abort()} className="flex items-center gap-2 rounded-md border border-destructive/60 bg-destructive/10 px-4 py-2 font-display text-sm text-destructive">
                  <Square size={14} /> STOP
                </button>
              ) : (
                <button
                  disabled={!draft.steps.length || draft.steps.some((st) => !st.value.trim())}
                  title={draft.steps.some((st) => !st.value.trim()) ? "Fill in every step first" : undefined}
                  onClick={run}
                  className="flex items-center gap-2 rounded-md border border-primary/60 bg-primary/15 px-4 py-2 font-display text-sm tracking-wider text-primary hover:bg-primary/25 disabled:opacity-40 glow-ring"
                >
                  <Play size={14} /> RUN
                </button>
              )}
              <label className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
                <input type="checkbox" checked={mode === "simulate"} onChange={(e) => setMode(e.target.checked ? "simulate" : "live")} />
                Practice run (don't touch my PC)
              </label>
              <span className="font-mono text-xs text-muted-foreground">
                PC agent: {online == null ? "checking…" : online ? "online" : "offline"}
              </span>
              {summary && <span className="font-mono text-xs text-primary">{summary}</span>}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function StatusIcon({ status }: { status?: StepResult["status"] | undefined }) {
  if (status === "running") return <Loader2 size={14} className="animate-spin text-primary" />;
  if (status === "done") return <CheckCircle2 size={14} className="text-primary" />;
  if (status === "failed") return <XCircle size={14} className="text-destructive" />;
  if (status === "skipped") return <MinusCircle size={14} className="text-muted-foreground" />;
  return <Circle size={14} className="text-muted-foreground/40" />;
}
