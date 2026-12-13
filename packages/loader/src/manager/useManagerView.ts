// Zustand der Seite „Addons“: Sitzung, Update-Prüfung, Aktionen und offene Modals
import type { AddonDto, PlatformDto, SessionDto, SessionReason } from "@evcc-addons/sdk/internal";
import { useCallback, useEffect, useState } from "preact/hooks";
import type { ManagerClient } from "../addons-client.js";
import type { AddonActions } from "./AddonCard.js";
import type { ManagerDialogRegistry } from "./dialogs.js";
import { isUnauthorized } from "./errors.js";
import { useLoadable, type Loadable } from "./useLoadable.js";

export interface ManagerPageProps {
  locale: string;
  coreErrors: readonly string[];
  client: ManagerClient;
  /** Wartet, bis die Addons gestartet sind und ihren Status gemeldet haben */
  whenLoaded: Promise<void>;
  reload: () => void;
  confirm: (message: string) => boolean;
  /** Gespeicherte Einstellungen an die laufenden Addons weitergeben */
  onSettingsSaved: (addon: AddonDto) => void;
  /** Laufende Version von evcc-addons, null wenn unbekannt */
  version: string | null;
  /** Dialoge der Addons (api.addManagerDialog) */
  dialogs: ManagerDialogRegistry;
}

/** Sitzung beim Betreten der Seite und beim Sichtbarwerden des Tabs neu laden */
function useSession(client: ManagerClient): [Loadable<SessionDto>, () => void] {
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration((n) => n + 1), []);
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);
  return [useLoadable(() => client.getSession(), [generation]), refresh];
}

export interface PlatformState {
  platform: Loadable<PlatformDto | null>;
  /** Erstes Laden oder „Jetzt prüfen“ läuft */
  checking: boolean;
  refresh: () => void;
}

/** Update-Prüfung nur mit Admin-Sitzung; 401 führt zum Login-Formular */
function usePlatform(
  client: ManagerClient,
  canManage: boolean,
  onUnauthorized: () => void,
): PlatformState {
  const [generation, setGeneration] = useState(0);
  const [settled, setSettled] = useState(-1);
  const platform = useLoadable(() => {
    if (!canManage) return Promise.resolve(null);
    const done = () => setSettled((last) => Math.max(last, generation));
    return client.getPlatform(generation > 0).finally(done);
  }, [canManage, generation]);
  const unauthorized = platform.kind === "error" && isUnauthorized(platform.error);
  useEffect(() => void (unauthorized && onUnauthorized()), [unauthorized]);
  const refresh = useCallback(() => setGeneration((n) => n + 1), []);
  return { platform, checking: canManage && settled < generation, refresh };
}

interface ManagerSession {
  canManage: boolean;
  reason: SessionReason | null;
  /** Nach 401 erzwingt die Seite das Login-Formular */
  onUnauthorized: () => void;
}

function useManagerSession(client: ManagerClient): ManagerSession {
  const [session] = useSession(client);
  const [forceLogin, setForceLogin] = useState(false);
  const ready = session.kind === "ready" ? session.value : null;
  return {
    canManage: !forceLogin && ready !== null && ready.canManage,
    reason: forceLogin ? "login-required" : (ready?.reason ?? null),
    onUnauthorized: () => setForceLogin(true),
  };
}

function addonActions(props: ManagerPageProps, onUnauthorized: () => void): AddonActions {
  const { client } = props;
  return {
    setEnabled: (id, enabled) => client.setAddonEnabled(id, enabled),
    uninstall: (id) => client.uninstallAddon(id),
    saveSettings: (id, values) => client.saveAddonSettings(id, values),
    onSettingsSaved: (addon) => props.onSettingsSaved(addon),
    confirm: (message) => props.confirm(message),
    reload: () => props.reload(),
    onUnauthorized,
  };
}

export interface ModalToggle {
  /** Nur mit Admin-Sitzung offen */
  open: boolean;
  setOpen: (open: boolean) => void;
}

export interface ManagerView extends ManagerSession {
  platform: PlatformState;
  actions: AddonActions;
  catalog: ModalToggle;
  platformModal: ModalToggle;
}

export function useManagerView(props: ManagerPageProps): ManagerView {
  const session = useManagerSession(props.client);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [platformOpen, setPlatformOpen] = useState(false);
  return {
    ...session,
    platform: usePlatform(props.client, session.canManage, session.onUnauthorized),
    actions: addonActions(props, session.onUnauthorized),
    catalog: { open: session.canManage && catalogOpen, setOpen: setCatalogOpen },
    platformModal: { open: session.canManage && platformOpen, setOpen: setPlatformOpen },
  };
}
