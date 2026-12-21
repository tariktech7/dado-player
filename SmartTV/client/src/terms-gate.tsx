import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import termsData from "../../../shared/terms.json" with { type: "json" };
import { LANGUAGES, type AppLanguage, t } from "./i18n";
import { isBackKey, moveFocus } from "./platform";

export const TERMS_VERSION: number = termsData.version;

type TermsSection = { title: string; text: string };
type TermsLocale = {
  title: string;
  intro: string;
  accept: string;
  decline: string;
  scroll: string;
  menu: string;
  sections: TermsSection[];
};

const LOCALES = termsData as unknown as Record<AppLanguage, TermsLocale>;

export function termsLocale(language: AppLanguage): TermsLocale {
  return LOCALES[language] || LOCALES.de;
}

export function TermsGate({
  language,
  onLanguage,
  onAccept,
  onDecline,
  readOnly = false,
  onClose,
}: {
  language: AppLanguage;
  onLanguage: (language: AppLanguage) => void;
  onAccept?: () => void;
  onDecline?: () => void;
  readOnly?: boolean;
  onClose?: () => void;
}) {
  const copy = termsLocale(language);
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const acceptRef = useRef<HTMLButtonElement>(null);
  const declineRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [reachedEnd, setReachedEnd] = useState(readOnly);
  const reachedEndRef = useRef(reachedEnd);
  reachedEndRef.current = reachedEnd;

  const checkScrollEnd = () => {
    const el = bodyRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= 4) {
      setReachedEnd(true);
    }
  };

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!readOnly && el) {
      el.scrollTop = 0;
      const fits = el.scrollHeight - el.clientHeight <= 4;
      setReachedEnd(fits);
    }
  }, [language, readOnly]);

  useLayoutEffect(() => {
    if (readOnly) closeRef.current?.focus({ preventScroll: true });
    else bodyRef.current?.focus({ preventScroll: true });
  }, [readOnly]);

  useEffect(() => {
    const onResize = () => checkScrollEnd();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handleKeyDown = (event: KeyboardEvent) => {
    // Allow confirmation dialogs stacked on top to handle their own keys.
    if (document.querySelector(".modal")) return;
    if (isBackKey(event)) {
      event.preventDefault();
      event.stopPropagation();
      if (readOnly) onClose?.();
      else onDecline?.();
      return;
    }
    const target = event.target as HTMLElement | null;
    const inBody = target === bodyRef.current;
    const inLangs = !!target?.closest(".terms-langs");
    const inActions = !!target?.closest(".terms-actions");
    const body = bodyRef.current;

    if (event.key === "ArrowDown") {
      if (inLangs) {
        event.preventDefault();
        event.stopPropagation();
        body?.focus({ preventScroll: true });
        return;
      }
      if (inBody && body) {
        event.preventDefault();
        event.stopPropagation();
        const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight <= 4;
        if (atEnd) {
          if (!readOnly) setReachedEnd(true);
          const next = readOnly
            ? closeRef.current
            : (reachedEndRef.current ? acceptRef.current : declineRef.current);
          next?.focus({ preventScroll: true });
        } else {
          body.scrollTop += 160;
          checkScrollEnd();
        }
        return;
      }
      if (inActions) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    if (event.key === "ArrowUp") {
      if (inActions) {
        event.preventDefault();
        event.stopPropagation();
        body?.focus({ preventScroll: true });
        return;
      }
      if (inBody && body) {
        event.preventDefault();
        event.stopPropagation();
        if (body.scrollTop <= 2) {
          const activeLang = rootRef.current?.querySelector<HTMLButtonElement>(
            '.terms-langs button[aria-pressed="true"]',
          );
          activeLang?.focus({ preventScroll: true });
        } else {
          body.scrollTop = Math.max(0, body.scrollTop - 160);
        }
        return;
      }
      if (inLangs) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (inLangs || inActions) {
        event.preventDefault();
        event.stopPropagation();
        const zone = target?.closest(".terms-langs, .terms-actions") || rootRef.current;
        if (zone) moveFocus(event.key, zone);
        return;
      }
      if (inBody) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
  };

  return (
    <div
      ref={rootRef}
      class="terms-gate"
      data-terms-gate
      data-readonly={readOnly ? "" : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={copy.title}
      onKeyDown={handleKeyDown}
    >
      <div class="terms-panel">
        <header class="terms-header">
          <div class="terms-brand">
            <img class="brand-normal" src="d7.svg" alt="" />
            <img class="brand-dark" src="d7-dark.svg" alt="" />
            <div>
              <h1>{copy.title}</h1>
              <p class="terms-intro">{copy.intro}</p>
            </div>
          </div>
          {!readOnly && (
            <div class="terms-langs" role="group" aria-label={t("App-Sprache", "App language")}>
              {LANGUAGES.map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  data-terms-lang={code}
                  aria-pressed={language === code}
                  class={language === code ? "selected" : ""}
                  onClick={() => onLanguage(code)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </header>

        <div
          ref={bodyRef}
          class="terms-body"
          tabIndex={0}
          aria-label={copy.title}
          onScroll={checkScrollEnd}
        >
          {copy.sections.map((section, index) => (
            <section key={index} class="terms-section">
              <h2>{section.title}</h2>
              <p>{section.text}</p>
            </section>
          ))}
        </div>

        <footer class="terms-footer">
          {!readOnly && !reachedEnd && (
            <p class="terms-scroll-hint" role="status" data-terms-scroll-hint>
              {copy.scroll}
            </p>
          )}
          <div class="terms-actions">
            {readOnly ? (
              <button
                ref={closeRef}
                type="button"
                class="primary"
                onClick={() => onClose?.()}
              >
                {t("Schließen", "Close")}
              </button>
            ) : (
              <>
                <button
                  ref={acceptRef}
                  type="button"
                  class="primary"
                  data-terms-accept
                  disabled={!reachedEnd}
                  onClick={() => {
                    if (reachedEnd) onAccept?.();
                  }}
                >
                  {copy.accept}
                </button>
                <button
                  ref={declineRef}
                  type="button"
                  data-terms-decline
                  onClick={() => onDecline?.()}
                >
                  {copy.decline}
                </button>
              </>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
