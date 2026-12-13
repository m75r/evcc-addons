// Einstellungen eines Server-Teils (`server.settings`) mit Benachrichtigung bei Änderungen (Proxy, Harness)
import type { SettingValues } from "../index.js";
import type { ServerSettings } from "../server.js";

export interface ServerSettingsInstance {
  api: ServerSettings;
  /** Übernimmt neue Werte und ruft alle Listener von `onChange` auf */
  emit: (values: SettingValues) => void;
}

type Listener = (values: SettingValues) => void;

/** `onListenerError` erhält Fehler einzelner Listener (auch abgelehnte Promises) */
export function createServerSettings(
  initial: SettingValues,
  onListenerError: (err: unknown) => void,
): ServerSettingsInstance {
  let values: SettingValues = { ...initial };
  const listeners = new Set<Listener>();
  const api: ServerSettings = {
    get: (key) => (Object.hasOwn(values, key) ? values[key] : undefined),
    all: () => ({ ...values }),
    onChange: (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
  const emit = (next: SettingValues) => {
    values = { ...next };
    for (const cb of [...listeners]) notify(cb, values, onListenerError);
  };
  return { api, emit };
}

/** Ein fehlerhafter Listener (auch async) betrifft weder andere Listener noch den Aufrufer */
function notify(cb: Listener, values: SettingValues, fail: (err: unknown) => void): void {
  try {
    const result: unknown = cb({ ...values });
    if (result instanceof Promise) result.catch(fail);
  } catch (err) {
    fail(err);
  }
}
