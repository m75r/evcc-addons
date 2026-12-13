// Modal „Addon hinzufügen“: Katalog mit Installations-Buttons, Upload einer ZIP über [⇪]
import type { CatalogEntryDto } from "@evcc-addons/sdk/internal";
import { useState } from "preact/hooks";
import type { ManagerClient } from "../addons-client.js";
import { localize, t } from "../i18n.js";
import { UPLOAD_ICON } from "../icons.js";
import { CatalogItem } from "./CatalogItem.js";
import { errorText, isUnauthorized } from "./errors.js";
import { InstallForm, RELOAD_DELAY_MS, successText, type InstallFeedback } from "./InstallForm.js";
import { Modal } from "./Modal.js";
import { useLoadable, type Loadable } from "./useLoadable.js";

export interface CatalogModalProps {
  locale: string;
  client: ManagerClient;
  reload: () => void;
  onUnauthorized: () => void;
  onClose: () => void;
}

/** Modal schließen und das Login-Formular der Seite zeigen (nach 401) */
function closeForLogin(props: CatalogModalProps): void {
  props.onClose();
  props.onUnauthorized();
}

/** Installation eines Eintrags; nach Erfolg bleibt busyId bis zum Neuladen gesetzt */
function useCatalogInstall(props: CatalogModalProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, InstallFeedback>>({});
  const install = async (id: string) => {
    setBusyId(id);
    setFeedback({});
    try {
      const result = await props.client.installFromCatalog(id);
      setFeedback({ [id]: { kind: "success", text: successText(result, props.locale) } });
      setTimeout(props.reload, RELOAD_DELAY_MS);
    } catch (err) {
      setBusyId(null);
      if (isUnauthorized(err)) return closeForLogin(props);
      setFeedback({ [id]: { kind: "error", text: errorText(err, props.locale) } });
    }
  };
  return { busyId, feedback, install };
}

/** Katalog, laufende Installation und eingeblendeter Upload */
interface CatalogState {
  catalog: Loadable<CatalogEntryDto[]>;
  busyId: string | null;
  feedback: Record<string, InstallFeedback>;
  install: (id: string) => void;
  uploadOpen: boolean;
  toggleUpload: () => void;
  uploadBusy: boolean;
  setUploadBusy: (busy: boolean) => void;
  /** Schließen nur, solange nichts installiert wird */
  close: () => void;
}

function useCatalogState(props: CatalogModalProps): CatalogState {
  const catalog = useLoadable(() => props.client.listCatalog(), []);
  const { busyId, feedback, install } = useCatalogInstall(props);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  return {
    catalog,
    busyId,
    feedback,
    install: (id) => void install(id),
    uploadOpen,
    toggleUpload: () => setUploadOpen((open) => !open),
    uploadBusy,
    setUploadBusy,
    close: () => void (busyId === null && !uploadBusy && props.onClose()),
  };
}

interface CatalogPartProps {
  locale: string;
  state: CatalogState;
}

export function CatalogModal(props: CatalogModalProps) {
  const { locale } = props;
  const state = useCatalogState(props);
  return (
    <Modal
      title={t("catalog.title", locale)}
      titleId="addons-catalog-title"
      testId="catalog-modal"
      closeTestId="catalog-close"
      closeLabel={t("manager.settings.close", locale)}
      size="lg"
      onClose={state.close}
      headerActions={<UploadToggle locale={locale} state={state} />}
    >
      {state.uploadOpen && <CatalogUpload {...props} state={state} />}
      <CatalogList locale={locale} state={state} />
    </Modal>
  );
}

/** Icon-Button [⇪] im Kopf; hervorgehoben, solange der Upload eingeblendet ist, gesperrt während des Uploads */
function UploadToggle({ locale, state }: CatalogPartProps) {
  const label = t("manager.install.title", locale);
  return (
    <button
      type="button"
      class="btn btn-sm border-0 p-2 evcc-gray evcc-addons-icon-btn"
      data-testid="catalog-upload"
      aria-pressed={state.uploadOpen}
      aria-label={label}
      title={label}
      disabled={state.uploadBusy}
      onClick={state.toggleUpload}
      dangerouslySetInnerHTML={{ __html: UPLOAD_ICON }}
    />
  );
}

/** „Aus Datei installieren“; gesperrt, solange eine Katalog-Installation läuft */
function CatalogUpload({ state, ...props }: CatalogModalProps & { state: CatalogState }) {
  return (
    <InstallForm
      locale={props.locale}
      install={(file) => props.client.installAddon(file)}
      reload={props.reload}
      onUnauthorized={() => closeForLogin(props)}
      onBusyChange={state.setUploadBusy}
      disabled={state.busyId !== null}
    />
  );
}

function CatalogList({ locale, state }: CatalogPartProps) {
  const { catalog } = state;
  if (catalog.kind === "ready" && catalog.value.length > 0) {
    return <CatalogEntries entries={catalog.value} locale={locale} state={state} />;
  }
  return <CatalogListState catalog={catalog} locale={locale} />;
}

/** Laden, Fehler oder leerer Katalog */
interface CatalogListStateProps {
  catalog: Loadable<CatalogEntryDto[]>;
  locale: string;
}

function CatalogListState({ catalog, locale }: CatalogListStateProps) {
  if (catalog.kind === "loading") return <CatalogHint locale={locale} kind="loading" />;
  if (catalog.kind === "error") {
    return <CatalogHint locale={locale} kind="load-error" message={catalog.message} />;
  }
  return <CatalogHint locale={locale} kind="empty" />;
}

interface CatalogEntriesProps extends CatalogPartProps {
  entries: CatalogEntryDto[];
}

function CatalogEntries({ entries, locale, state }: CatalogEntriesProps) {
  const disabled = state.busyId !== null || state.uploadBusy;
  return (
    <>
      {sortByName(entries, locale).map((entry) => (
        <CatalogItem
          key={entry.id}
          entry={entry}
          locale={locale}
          disabled={disabled}
          busy={state.busyId === entry.id}
          feedback={state.feedback[entry.id]}
          onInstall={() => state.install(entry.id)}
        />
      ))}
    </>
  );
}

function sortByName(entries: CatalogEntryDto[], locale: string): CatalogEntryDto[] {
  const name = (entry: CatalogEntryDto) => localize(entry.name, locale);
  return [...entries].sort((a, b) => name(a).localeCompare(name(b), locale));
}

interface CatalogHintProps {
  locale: string;
  kind: "loading" | "load-error" | "empty";
  message?: string;
}

function CatalogHint({ locale, kind, message = "" }: CatalogHintProps) {
  if (kind === "load-error") {
    return (
      <div class="alert alert-danger mb-0" data-testid="catalog-load-error">
        {t("catalog.loadError", locale, { message })}
      </div>
    );
  }
  const key = kind === "loading" ? "catalog.loading" : "catalog.empty";
  return (
    <p class="text-muted mb-0" data-testid={`catalog-${kind}`}>
      {t(key, locale)}
    </p>
  );
}
