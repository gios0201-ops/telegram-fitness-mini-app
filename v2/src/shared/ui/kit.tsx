// Базовые компоненты дизайн-системы прототипа. Вибрация — только на подтверждённый результат (см. telegram.haptic), не на каждое нажатие.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { telegram } from "../telegram/telegram";

export function Button({
  children,
  variant = "primary",
  icon,
  onClick,
  disabled,
  wide,
  type = "button",
  label,
}: {
  children?: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: IconName;
  onClick?: () => void;
  disabled?: boolean;
  wide?: boolean;
  type?: "button" | "submit";
  label?: string;
}) {
  return (
    <button
      type={type}
      className={`btn btn--${variant}${wide ? " btn--wide" : ""}${children ? "" : " btn--icon"}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    >
      {icon && <Icon name={icon} size={20} />}
      {children && <span>{children}</span>}
    </button>
  );
}

/** Выбор варианта: одиночный (radio) или множественный (checkbox) — с корректной семантикой. */
export function Choice({
  selected,
  onToggle,
  title,
  hint,
  multi,
  compact,
}: {
  selected: boolean;
  onToggle: () => void;
  title: string;
  hint?: string;
  multi?: boolean;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      role={multi ? "checkbox" : "radio"}
      aria-checked={selected}
      className={`choice${compact ? " choice--chip" : ""}${selected ? " is-selected" : ""}`}
      onClick={onToggle}
    >
      {compact && multi && (
        <span className="choice__tick" aria-hidden="true">
          {selected && <Icon name="check" size={14} />}
        </span>
      )}
      <span className="choice__text">
        <span className="choice__title">{title}</span>
        {hint && <span className="choice__hint">{hint}</span>}
      </span>
      {!compact && (
        <span className={`choice__mark${multi ? " is-multi" : ""}`} aria-hidden="true">
          {selected && <Icon name="check" size={16} />}
        </span>
      )}
    </button>
  );
}

/**
 * Поле ввода с подписью, единицей и ошибкой у самого поля. Значение — сырой текст:
 * разбор и проверка делаются снаружи, ничего не подставляется молча.
 */
export function Field({
  label,
  value,
  onChange,
  unit,
  error,
  hint,
  inputMode = "text",
  placeholder,
  maxLength = 60,
  autoFocus,
  enterKeyHint,
  autoComplete = "off",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit?: string;
  error?: string;
  hint?: string;
  inputMode?: "text" | "numeric" | "decimal";
  placeholder?: string;
  maxLength?: number;
  autoFocus?: boolean;
  enterKeyHint?: "next" | "done";
  autoComplete?: string;
}) {
  const id = useId();
  const describedBy = [error && id + "-err", hint && !error && id + "-hint"].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`field${error ? " has-error" : ""}`}>
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      <div className="field__box">
        <input
          id={id}
          value={value}
          inputMode={inputMode}
          maxLength={maxLength}
          placeholder={placeholder}
          autoFocus={autoFocus}
          autoComplete={autoComplete}
          enterKeyHint={enterKeyHint}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          onFocus={(e) => {
            const el = e.currentTarget;
            // Поле остаётся видимым над клавиатурой: окно просмотра на телефоне уменьшается.
            setTimeout(() => el.isConnected && el.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" }), 300);
          }}
          onChange={(e) => onChange(e.target.value)}
        />
        {unit && <span className="field__unit">{unit}</span>}
      </div>
      {error ? (
        <p className="field__error" id={id + "-err"}>
          {error}
        </p>
      ) : (
        hint && (
          <p className="field__hint" id={id + "-hint"}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Avatar({ name, photo, size = 40 }: { name: string; photo?: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const initials = name.trim().slice(0, 1).toUpperCase();
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {photo && !broken ? (
        <img src={photo} alt="" onError={() => setBroken(true)} referrerPolicy="no-referrer" />
      ) : initials ? (
        <span aria-hidden="true">{initials}</span>
      ) : (
        <Icon name="user" size={size * 0.55} />
      )}
    </span>
  );
}

/** Нижний лист: Escape и системная «Назад» Telegram закрывают, фокус возвращается на кнопку, которая его открыла. */
export function Sheet({ title, onClose, children, back }: { title: string; onClose: () => void; children: ReactNode; back?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  const goBack = useRef(back);
  close.current = onClose;
  goBack.current = back;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const handler = () => (goBack.current ?? close.current)();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && handler();
    window.addEventListener("keydown", esc);
    const off = telegram.back(handler);
    return () => {
      window.removeEventListener("keydown", esc);
      off();
      if (prev && prev !== document.body && prev.isConnected) prev.focus();
    };
  }, []);
  return (
    <div className="sheet-backdrop" onClick={() => close.current()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="sheet__head">
          {back && <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={back} />}
          <h2 id="sheet-title">{title}</h2>
          <Button variant="ghost" icon="close" label="Закрыть" onClick={onClose} />
        </div>
        <div className="sheet__body">{children}</div>
      </div>
    </div>
  );
}

export function Toast({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 3200);
    return () => clearTimeout(t);
  }, [text, onDone]);
  return (
    <div className="toast" role="status">
      <Icon name="check" size={18} />
      {text}
    </div>
  );
}

/** Сообщение об ошибке рядом с формой. */
export const FormError = ({ text }: { text?: string }) =>
  text ? (
    <p className="form-error" role="alert">
      {text}
    </p>
  ) : null;
