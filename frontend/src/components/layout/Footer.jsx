import { env } from '../../config/env';

export default function Footer() {
  return (
    <footer className="border-t border-ivory-300 bg-ivory-50 py-6 text-center text-sm text-stone-600">
      <div className="gold-rule mb-4" />
      <p>
        {env.APP_NAME} &middot; Made for hosting beautiful, organised weddings.
      </p>
    </footer>
  );
}
