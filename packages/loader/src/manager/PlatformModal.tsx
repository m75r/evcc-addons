// Popup „evcc-addons aktualisieren“: installierte und verfügbare Version, Prüfung, Installation über den
// Root-Updater mit Fortschritt oder der manuelle Weg
import { debAssetName, type PlatformDto } from "@evcc-addons/sdk/internal";
import type { ComponentChildren } from "preact";
import { ApiError, type ManagerClient } from "../addons-client.js";
import { t, type MessageKey } from "../i18n.js";
import { errorText } from "./errors.js";
import { Modal } from "./Modal.js";
import type { Loadable } from "./useLoadable.js";
import { isUpdateBusy, usePlatformUpdate, type UpdatePhase } from "./usePlatformUpdate.js";

export interface PlatformModalProps {
  locale: string;
  /** null, solange keine Admin-Sitzung besteht */
  platform: Loadable<PlatformDto | null>;
  /** Erstes Laden oder „Jetzt prüfen“ läuft */
  checking: boolean;
  onRefresh: () => void;
  onClose: () => void;
  client: ManagerClient;
  reload: () => void;
  onUnauthorized: () => void;
}

type Latest = NonNullable<PlatformDto["latest"]>;

/** Neuere Version, die der Root-Updater installieren kann, sonst null */
function installableRelease(platform: Loadable<PlatformDto | null>): Latest | null {
  if (platform.kind !== "ready" || platform.value === null) return null;
  const { canInstall, updateAvailable, latest } = platform.value;
  return canInstall && updateAvailable && latest?.downloadUrl ? latest : null;
}

/** Installierbares Release und der Zustand seiner Installation */
function useModalUpdate(props: PlatformModalProps) {
  const target = installableRelease(props.platform);
  const update = usePlatformUpdate({
    client: props.client,
    reload: props.reload,
    target: target?.version ?? null,
    locale: props.locale,
    onUnauthorized: props.onUnauthorized,
  });
  return { target, update, busy: isUpdateBusy(update.phase) };
}

type ContentProps = PlatformModalProps & ReturnType<typeof useModalUpdate>;

export function PlatformModal(props: PlatformModalProps) {
  const { locale } = props;
  const state = useModalUpdate(props);
  return (
    <Modal
      title={t("platform.title", locale)}
      titleId="addons-platform-title"
      testId="platform-modal"
      closeTestId="platform-close"
      closeLabel={t("manager.settings.close", locale)}
      onClose={() => !state.busy && props.onClose()}
    >
      <PlatformContent {...props} {...state} />
    </Modal>
  );
}

function PlatformContent(props: ContentProps) {
  const { locale, target, update, busy } = props;
  return (
    <>
      <PlatformBody {...props} installable={target !== null} />
      <UpdateFeedback locale={locale} {...update} version={target?.version ?? ""} />
      <PlatformFooter
        locale={locale}
        checkDisabled={props.checking || busy}
        update={target && { disabled: busy, onClick: update.start }}
        onRefresh={props.onRefresh}
      />
    </>
  );
}

interface ButtonAction {
  disabled: boolean;
  onClick: () => void;
}

interface FooterProps {
  locale: string;
  checkDisabled: boolean;
  /** Button „Aktualisieren“ nur mit installierbarem Release */
  update: ButtonAction | null;
  onRefresh: () => void;
}

function PlatformFooter({ locale, checkDisabled, update, onRefresh }: FooterProps) {
  const check = { disabled: checkDisabled, onClick: onRefresh };
  return (
    <div class="d-flex justify-content-between gap-2 mt-3">
      <FooterButton action={check} testId="platform-check" style="btn-outline-secondary">
        {t("platform.check", locale)}
      </FooterButton>
      {update && (
        <FooterButton action={update} testId="platform-update" style="btn-primary">
          {t("platform.update", locale)}
        </FooterButton>
      )}
    </div>
  );
}

interface FooterButtonProps {
  action: ButtonAction;
  testId: string;
  /** Bootstrap-Klasse der Variante, z. B. `btn-primary` */
  style: string;
  children: string;
}

function FooterButton({ action, testId, style, children }: FooterButtonProps) {
  return (
    <button
      type="button"
      class={`btn ${style}`}
      data-testid={testId}
      disabled={action.disabled}
      onClick={action.onClick}
    >
      {children}
    </button>
  );
}

interface FeedbackProps {
  locale: string;
  phase: UpdatePhase;
  error: string | null;
  version: string;
}

/** Fortschritt mit Spinner während der Installation, danach ggf. Fehler mit Hinweis auf das Journal */
function UpdateFeedback({ locale, phase, error, version }: FeedbackProps) {
  if (isUpdateBusy(phase)) {
    return (
      <div class="d-flex align-items-center gap-2 mt-3" data-testid="platform-progress">
        <span class="spinner-border spinner-border-sm" aria-hidden="true" />
        <span role="status">{t(`platform.phase.${phase}` as MessageKey, locale, { version })}</span>
      </div>
    );
  }
  const text = failureText(phase, error, locale);
  if (text === null) return null;
  return (
    <div class="text-danger mt-3" data-testid="platform-failed">
      <div>{text}</div>
      <div class="small">{t("platform.journal", locale)}</div>
    </div>
  );
}

