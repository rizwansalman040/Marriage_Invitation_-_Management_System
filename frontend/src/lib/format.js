export const RELATIONS = [
  { value: 'spouse', label: 'Spouse' },
  { value: 'son', label: 'Son' },
  { value: 'daughter', label: 'Daughter' },
  { value: 'daughter-in-law', label: 'Daughter-in-law' },
  { value: 'kid', label: 'Kid' },
  { value: 'other', label: 'Other' },
];

export const FONT_STYLES = [
  { value: 'classic', label: 'Classic serif' },
  { value: 'elegant', label: 'Elegant italic' },
  { value: 'modern', label: 'Modern sans' },
  { value: 'bold', label: 'Bold sans' },
];

/** CSS that approximates each card font style in the live preview. */
export const FONT_CSS = {
  classic: { fontFamily: 'Georgia, "Times New Roman", serif' },
  elegant: { fontFamily: 'Georgia, "Times New Roman", serif', fontStyle: 'italic' },
  modern: { fontFamily: 'Arial, Helvetica, sans-serif' },
  bold: { fontFamily: 'Arial, Helvetica, sans-serif', fontWeight: 700 },
};

export const DEFAULT_COLORS = {
  primary: '#7a1f2b',
  secondary: '#0b6b4f',
  accent: '#c9a227',
  text: '#fff8ec',
  background: '#fdf6e9',
};

export const EVENT_SUGGESTIONS = ['Mehndi', 'Dholki', 'Nikah', 'Barat', 'Rukhsati', 'Walima'];

/** "spouse" -> "Spouse". */
export function relationLabel(value) {
  const found = RELATIONS.find((r) => r.value === value);
  return found ? found.label : value;
}

/** "Saturday, 16 January 2027" (UTC, so the day never shifts). */
export function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

/** "16 Jan 2027". */
export function formatShortDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** ISO date -> "YYYY-MM-DD" for <input type="date">. */
export function toDateInput(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/** Copies text to the clipboard, with a fallback for older browsers. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch (e) {
      return false;
    }
  }
}

/** Link that opens WhatsApp with a ready-to-send message. */
export function whatsappUrl(message) {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

/** Message the host sends on WhatsApp for one family. */
export function inviteMessage(invite) {
  const t = invite.template || {};
  const couple = t.brideName && t.groomName ? `${t.brideName} & ${t.groomName}` : 'our family';
  const event = t.eventTitle ? `${t.eventTitle} of ` : '';
  return `You are warmly invited to the ${event}${couple}. Please see your invitation card and RSVP here: ${invite.inviteLink}`;
}
