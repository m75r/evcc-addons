// Modal „Einstellungen <Name>“ eines Addons
import type { SettingValue, SettingValues } from "@evcc-addons/sdk";
import type { AddonDto, SessionReason } from "@evcc-addons/sdk/internal";
import { useState } from "preact/hooks";
import { ApiError } from "../addons-client.js";
import { localize, t, type MessageKey } from "../i18n.js";
import { errorText, isUnauthorized } from "./errors.js";
import { Modal } from "./Modal.js";
import { SettingField } from "./SettingField.js";

export interface SettingsModalProps {
  addon: AddonDto;
  values: SettingValues;
  locale: string;
  canManage: boolean;
  reason: SessionReason | null;
  /** Speichert; bei Erfolg schließt der Aufrufer das Modal */
  save: (values: SettingValues) => Promise<void>;
  onClose: () => void;
  onUnauthorized: () => void;
}

/** Speichern mit Fehleranzeige; bei 401 schließt das Modal und das Login-Formular erscheint */
function useSaveSettings(props: SettingsModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (draft: SettingValues) => {
    setBusy(true);
    setError(null);
    try {
      await props.save(draft);
    } catch (err) {
      setBusy(false);
      if (!isUnauthorized(err)) return setError(saveErrorText(err, props.locale));
      props.onClose();
      props.onUnauthorized();
    }
  };
  return { busy, error, submit };
}

function saveErrorText(err: unknown, locale: string): string {
  if (err instanceof ApiError && err.code === "too-large") {
    return t("manager.settings.tooLarge", locale);
  }
  return t("manager.settings.error", locale, { message: errorText(err, locale) });
}

/** Entwurf der Werte, Speichern und Schließen (nicht während des Speicherns) */
function useSettingsForm(props: SettingsModalProps) {
  const [draft, setDraft] = useState<SettingValues>(() => ({ ...props.values }));
  const { busy, error, submit } = useSaveSettings(props);
  return {
    draft,
    busy,
    error,
    onChange: (key: string, value: SettingValue) => setDraft((prev) => ({ ...prev, [key]: value })),
    save: () => void submit(draft),
    close: () => void (!busy && props.onClose()),
  };
}

function settingsModalAttrs(addon: AddonDto, locale: string) {
  return {
    title: t("manager.settings.title", locale, { name: localize(addon.name, locale) }),
    titleId: `addon-settings-title-${addon.id}`,
    testId: "addon-settings-modal",
    closeTestId: "addon-settings-close",
    closeLabel: t("manager.settings.close", locale),
  };
}

export function SettingsModal(props: SettingsModalProps) {
  const form = useSettingsForm(props);
  return (
    <Modal {...settingsModalAttrs(props.addon, props.locale)} onClose={form.close}>
      <SettingsFields
        {...props}
        draft={form.draft}
        disabled={!props.canManage || form.busy}
        onChange={form.onChange}
      />
      <SettingsFooter
        {...props}
        busy={form.busy}
        error={form.error}
        onSave={form.save}
        onCancel={form.close}
      />
    </Modal>
  );
}

interface FieldsProps extends SettingsModalProps {
  draft: SettingValues;
  disabled: boolean;
  onChange: (key: string, value: SettingValue) => void;
}

function SettingsFields({ addon, locale, draft, disabled, onChange }: FieldsProps) {
  return (
    <>
      {addon.settings.map((def) => (
        <SettingField
          key={def.key}
          addonId={addon.id}
          def={def}
          value={draft[def.key]}
          disabled={disabled}
          locale={locale}
          onChange={(value) => onChange(def.key, value)}
        />
      ))}
    </>
  );
}

interface FooterProps extends SettingsModalProps {
  busy: boolean;
  error: string | null;
  onSave: () => void;
  onCancel: () => void;
}

function SettingsFooter(props: FooterProps) {
  const { locale, canManage, error } = props;
  return (
    <>
      {!canManage && (
        <p class="text-muted small" data-testid="addon-settings-readonly">
          {readonlyText(props.reason, locale)}
        </p>
      )}
      {error && (
        <div class="text-danger small mb-3" data-testid="addon-settings-error">
          ⚠ {error}
        </div>
      )}
      <FooterButtons {...props} />
    </>
  );
}

function FooterButtons({ locale, canManage, busy, onSave, onCancel }: FooterProps) {
  return (
    <div class="d-flex justify-content-end gap-2">
      <button
        type="button"
        class="btn btn-link text-muted"
        data-testid="addon-settings-cancel"
        disabled={busy}
        onClick={onCancel}
      >
        {t(canManage ? "manager.settings.cancel" : "manager.settings.close", locale)}
      </button>
      {canManage && <SaveButton locale={locale} busy={busy} onClick={onSave} />}
    </div>
  );
}

interface SaveButtonProps {
  locale: string;
  busy: boolean;
  onClick: () => void;
}

function SaveButton({ locale, busy, onClick }: SaveButtonProps) {
  return (
    <button
      type="button"
      class="btn btn-primary"
      data-testid="addon-settings-save"
      disabled={busy}
      onClick={onClick}
    >
      {t(busy ? "manager.settings.saving" : "manager.settings.save", locale)}
    </button>
  );
}

/** Ohne Login der Hinweis zum Anmelden, sonst der passende Sitzungshinweis */
function readonlyText(reason: SessionReason | null, locale: string): string {
  if (reason === null || reason === "login-required") return t("manager.settings.readonly", locale);
  return t(`session.${reason}` as MessageKey, locale);
}
