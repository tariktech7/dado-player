import { createPortal } from "preact/compat";
import { isBackKey } from "./platform";
import { cancelScroll } from "./scroll-motion";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { t } from "./i18n";
export function TVSelect({
  value,
  onChange,
  options,
  label: explicitLabel,
  placeholder,
  disabled = false,
}: {
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
  label?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [inferredLabel, setLabel] = useState(() => t("Auswahl", "Selection"));
  const label = explicitLabel || inferredLabel;
  const trigger = useRef<HTMLButtonElement>(null),
    popup = useRef<HTMLElement>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() =>
      trigger.current?.focus({ preventScroll: true }),
    );
  };
  useEffect(() => {
    const name = trigger.current
      ?.closest("label")
      ?.querySelector("span")?.textContent;
    if (name) setLabel(name);
  }, []);
  useLayoutEffect(() => {
    if (open) {
      const selected = popup.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
      (selected ?? popup.current?.querySelector<HTMLButtonElement>('[role="option"]'))?.focus();
    }
  }, [open]);
  return (
    <span class="select-control">
      <button
        ref={trigger}
        class="tv-select"
        type="button"
        role="combobox"
        disabled={disabled}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen(true)}
      >
        <span>{options.find(([v]) => v === value)?.[1] || value || placeholder}</span>
        <span aria-hidden="true">⌄</span>
      </button>
      {open &&
        createPortal(
          <div
            class="scrim select-popup"
            onClick={(e) => {
              if (e.target === e.currentTarget) close();
            }}
            onKeyDown={(e) => {
              if (isBackKey(e)) {
                e.preventDefault();
                e.stopPropagation();
                close();
              }
            }}
          >
            <section
              ref={popup}
              class="modal glass selection-dialog"
              role="listbox"
              aria-label={label}
            >
              <h2>{label}</h2>
              <p class="muted">
                {t("Mit Pfeilen auswählen · OK bestätigen · Zurück abbrechen", "Select with arrows · OK confirm · Back cancel")}
              </p>
              <div class="selection-options"
                onWheel={event => cancelScroll(event.currentTarget)}
                onTouchStart={event => cancelScroll(event.currentTarget)}
                onPointerDown={event => cancelScroll(event.currentTarget)}
              >
                {options.map(([v, text]) => (
                  <button
                    key={v}
                    type="button"
                    role="option"
                    aria-selected={v === value}
                    class={v === value ? "selected" : ""}
                    onClick={() => {
                      onChange(v);
                      close();
                    }}
                  >
                    <span>{text}</span>
                    <span aria-hidden="true">{v === value ? "✓" : ""}</span>
                  </button>
                ))}
              </div>
              <button type="button" onClick={close}>
                {t("Abbrechen", "Cancel")}
              </button>
            </section>
          </div>,
          document.getElementById("app")!,
        )}
    </span>
  );
}
