// Karte eines installierten Addons: Name, Version, Beschreibung, Startfehler, Aktionen
import type { SettingValues } from "@evcc-addons/sdk";
import type { AddonDto, SessionReason } from "@evcc-addons/sdk/internal";
import { useState } from "preact/hooks";
import { localize, t } from "../i18n.js";
import { ADJUST_ICON } from "../icons.js";
import { AddonDialog } from "./AddonDialog.js";
import type { ManagerDialogEntry } from "./dialogs.js";
import { SettingsModal } from "./SettingsModal.js";
import { useAction } from "./useAction.js";

export interface AddonActions {
  setEnabled: (id: string, enabled: boolean) => Promise<unknown>;
  uninstall: (id: string) => Promise<void>;
  saveSettings: (id: string, values: SettingValues) => Promise<AddonDto>;
  /** Erhält das vom Proxy zurückgegebene DTO nach dem Speichern */
  onSettingsSaved: (addon: AddonDto) => void;
  confirm: (message: string) => boolean;
  reload: () => void;
  onUnauthorized: () => void;
}

export interface AddonCardProps {
  addon: AddonDto;
  locale: string;
  canManage: boolean;
  reason: SessionReason | null;
  actions: AddonActions;
  /** Dialoge aus api.addManagerDialog, nur bei aktivem Addon sichtbar */
  dialogs: ManagerDialogEntry[];
}

/** Aktuelle Werte und Modal; Speichern ohne Neuladen, Fehler behandelt das Modal */
function useSettingsModal(addon: AddonDto, actions: AddonActions) {
  const [values, setValues] = useState<SettingValues>(addon.settingValues);
  const [open, setOpen] = useState(false);
  const save = (draft: SettingValues): Promise<void> =>
    actions.saveSettings(addon.id, draft).then((saved) => {
      setValues(saved.settingValues);
      actions.onSettingsSaved(saved);
      setOpen(false);
    });
  return { values, open, setOpen, save };
}

type RunAction = ReturnType<typeof useAction>["run"];

/** Zustand einer Karte: laufende Aktion, Einstellungen und offener Addon-Dialog */
interface CardState {
  busy: boolean;
  error: string | null;
  toggle: (enabled: boolean) => void;
  uninstall: () => void;
  settings: ReturnType<typeof useSettingsModal>;
  openDialog: number | null;
  setOpenDialog: (index: number | null) => void;
}

function useCard(props: AddonCardProps): CardState {
  const { addon, actions } = props;
  const { busy, error, run } = useAction(actions, props.locale);
  const settings = useSettingsModal(addon, actions);
  const [openDialog, setOpenDialog] = useState<number | null>(null);
  return {
    busy,
    error,
    toggle: (enabled) => void run(() => actions.setEnabled(addon.id, enabled)),
    uninstall: () => confirmUninstall(props, run),
    settings,
    openDialog,
    setOpenDialog,
  };
}

/** Deinstallieren nach Rückfrage */
function confirmUninstall({ addon, locale, actions }: AddonCardProps, run: RunAction): void {
  const name = localize(addon.name, locale);
  if (actions.confirm(uninstallMessage(addon, name, locale))) {
    void run(() => actions.uninstall(addon.id));
  }
}

interface CardProps extends AddonCardProps {
  card: CardState;
}

export function AddonCard(props: AddonCardProps) {
  const card = useCard(props);
  const { addon, locale } = props;
  return (
    <div class="round-box mb-3" data-testid={`addon-card-${addon.id}`}>
      <CardHeader {...props} card={card} />
      <CardMessages addon={addon} locale={locale} actionError={card.error} />
      {props.canManage && (
        <UninstallButton locale={locale} busy={card.busy} onClick={card.uninstall} />
      )}
      {card.settings.open && <CardSettings {...props} card={card} />}
      <CardDialog {...props} card={card} />
    </div>
  );
}

/** Rückfrage beim Deinstallieren, mit Hinweis auf gespeicherte Daten */
function uninstallMessage(addon: AddonDto, name: string, locale: string): string {
  const question = t("manager.uninstall.confirm", locale, { name });
  return addon.hasData ? `${question} ${t("manager.uninstall.confirmData", locale)}` : question;
}

interface UninstallButtonProps {
  locale: string;
  busy: boolean;
  onClick: () => void;
}

function UninstallButton({ locale, busy, onClick }: UninstallButtonProps) {
  return (
    <div class="d-flex justify-content-end mt-2">
      <button
        type="button"
        class="btn btn-sm btn-outline-danger"
        data-testid="addon-uninstall"
        disabled={busy}
        onClick={onClick}
      >
        {t("manager.uninstall", locale)}
      </button>
    </div>
  );
}