/** Meldung nach Fehlschlag bzw. Zeitüberschreitung, sonst null */
function failureText(phase: UpdatePhase, error: string | null, locale: string): string | null {
  if (phase === "timeout") return t("platform.timeout", locale);
  if (phase === "failed") return t("platform.failed", locale, { message: error ?? "" });
  return null;
}

interface BodyProps extends PlatformModalProps {
  installable: boolean;
}

function PlatformBody({ locale, platform, checking, installable }: BodyProps) {
  if (checking || platform.kind === "loading") {
    return (
      <p class="text-muted mb-0" data-testid="platform-checking">
        {t("platform.checking", locale)}
      </p>
    );
  }
  if (platform.kind === "error") return <CheckError locale={locale} error={platform.error} />;
  const info = platform.value;
  if (info === null) return null;
  if (info.checkError) {
    const { code, message } = info.checkError;
    return <CheckError locale={locale} error={new ApiError(502, code, message)} />;
  }
  return <PlatformState locale={locale} info={info} installable={installable} />;
}

function CheckError({ locale, error }: { locale: string; error: unknown }) {
  return (
    <div class="text-danger" data-testid="platform-check-error">
      {t("platform.checkError", locale, { message: errorText(error, locale) })}
    </div>
  );
}

interface StateProps {
  locale: string;
  info: PlatformDto;
  installable: boolean;
}

function PlatformState({ locale, info, installable }: StateProps) {
  if (!info.updateAvailable || !info.latest) {
    return (
      <p class="mb-0" data-testid="platform-up-to-date">
        {t("platform.upToDate", locale, { version: info.current })}
      </p>
    );
  }
  return (
    <>
      <PlatformVersions locale={locale} current={info.current} latest={info.latest} />
      <InstallHint locale={locale} latest={info.latest} installable={installable} />
    </>
  );
}

/** Mit Root-Updater der Hinweis auf den Neustart, sonst der manuelle Weg */
interface InstallHintProps {
  locale: string;
  latest: Latest;
  installable: boolean;
}

function InstallHint({ locale, latest, installable }: InstallHintProps) {
  if (!installable) return <ManualInstall locale={locale} latest={latest} />;
  return (
    <p class="mb-0" data-testid="platform-restart-hint">
      {t("platform.restartHint", locale)}
    </p>
  );
}

interface VersionsProps {
  locale: string;
  current: string;
  latest: Latest;
}

function PlatformVersions({ locale, current, latest }: VersionsProps) {
  return (
    <>
      <dl class="row mb-2">
        <VersionRow label={t("platform.installed", locale)} testId="platform-current">
          v{current}
        </VersionRow>
        <VersionRow label={t("platform.available", locale)}>
          <LatestVersion locale={locale} latest={latest} />
        </VersionRow>
      </dl>
      <p>
        <ExternalLink href={latest.notesUrl} testId="platform-notes">
          {t("platform.notes", locale)}
        </ExternalLink>
      </p>
    </>
  );
}

interface VersionRowProps {
  label: string;
  testId?: string;
  children: ComponentChildren;
}

function VersionRow({ label, testId, children }: VersionRowProps) {
  return (
    <>
      <dt class="col-4 fw-normal text-muted">{label}</dt>
      <dd class="col-8 mb-1" data-testid={testId}>
        {children}
      </dd>
    </>
  );
}

function LatestVersion({ locale, latest }: { locale: string; latest: Latest }) {
  const date = formatDate(latest.publishedAt, locale);
  return (
    <>
      <span data-testid="platform-latest">v{latest.version}</span>{" "}
      <span class="text-muted">({t("platform.published", locale, { date })})</span>
    </>
  );
}

function formatDate(iso: string, locale: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(locale);
}

/** Ohne downloadUrl liegt das Paket bei den Versionshinweisen (Link darüber) */
function ManualInstall({ locale, latest }: { locale: string; latest: Latest }) {
  return (
    <div data-testid="platform-manual">
      <p class="mb-2">{t("platform.manual", locale)}</p>
      {latest.downloadUrl && (
        <p class="mb-1">
          <ExternalLink href={latest.downloadUrl} testId="platform-download">
            {t("platform.download", locale)}
          </ExternalLink>{" "}
          {t("platform.manualCommand", locale)}
        </p>
      )}
      <code class="d-block user-select-all" data-testid="platform-command">
        sudo apt install ./{debAssetName(latest.version)}
      </code>
    </div>
  );
}

interface LinkProps {
  href: string;
  testId: string;
  children: string;
}

function ExternalLink({ href, testId, children }: LinkProps) {
  return (
    <a href={href} target="_blank" rel="noopener" data-testid={testId}>
      {children} ↗
    </a>
  );
}
