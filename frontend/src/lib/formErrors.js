export function reportFormErrors(form, errors, showWarning) {
  const first = Object.entries(errors).find(([, message]) => Boolean(message));
  if (!first) return false;
  const [field, message] = first;
  showWarning(message);
  Array.from(form.elements).find((control) => control.id === field || control.name === field)?.focus();
  return true;
}
