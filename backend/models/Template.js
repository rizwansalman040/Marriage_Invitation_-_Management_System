'use strict';

const mongoose = require('mongoose');

const FONT_STYLES = Object.freeze(['classic', 'elegant', 'modern', 'bold']);
const ANIMATIONS = Object.freeze(['none', 'sparkle', 'petals']);
const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Treats a deadline stored at exactly 00:00:00.000 UTC (what a plain date
 * picker sends) as "end of that day", so family heads are not locked out in the
 * morning of the deadline date.
 *
 * @param {Date|string|number|null} value - Incoming deadline.
 * @returns {Date|null|*} Normalized date, or the original value when invalid.
 */
function normalizeDeadline(value) {
  if (value === null || value === undefined || value === '') return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  if (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  ) {
    date.setUTCHours(23, 59, 59, 999);
  }
  return date;
}

const colorField = (defaultValue) => ({
  type: String,
  default: defaultValue,
  trim: true,
  validate: {
    validator: (v) => HEX_COLOR.test(v),
    message: 'Colors must be hex values such as #7a1f2b.',
  },
});

const templateSchema = new mongoose.Schema(
  {
    shared: { type: Boolean, default: false },
    host: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    brideName: { type: String, required: [true, 'Bride name is required.'], trim: true, maxlength: 60 },
    groomName: { type: String, required: [true, 'Groom name is required.'], trim: true, maxlength: 60 },
    eventTitle: { type: String, required: [true, 'Event title is required.'], trim: true, maxlength: 60 },
    eventDate: { type: Date, required: [true, 'Event date is required.'] },
    venue: { type: String, required: [true, 'Venue is required.'], trim: true, maxlength: 160 },
    eventTime: { type: String, default: '', match: /^(?:[01]\d|2[0-3]):[0-5]\d$|^$/ },
    mapUrl: { type: String, default: '', maxlength: 500, match: /^https:\/\/|^$/i },
    // Optional line of text drawn on the card (e.g. "Join us for dinner and dancing").
    message: { type: String, default: '', trim: true, maxlength: 160 },
    // Built-in motion added when the card GIF is rendered. 'none' = a still GIF.
    animation: { type: String, enum: ANIMATIONS, default: 'none' },
    cardWidth: { type: Number, min: 500, max: 2500 },
    cardHeight: { type: Number, min: 600, max: 2500 },
    layers: { type: [mongoose.Schema.Types.Mixed], default: undefined },
    themeColors: {
      _id: false,
      primary: colorField('#7a1f2b'), // royal maroon
      secondary: colorField('#0b6b4f'), // emerald
      accent: colorField('#c9a227'), // gold
      text: colorField('#fff8ec'), // ivory text drawn on the card
      background: colorField('#fdf6e9'), // warm ivory page tint for the preview
    },
    fontStyle: { type: String, enum: FONT_STYLES, default: 'classic' },
    baseAssetUrl: { type: String, required: [true, 'A base image or GIF is required.'], trim: true },
    // R2 object key of the uploaded base image. Empty for sample/seeded assets that are not
    // stored in R2, so they are never deleted. Older records may hold a key from the previous
    // image service; they keep displaying until migrated (see scripts/migrate-legacy-media.js).
    basePublicId: { type: String, default: '', trim: true },
    rsvpDeadline: { type: Date, set: normalizeDeadline },
    // Cached sample exports stored in R2 (rebuilt when the look changes).
    exportGifUrl: { type: String, default: '' },
    exportGifPublicId: { type: String, default: '' },
    exportGifFingerprint: { type: String, default: '' },
    exportJpegUrl: { type: String, default: '' },
    exportJpegPublicId: { type: String, default: '' },
    exportJpegFingerprint: { type: String, default: '' },
  },
  { timestamps: true }
);

// Host's template list (newest first) and ownership lookups; "host" is the prefix.
templateSchema.index({ host: 1, createdAt: -1 });

templateSchema.pre('validate', function checkDeadline(next) {
  const date = (value) => value?.toISOString().slice(0, 10);
  if (this.rsvpDeadline && this.eventDate && date(this.rsvpDeadline) > date(this.eventDate)) {
    this.invalidate('rsvpDeadline', 'RSVP deadline must be on or before the event date.');
  }
  next();
});

/**
 * Tells whether the RSVP deadline of a template has passed.
 * Works on both Mongoose documents and lean objects.
 *
 * @param {{rsvpDeadline?: Date|null}} template - Template (document or lean).
 * @param {Date} [now=new Date()] - Clock override for tests.
 * @returns {boolean} True when a deadline exists and is in the past.
 */
templateSchema.statics.isPastDeadline = function isPastDeadline(template, now = new Date()) {
  if (!template || !template.rsvpDeadline) return false;
  return now.getTime() > new Date(template.rsvpDeadline).getTime();
};

const Template = mongoose.model('Template', templateSchema);

Template.FONT_STYLES = FONT_STYLES;
Template.ANIMATIONS = ANIMATIONS;

module.exports = Template;