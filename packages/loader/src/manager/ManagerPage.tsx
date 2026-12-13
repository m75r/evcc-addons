// Seite „Addons“ (#/addons): Sitzung, Installation und Liste der Addons
import type { AddonDto, PlatformDto, SessionReason } from "@evcc-addons/sdk/internal";
import { t, type MessageKey } from "../i18n.js";
import { AddonCard } from "./AddonCard.js";
import { CatalogModal } from "./CatalogModal.js";
import { LoginForm } from "./LoginForm.js";
import { NewButton } from "./NewButton.js";
import { PlatformModal } from "./PlatformModal.js";
import { PlatformVersion } from "./PlatformVersion.js";
import { useLoadable, type Loadable } from "./useLoadable.js";
import { useManagerView, type ManagerPageProps, type ManagerView } from "./useManagerView.js";

export type { ManagerPageProps } from "./useManagerView.js";

/** Props der Teilkomponenten: Seiten-Props und gemeinsamer Zustand */
interface ViewProps {
  page: ManagerPageProps;
  view: ManagerView;
}

export function ManagerPage(props: ManagerPageProps) {
  const view = useManagerView(props);
  const addons = useLoadable(async () => {
    await props.whenLoaded;
    return props.client.listAddons();
  }, []);
  return (
    <div data-testid="addons-manager">
      <ManagerHeader page={props} view={view} />
      <ManagerModals page={props} view={view} />
      <SessionNotice page={props} reason={view.reason} />
      <AddonList list={addons} page={props} view={view} />
    </div>
  );
}

/** Kopf mit Titel, Untertitel und Fehlern des Loaders */
function ManagerHeader({ page, view }: ViewProps) {
  return (
    <>
      <PageHeader page={page} view={view} />
      <p class="text-muted mb-4" data-testid="addons-subtitle">
        {t("addons.subtitle", page.locale)}
      </p>
      {page.coreErrors.map((message) => (
        <div class="alert alert-danger" key={message}>
          {t("core.error", page.locale)} {message}
        </div>
      ))}
    </>
  );
}

/** „Marketplace“ und Plattform-Dialog, beide nur mit Admin-Sitzung */
function ManagerModals({ page, view }: ViewProps) {
  const { locale, client, reload } = page;
  const shared = { locale, client, reload, onUnauthorized: view.onUnauthorized };
  return (
    <>
      {view.catalog.open && (
        <CatalogModal {...shared} onClose={() => view.catalog.setOpen(false)} />
      )}
      {view.platformModal.open && (
        <PlatformModal
          {...shared}
          platform={view.platform.platform}
          checking={view.platform.checking}
          onRefresh={view.platform.refresh}
          onClose={() => view.platformModal.setOpen(false)}
        />
      )}
    </>
  );
}

/** Login-Formular bzw. Hinweis, warum nicht verwaltet werden kann */
function SessionNotice({ page, reason }: { page: ManagerPageProps; reason: SessionReason | null }) {
  if (!reason) return null;
  if (reason === "login-required") {
    return (
      <LoginForm locale={page.locale} login={(pw) => page.client.login(pw)} reload={page.reload} />
    );
  }
  return (
    <div class="alert alert-warning" data-testid="addons-session-hint">
      {t(`session.${reason}` as MessageKey, page.locale)}
    </div>
  );
}

/** Badge nur nach erfolgreicher Prüfung mit neuerer Version */
function updateAvailable(platform: Loadable<PlatformDto | null>): boolean {
  return platform.kind === "ready" && platform.value?.updateAvailable === true;
}

/** „Marketplace“ nur mit Admin-Login */
function PageHeader({ page, view }: ViewProps) {
  return (
    <header class="d-flex justify-content-between align-items-center gap-3 py-3 py-md-4">
      <PageTitle page={page} view={view} />
      {view.canManage && (
        <NewButton
          label={t("manager.marketplace", page.locale)}
          testId="addons-new"
          open={view.catalog.open}
          onClick={() => view.catalog.setOpen(true)}
        />
      )}
    </header>
  );
}

/** Titel mit Version; Versions-Button und Badge nur mit Admin-Login */
function PageTitle({ page, view }: ViewProps) {
  const { locale, version } = page;
  return (
    <div class="title position-relative flex-grow-1 min-w-0 mb-1">
      <h1 class="mb-0 pt-1 text-truncate">
        {t("addons.title", locale)}
        {version && (
          <PlatformVersion
            locale={locale}
            version={version}
            canManage={view.canManage}
            updateAvailable={updateAvailable(view.platform.platform)}
            onOpen={() => view.platformModal.setOpen(true)}
          />
        )}
      </h1>
    </div>
  );
}

function AddonList({ list, page, view }: ViewProps & { list: Loadable<AddonDto[]> }) {
  if (list.kind !== "ready" || list.value.length === 0) {
    return <AddonListState list={list} locale={page.locale} />;
  }
  const { canManage, reason, actions } = view;
  const shared = { locale: page.locale, canManage, reason, actions };
  return (
    <section>
      <h2 class="h6 text-uppercase text-muted fw-normal mb-3">
        {t("manager.installed", page.locale)}
      </h2>
      {list.value.map((addon) => (
        <AddonCard key={addon.id} addon={addon} dialogs={page.dialogs.list(addon.id)} {...shared} />
      ))}
    </section>
  );
}

/** Laden, Fehler oder keine Addons */
function AddonListState({ list, locale }: { list: Loadable<AddonDto[]>; locale: string }) {
  if (list.kind === "loading") return <p class="text-muted">{t("manager.loading", locale)}</p>;
  if (list.kind === "error") {
    return (
      <div class="alert alert-danger" data-testid="addons-load-error">
        {t("manager.loadError", locale, { message: list.message })}
      </div>
    );
  }
  return (
    <p class="text-muted" data-testid="addons-empty">
      {t("addons.empty", locale)}
    </p>
  );
}
