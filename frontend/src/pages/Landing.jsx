import { Link } from 'react-router-dom';
import { env } from '../config/env';
import { homePathFor, useAuth } from '../context/AuthContext';
import useDocumentTitle from '../hooks/useDocumentTitle';

const STEPS = [
  {
    title: 'Design the card once',
    text: 'Upload your artwork or animated GIF, add the couple, event, venue and colors, and see a live preview.',
  },
  {
    title: 'A personal card for every family',
    text: 'Enter each family head and get a card with their name on it, plus a private link to send on WhatsApp.',
  },
  {
    title: 'Watch the guest count grow',
    text: 'Families add their members or just a total. You see everyone grouped by family with a live headcount.',
  },
];

const FEATURES = [
  'Mobile-first RSVP page, made for WhatsApp links',
  'Detailed member lists or a quick total count',
  'Lock a family\u2019s RSVP whenever you like',
  'Export the grouped guest list as CSV',
  'Private by design: families only ever see their own card',
];

export default function Landing() {
  useDocumentTitle('');
  const { user } = useAuth();

  return (
    <div>
      <section className="bg-maroon-700 text-ivory-50">
        <div className="mx-auto max-w-4xl px-4 py-16 text-center sm:py-24">
          <p className="mb-3 text-sm font-medium uppercase tracking-widest text-gold-300">Wedding invitation manager</p>
          <h1 className="!text-ivory-50 text-4xl leading-tight sm:text-5xl">
            Personal invitations for every family. One clear guest count.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-ivory-200">
            {env.APP_NAME} helps wedding hosts send beautiful cards with each family&rsquo;s name on them, collect RSVPs
            through a private link, and see the total number of guests at a glance.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {user ? (
              <Link to={homePathFor(user)} className="btn btn-gold">Go to my dashboard</Link>
            ) : (
              <>
                <Link to="/register" className="btn btn-gold">Create a host account</Link>
                <Link to="/login" className="btn border border-ivory-200/60 text-ivory-50 hover:bg-maroon-800">Log in</Link>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="page">
        <h2 className="text-center text-3xl">How it works</h2>
        <div className="gold-rule my-4" />
        <ol className="mt-8 grid gap-5 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="card p-6">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 font-display text-lg text-white" aria-hidden="true">
                {index + 1}
              </span>
              <h3 className="mt-4 text-xl">{step.title}</h3>
              <p className="mt-2 text-sm text-stone-600">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-ivory-50 py-12">
        <div className="mx-auto max-w-3xl px-4">
          <h2 className="text-center text-3xl">Everything a host needs</h2>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2">
            {FEATURES.map((feature) => (
              <li key={feature} className="flex items-start gap-3 rounded-xl border border-ivory-300 bg-white p-4 text-sm">
                <span className="mt-1 h-2.5 w-2.5 shrink-0 rotate-45 bg-gold-500" aria-hidden="true" />
                {feature}
              </li>
            ))}
          </ul>
          <p className="mt-8 text-center text-sm text-stone-600">
            Received an invitation link? Open it directly from your message. No account is needed.
          </p>
        </div>
      </section>
    </div>
  );
}
