import { describe, expect, it, vi } from "vitest";
import { createServerSettings } from "../../src/internal/server-settings.js";

describe("createServerSettings", () => {
  it("meldet werfende und ablehnende Listener an den Callback, andere laufen weiter", async () => {
    const onError = vi.fn();
    const settings = createServerSettings({ a: true }, onError);
    const ok = vi.fn();
    settings.api.onChange(() => {
      throw new Error("sync");
    });
    // Ein async-Listener, wie ihn ein Addon trotz des Typs `void` registrieren kann
    settings.api.onChange(vi.fn().mockRejectedValue(new Error("async")));
    settings.api.onChange(ok);
    settings.emit({ a: false });
    await Promise.resolve();
    expect(ok).toHaveBeenCalledWith({ a: false });
    expect(onError.mock.calls.map(([err]) => (err as Error).message)).toEqual(["sync", "async"]);
  });

  it("liefert Kopien und meldet abgemeldete Listener nicht mehr", () => {
    const settings = createServerSettings({ a: "x" }, () => undefined);
    const all = settings.api.all();
    all.a = "y";
    expect(settings.api.get("a")).toBe("x");
    expect(settings.api.get("toString")).toBeUndefined();
    const cb = vi.fn((values: Record<string, unknown>) => void (values.a = "z"));
    const off = settings.api.onChange(cb);
    settings.emit({ a: "neu" });
    expect(settings.api.all()).toEqual({ a: "neu" });
    off();
    settings.emit({ a: "später" });
    expect(cb).toHaveBeenCalledOnce();
  });
});
