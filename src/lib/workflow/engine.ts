// Workflow (macro) engine: deterministic, no LLM involved. Each step maps to one
// local-agent or web tool call, with variable interpolation and a hard timeout.

export type StepKind =
  | "launch_app"
  | "type_text"
  | "hotkey"
  | "run_command"
  | "open_url"
  | "web_search"
  | "delay";

export type WorkflowStep = {
  id: string;
  kind: StepKind;
  /** Primary value: app name, text, keys ("ctrl+s"), command, url, query, or ms. */
  value: string;
  /** Optional window title to focus first (type_text / hotkey). */
  window?: string | undefined;
  /** Stop the whole run when this step fails (default true). */
  stopOnError?: boolean;
};

export type Workflow = {
  id: string;
  name: string;
  description: string;
  steps: WorkflowStep[];
  updatedAt: number;
};

export type StepStatus = "pending" | "running" | "done" | "failed" | "skipped";

export type StepResult = { status: StepStatus; output: string; ms: number };

export type RunMode = "live" | "simulate";

export type Executors = {
  tool: (name: string, args: Record<string, unknown>, timeoutMs: number) => Promise<string>;
  web: (name: string, args: Record<string, unknown>) => Promise<string>;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
};

export const STEP_LABELS: Record<StepKind, string> = {
  launch_app: "Open app",
  type_text: "Type text",
  hotkey: "Press keys",
  run_command: "Run command",
  open_url: "Open website",
  web_search: "Search the web",
  delay: "Wait (ms)",
};

export const STEP_TIMEOUT_MS = 30_000;
export const MAX_DELAY_MS = 60_000;

/** Variables are written {{name}}; returns unique names in order of appearance. */
export function extractVariables(wf: Pick<Workflow, "steps">): string[] {
  const seen = new Set<string>();
  for (const s of wf.steps) {
    for (const src of [s.value, s.window ?? ""]) {
      for (const m of src.matchAll(/\{\{\s*([\w-]+)\s*\}\}/g)) seen.add(m[1]!);
    }
  }
  return [...seen];
}

export function interpolate(src: string, vars: Record<string, string>): string {
  return src.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (_, n: string) => vars[n] ?? "");
}

export function parseKeys(value: string): string[] {
  return value
    .split(/[+,\s]+/)
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
}

/** Pure mapping step -> tool call. Throws on invalid input so it fails fast. */
export function toToolCall(
  step: WorkflowStep,
  vars: Record<string, string>,
): { channel: "tool" | "web" | "delay"; name: string; args: Record<string, unknown> } {
  const v = interpolate(step.value, vars).trim();
  const window = step.window ? interpolate(step.window, vars).trim() || undefined : undefined;
  if (step.kind !== "type_text" && !v) throw new Error(`${STEP_LABELS[step.kind]}: value is empty`);
  switch (step.kind) {
    case "launch_app":
      return { channel: "tool", name: "launch_app", args: { name: v } };
    case "type_text":
      return { channel: "tool", name: "desktop_type", args: { text: interpolate(step.value, vars), window } };
    case "hotkey": {
      const keys = parseKeys(v);
      return { channel: "tool", name: "desktop_hotkey", args: { keys, window } };
    }
    case "run_command":
      return { channel: "tool", name: "run_command", args: { command: v, timeout_sec: 25 } };
    case "open_url": {
      const url = /^https?:\/\//i.test(v) ? v : `https://${v}`;
      return { channel: "tool", name: "open_url", args: { url } };
    }
    case "web_search":
      return { channel: "web", name: "web_search", args: { query: v, limit: 5 } };
    case "delay": {
      const ms = Number(v);
      if (!Number.isFinite(ms) || ms < 0) throw new Error("Wait: must be a number of milliseconds");
      return { channel: "delay", name: "delay", args: { ms: Math.min(ms, MAX_DELAY_MS) } };
    }
  }
}

export function isErrorOutput(out: string): boolean {
  return /^\s*ERROR\b/.test(out) || /"ok"\s*:\s*false/.test(out);
}

const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

export async function runWorkflow(opts: {
  workflow: Workflow;
  vars: Record<string, string>;
  mode: RunMode;
  exec: Executors;
  signal?: AbortSignal;
  onStep?: (index: number, result: StepResult) => void;
}): Promise<{ ok: boolean; results: StepResult[]; ms: number }> {
  const { workflow, vars, mode, exec, signal, onStep } = opts;
  const now = exec.now ?? (() => performance.now());
  const sleep = exec.sleep ?? defaultSleep;
  const results: StepResult[] = workflow.steps.map(() => ({ status: "pending", output: "", ms: 0 }));
  const start = now();
  let ok = true;
  let halted = false;

  for (let i = 0; i < workflow.steps.length; i++) {
    const step = workflow.steps[i]!;
    if (halted || signal?.aborted) {
      results[i] = { status: "skipped", output: signal?.aborted ? "Stopped" : "Skipped after failure", ms: 0 };
      onStep?.(i, results[i]!);
      continue;
    }
    const t0 = now();
    onStep?.(i, { status: "running", output: "", ms: 0 });
    let res: StepResult;
    try {
      const call = toToolCall(step, vars);
      let out: string;
      if (call.channel === "delay") {
        const ms = call.args["ms"] as number;
        await sleep(mode === "simulate" ? Math.min(ms, 300) : ms, signal);
        out = `Waited ${ms}ms`;
      } else if (mode === "simulate") {
        await sleep(40, signal);
        out = `[simulated] ${call.name} ${JSON.stringify(call.args)}`;
      } else if (call.channel === "web") {
        out = await withTimeout(exec.web(call.name, call.args), STEP_TIMEOUT_MS, call.name);
      } else {
        out = await withTimeout(exec.tool(call.name, call.args, STEP_TIMEOUT_MS), STEP_TIMEOUT_MS + 1000, call.name);
      }
      res = { status: isErrorOutput(out) ? "failed" : "done", output: out, ms: Math.round(now() - t0) };
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === "AbortError";
      res = {
        status: aborted ? "skipped" : "failed",
        output: aborted ? "Stopped" : e instanceof Error ? e.message : String(e),
        ms: Math.round(now() - t0),
      };
    }
    results[i] = res;
    onStep?.(i, res);
    if (res.status === "failed") {
      ok = false;
      if (step.stopOnError !== false) halted = true;
    }
    if (res.status === "skipped") ok = false;
  }
  return { ok, results, ms: Math.round(now() - start) };
}
