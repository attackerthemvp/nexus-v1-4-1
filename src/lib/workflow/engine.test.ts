import { describe, expect, it } from "vitest";
import { extractVariables, runWorkflow, toToolCall, type Workflow } from "./engine";

const wf = (steps: Workflow["steps"]): Workflow => ({ id: "w", name: "t", description: "", steps, updatedAt: 0 });
const fastSleep = async () => {};

describe("workflow engine", () => {
  it("fills {{variables}} into tool arguments", () => {
    const c = toToolCall({ id: "1", kind: "type_text", value: "Hi {{name}}" }, { name: "Ayaan" });
    expect(c.args["text"]).toBe("Hi Ayaan");
    expect(extractVariables(wf([{ id: "1", kind: "launch_app", value: "{{app}} {{x}} {{app}}" }]))).toEqual(["app", "x"]);
  });

  it("turns 'ctrl+s' into a key list", () => {
    expect(toToolCall({ id: "1", kind: "hotkey", value: "Ctrl+S" }, {}).args["keys"]).toEqual(["ctrl", "s"]);
  });

  it("stops the run after a failed step and skips the rest", async () => {
    const calls: string[] = [];
    const r = await runWorkflow({
      workflow: wf([
        { id: "1", kind: "launch_app", value: "a" },
        { id: "2", kind: "launch_app", value: "b" },
        { id: "3", kind: "launch_app", value: "c" },
      ]),
      vars: {},
      mode: "live",
      exec: {
        tool: async (_n, args) => (calls.push(String(args["name"])), args["name"] === "b" ? "ERROR: nope" : "{\"ok\":true}"),
        web: async () => "",
        sleep: fastSleep,
      },
    });
    expect(calls).toEqual(["a", "b"]);
    expect(r.ok).toBe(false);
    expect(r.results.map((x) => x.status)).toEqual(["done", "failed", "skipped"]);
  });

  it("simulate mode never touches the PC", async () => {
    let touched = false;
    const r = await runWorkflow({
      workflow: wf([{ id: "1", kind: "run_command", value: "dir" }]),
      vars: {},
      mode: "simulate",
      exec: { tool: async () => ((touched = true), ""), web: async () => "", sleep: fastSleep },
    });
    expect(touched).toBe(false);
    expect(r.ok).toBe(true);
  });
});
