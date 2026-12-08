/** Friendly message for empty lists, with an optional call to action. */
export default function EmptyState({ title, text, action }) {
  return (
    <div className="rounded-2xl border border-dashed border-gold-400 bg-ivory-50 px-6 py-10 text-center">
      <h3 className="text-lg">{title}</h3>
      {text && <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
