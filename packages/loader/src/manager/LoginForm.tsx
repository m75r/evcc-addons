// Anmeldung mit dem evcc-Admin-Passwort; danach Neuladen, damit auch evcc den Login übernimmt
import { useState } from "preact/hooks";
import { ApiError } from "../addons-client.js";
import { t } from "../i18n.js";

export interface LoginFormProps {
  locale: string;
  login: (password: string) => Promise<void>;
  reload: () => void;
}

export function LoginForm({ locale, login, reload }: LoginFormProps) {
  const [password, setPassword] = useState("");
  const { busy, error, submit } = useLogin(login, reload, locale);
  const onSubmit = (event: Event) => {
    event.preventDefault();
    void submit(password);
  };
  return (
    <form class="round-box mb-4" data-testid="addons-login" onSubmit={onSubmit}>
      <strong class="d-block mb-3">{t("login.title", locale)}</strong>
      <LoginFields locale={locale} password={password} busy={busy} onInput={setPassword} />
      {error && (
        <div class="text-danger small mt-2" data-testid="addons-login-error">
          {error}
        </div>
      )}
    </form>
  );
}

/** Anmelden und neu laden; Fehler erscheinen unter dem Formular */
function useLogin(login: LoginFormProps["login"], reload: () => void, locale: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (password: string) => {
    setBusy(true);
    setError(null);
    try {
      await login(password);
      reload();
    } catch (err) {
      setBusy(false);
      setError(loginErrorText(err, locale));
    }
  };
  return { busy, error, submit };
}

interface LoginFieldsProps {
  locale: string;
  password: string;
  busy: boolean;
  onInput: (password: string) => void;
}

function LoginFields({ locale, password, busy, onInput }: LoginFieldsProps) {
  return (
    <div class="d-flex flex-wrap gap-2">
      <input
        type="password"
        class="form-control flex-grow-1 w-auto"
        autocomplete="current-password"
        aria-label={t("login.password", locale)}
        placeholder={t("login.password", locale)}
        value={password}
        onInput={(e) => onInput(e.currentTarget.value)}
      />
      <button type="submit" class="btn btn-primary" disabled={busy || password === ""}>
        {t("login.button", locale)}
      </button>
    </div>
  );
}

function loginErrorText(err: unknown, locale: string): string {
  if (err instanceof ApiError && err.status === 401) return t("login.wrongPassword", locale);
  return t("login.failed", locale, { message: (err as Error).message });
}
