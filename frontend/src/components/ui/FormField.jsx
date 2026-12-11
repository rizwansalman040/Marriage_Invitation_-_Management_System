import { Children, cloneElement, isValidElement } from 'react';

/** Label + control + hint + error, wired together for accessibility. */
export default function FormField({ id, label, error, hint, children, className = '', required = false }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="label">
          {label}{required && <span className="ml-1 text-red-700" aria-hidden="true">*</span>}
        </label>
      )}
      {Children.map(children, (child) => {
        if (!isValidElement(child) || child.props.id !== id) return child;
        return cloneElement(child, {
          required: required || child.props.required,
          'aria-invalid': error ? true : child.props['aria-invalid'],
          'aria-describedby': [child.props['aria-describedby'], error ? `${id}-error` : hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined,
        });
      })}
      {hint && !error && <p id={`${id}-hint`} className="hint">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
