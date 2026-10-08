import type { Workflow, WorkflowStep } from "./engine";

const KEY = "nexus.workflows.v1";
const listeners = new Set<() => void>();

export const uid = () => Math.random().toString(36).slice(2, 10);

const step = (kind: WorkflowStep["kind"], value: string, window?: string): WorkflowStep => ({
  id: uid(),
  kind,
  value,
  window,
});

export function starterWorkflows(): Workflow[] {
  const t = Date.now();
  return [
    {
      id: "starter-note",
      name: "Quick Notepad note",
      description: "Opens Notepad and types a note.",
      updatedAt: t,
      steps: [step("launch_app", "notepad"), step("delay", "600"), step("type_text", "{{note}}", "Notepad")],
    },
    {
      id: "starter-dev",
      name: "Developer launchpad",
      description: "Opens VS Code, a terminal and GitHub.",
      updatedAt: t,
      steps: [step("launch_app", "code"), step("launch_app", "terminal"), step("open_url", "github.com")],
    },
    {
      id: "starter-research",
      name: "Research a topic",
      description: "Searches the web and opens a Google search.",
      updatedAt: t,
      steps: [step("web_search", "{{topic}}"), step("open_url", "https://www.google.com/search?q={{topic}}")],
    },
  ];
}

function read(): Workflow[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (raw == null) {
      const s = starterWorkflows();
      localStorage.setItem(KEY, JSON.stringify(s));
      return s;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(list: Workflow[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
  listeners.forEach((l) => l());
}

export const listWorkflows = () => read().sort((a, b) => b.updatedAt - a.updatedAt);

export function saveWorkflow(wf: Workflow) {
  const list = read().filter((w) => w.id !== wf.id);
  write([{ ...wf, updatedAt: Date.now() }, ...list]);
}

export function deleteWorkflow(id: string) {
  write(read().filter((w) => w.id !== id));
}

export function importWorkflows(json: string): number {
  const data = JSON.parse(json);
  const arr: Workflow[] = (Array.isArray(data) ? data : [data]).filter(
    (w) => w && typeof w.name === "string" && Array.isArray(w.steps),
  );
  const list = read();
  for (const w of arr) list.unshift({ ...w, id: uid(), updatedAt: Date.now() });
  write(list);
  return arr.length;
}

export function subscribeWorkflows(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
