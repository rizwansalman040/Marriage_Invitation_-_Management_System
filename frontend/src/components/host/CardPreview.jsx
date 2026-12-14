import PreviewImage from '../ui/PreviewImage';
import { DEFAULT_COLORS, FONT_CSS, formatDate } from '../../lib/format';
import { LayerCanvas } from './LayerEditor';

/**
 * Live approximation of the generated card. The real card is drawn by the server
 * from the same settings; this preview uses a similar layout and proportions (sizes scale with the card width using container units).
 */
export default function CardPreview({ values, imageUrl, familyName = '', label }) {
  if (Array.isArray(values.layers)) return <LayerCanvas familyName={familyName} values={values} imageUrl={imageUrl} layers={values.layers} />;
  const colors = { ...DEFAULT_COLORS, ...(values.themeColors || {}) };
  const font = FONT_CSS[values.fontStyle] || FONT_CSS.classic;
  const couple = [values.brideName, values.groomName].filter(Boolean).join(' & ') || 'Bride & Groom';

  const line = (style, text) => (
    <div className="absolute inset-x-0 px-[6%] text-center leading-tight" style={{ ...font, ...style }}>
      {text}
    </div>
  );

  return (
    <div
      className="relative w-full overflow-hidden rounded-xl border border-ivory-300"
      style={{
        containerType: 'inline-size',
        aspectRatio: values.cardWidth && values.cardHeight ? `${values.cardWidth} / ${values.cardHeight}` : '4 / 3',
        backgroundColor: colors.primary,
      }}
      role="img"
      aria-label={label || `Preview of the invitation card for ${familyName}`}
    >
      {imageUrl && <PreviewImage src={imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" failure="The card background failed to load." />}
      <div className="absolute inset-0 bg-black/20" />
      {line({ top: '7cqw', fontSize: '5.8cqw', fontWeight: 700, color: colors.accent }, values.eventTitle || 'Event title')}
      {line({ top: '15.5cqw', fontSize: '7.4cqw', color: colors.text }, couple)}
      {familyName && line({ top: '40%', transform: 'translateY(-50%)', fontSize: '3.2cqw', fontStyle: 'italic', color: colors.text }, 'A special invitation for')}
      {line({ top: '51%', transform: 'translateY(-50%)', fontSize: '5cqw', color: colors.accent }, familyName)}
      {values.message && line({ top: '66%', fontSize: '3.2cqw', fontStyle: 'italic', color: colors.text }, values.message)}
      {line({ bottom: '18cqw', fontSize: '4.2cqw', color: colors.text }, [formatDate(values.eventDate), values.eventTime].filter(Boolean).join(' at ') || 'Event date')}
      {line({ bottom: '11.5cqw', fontSize: '3.4cqw', color: colors.text }, values.venue || 'Venue')}
    </div>
  );
}
