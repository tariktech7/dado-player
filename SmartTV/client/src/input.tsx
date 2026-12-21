import type { JSX } from "preact";
import { useRef, useState } from "preact/hooks";
import { isBackKey, resizeCanvas } from "./platform";
import { t } from "./i18n";

/** TV focus never opens the IME. OK/click explicitly enters editing mode. */
export function TVInput(props: JSX.InputHTMLAttributes<HTMLInputElement>) {
  const [editing, setEditing] = useState(false),
    ref = useRef<HTMLInputElement>(null),
    internalFocus = useRef(false);
  const text = ![
    "checkbox",
    "radio",
    "range",
    "button",
    "submit",
    "hidden",
  ].includes(String(props.type || "text"));
  if (!text) return <input {...props} />;
  const activate = () => {
    const el = ref.current;
    if (!el || props.disabled || props.readOnly) return;
    internalFocus.current = true;
    setEditing(true);
    el.readOnly = false;
    el.blur();
    el.focus({ preventScroll: true });
    internalFocus.current = false;
    resizeCanvas();
  };
  const finish = () => {
    const el = ref.current;
    if (!el) return;
    internalFocus.current = true;
    setEditing(false);
    el.readOnly = true;
    el.blur();
    el.focus({ preventScroll: true });
    internalFocus.current = false;
    resizeCanvas();
  };
  return (
    <input
      {...props}
      ref={ref}
      readOnly={!editing || !!props.readOnly}
      aria-description={editing ? t("Eingabe aktiv", "Input active") : t("OK zum Bearbeiten", "OK to edit")}
      onClick={(e) => {
        if (!editing) activate();
        (props.onClick as any)?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.keyCode === 13) {
          e.preventDefault();
          e.stopPropagation();
          editing ? finish() : activate();
        } else if (editing && isBackKey(e)) {
          e.preventDefault();
          e.stopPropagation();
          finish();
        } else (props.onKeyDown as any)?.(e);
      }}
      onBlur={(e) => {
        if (!internalFocus.current) {
          setEditing(false);
          e.currentTarget.readOnly = true;
        }
        (props.onBlur as any)?.(e);
      }}
    />
  );
}
