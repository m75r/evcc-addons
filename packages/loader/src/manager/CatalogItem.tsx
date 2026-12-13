// Eintrag im Modal „Addon hinzufügen“: Name, Version, Beschreibung, Zustand und Installations-Button
import type { CatalogEntryDto } from "@evcc-addons/sdk/internal";
import { localize, t, type MessageKey } from "../i18n.js";
import type { InstallFeedback } from "./InstallForm.js";

export interface CatalogItemProps {
  entry: CatalogEntryDto;
  locale: string;
  /** Alle Installations-Buttons gesperrt (Installation oder Upload läuft) */
  disabled: boolean;
  /** Dieser Eintrag wird gerade installiert */
  busy: boolean;
  feedback: InstallFeedback | undefined;
  onInstall: () => void;
}

export function CatalogItem(props: CatalogItemProps) {
  const { entry, locale, feedback } = props;
  return (
    <div class="evcc-addons-catalog-entry" data-testid={`catalog-entry-${entry.id}`}>
      <ItemHeader entry={entry} locale={locale} />
      <div class="text-muted small">{localize(entry.description, locale)}</div>
      <ItemAction {...props} />
      {feedback && (
        <div
          class={`small mt-2 ${feedback.kind === "success" ? "text-success" : "text-danger"}`}
          data-testid={`catalog-${feedback.kind}`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
}

function ItemHeader({ entry, locale }: { entry: CatalogEntryDto; locale: string }) {
  return (
    <div class="d-flex justify-content-between align-items-baseline gap-2">
      <strong>{localize(entry.name, locale)}</strong>
      <span class="text-muted small text-nowrap">v{entry.version}</span>
    </div>
  );
}

/** Zustand links, Button rechts */
function ItemAction(props: CatalogItemProps) {
  const status = statusLine(props.entry, props.locale);
  return (
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-2">
      {status && (
        <span class="small text-muted" data-testid="catalog-status">
          {status}
        </span>
      )}
      {actionButton(props)}
    </div>
  );
}

/** Zustand links unten; bei `available` keiner */
function statusLine(entry: CatalogEntryDto, locale: string): string | null {
  switch (entry.status) {
    case "installed":
      return t("catalog.installed", locale);
    case "update":
    case "newer-installed":
      return t("catalog.installedVersion", locale, { version: entry.installedVersion ?? "" });
    case "incompatible":
      return t("catalog.incompatible", locale);
    default:
      return null;
  }
}

const ACTIONS: Partial<Record<CatalogEntryDto["status"], { label: MessageKey; style: string }>> = {
  available: { label: "catalog.install", style: "btn-primary" },
  update: { label: "catalog.update", style: "btn-primary" },
  installed: { label: "catalog.reinstall", style: "btn-outline-secondary" },
};

/** Button rechts unten nach Zustand; `newer-installed` und `incompatible` haben keinen */
function actionButton({ entry, locale, disabled, busy, onInstall }: CatalogItemProps) {
  const action = ACTIONS[entry.status];
  if (!action) return null;
  return (
    <button
      type="button"
      class={`btn btn-sm ${action.style} ms-auto`}
      data-testid="catalog-action"
      disabled={disabled}
      onClick={onInstall}
    >
      {t(busy ? "manager.install.uploading" : action.label, locale)}
    </button>
  );
}