function CardSettings({ card, ...props }: CardProps) {
  return (
    <SettingsModal
      {...props}
      values={card.settings.values}
      save={card.settings.save}
      onClose={() => card.settings.setOpen(false)}
      onUnauthorized={props.actions.onUnauthorized}
    />
  );
}

/** Geöffneter Dialog aus api.addManagerDialog */
function CardDialog({ addon, locale, canManage, actions, dialogs, card }: CardProps) {
  const index = card.openDialog;
  if (index === null || !dialogs[index]) return null;
  return (
    <AddonDialog
      addonId={addon.id}
      index={index}
      entry={dialogs[index]}
      locale={locale}
      canManage={canManage}
      confirm={actions.confirm}
      onUnauthorized={actions.onUnauthorized}
      onClose={() => card.setOpenDialog(null)}
    />
  );
}

function CardHeader(props: CardProps) {
  return (
    <div class="d-flex align-items-start justify-content-between gap-3">
      <CardTitle addon={props.addon} locale={props.locale} />
      <CardActions {...props} />
    </div>
  );
}

function CardTitle({ addon, locale }: { addon: AddonDto; locale: string }) {
  return (
    <div class="flex-grow-1 min-w-0">
      <div class="d-flex align-items-baseline gap-2 min-w-0">
        <strong class="text-truncate">{localize(addon.name, locale)}</strong>
        <span class="text-muted small text-nowrap" data-testid="addon-version">
          v{addon.version}
        </span>
      </div>
      {addon.description && (
        <div class="text-muted small">{localize(addon.description, locale)}</div>
      )}
    </div>
  );
}

/** Rechts in der Kopfzeile: Dialoge, ⚙ und Schalter */
function CardActions(props: CardProps) {
  const { addon, locale, card } = props;
  return (
    <>
      {addon.enabled && <DialogButtons {...props} />}
      {addon.settings.length > 0 && (
        <SettingsButton locale={locale} onClick={() => card.settings.setOpen(true)} />
      )}
      <EnabledSwitch {...props} />
    </>
  );
}

function EnabledSwitch({ addon, locale, canManage, card }: CardProps) {
  return (
    <div class="form-check form-switch m-0 pt-1">
      <input
        class="form-check-input"
        type="checkbox"
        role="switch"
        data-testid="addon-toggle"
        checked={addon.enabled}
        disabled={!canManage || card.busy}
        aria-label={t("manager.enabled", locale)}
        onChange={(e) => card.toggle(e.currentTarget.checked)}
      />
    </div>
  );
}

/** Ein Icon-Button je Dialog des Addons, links neben ⚙ */
function DialogButtons({ dialogs, locale, card }: CardProps) {
  return (
    <>
      {dialogs.map((entry, index) => (
        <DialogButton
          key={index}
          entry={entry}
          index={index}
          locale={locale}
          open={card.openDialog === index}
          onOpen={() => card.setOpenDialog(index)}
        />
      ))}
    </>
  );
}

interface DialogButtonProps {
  entry: ManagerDialogEntry;
  index: number;
  locale: string;
  open: boolean;
  onOpen: () => void;
}

function DialogButton({ entry, index, locale, open, onOpen }: DialogButtonProps) {
  const label = localize(entry.def.label, locale);
  return (
    <button
      type="button"
      class="btn btn-sm btn-outline-secondary border-0 p-2 evcc-gray evcc-addons-settings-btn"
      data-testid={`addon-dialog-${index}`}
      aria-label={label}
      aria-expanded={open}
      title={label}
      onClick={onOpen}
      dangerouslySetInnerHTML={{ __html: entry.def.icon }}
    />
  );
}

/** Icon-Button wie evcc Loadpoints/SettingsButton (shopicon „adjust“) */
function SettingsButton({ locale, onClick }: { locale: string; onClick: () => void }) {
  return (
    <button
      type="button"
      class="btn btn-sm btn-outline-secondary border-0 p-2 evcc-gray evcc-addons-settings-btn"
      data-testid="addon-settings"
      aria-label={t("manager.settings", locale)}
      title={t("manager.settings", locale)}
      onClick={onClick}
      dangerouslySetInnerHTML={{ __html: ADJUST_ICON }}
    />
  );
}

interface CardMessagesProps {
  addon: AddonDto;
  locale: string;
  actionError: string | null;
}

function CardMessages({ addon, locale, actionError }: CardMessagesProps) {
  return (
    <>
      {addon.error && (
        <div class="text-danger small mt-2" data-testid="addon-error">
          ⚠ {t("manager.startError", locale, { message: addon.error })}
        </div>
      )}
      {actionError && (
        <div class="text-danger small mt-2" data-testid="addon-action-error">
          {actionError}
        </div>
      )}
    </>
  );
}
