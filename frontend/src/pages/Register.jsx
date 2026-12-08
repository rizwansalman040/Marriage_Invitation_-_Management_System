import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getErrorMessage, normalizeError } from '../api/axios';
import { useAuth } from '../context/AuthContext';
import useDocumentTitle from '../hooks/useDocumentTitle';
import FormField from '../components/ui/FormField';
import Spinner from '../components/ui/Spinner';

export default function Register() {
  useDocumentTitle('Host sign up');
  const { register } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [pendingMessage, setPendingMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  const validate = () => {
    const next = {};
    if (form.name.trim().length < 2) next.name = 'Enter your name (at least 2 characters).';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) next.email = 'Enter a valid email address.';
    if (form.password.length < 8) next.password = 'Use at least 8 characters.';
    if (form.confirm !== form.password) next.confirm = 'The passwords do not match.';
    return next;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    setServerError('');
    try {
      const result = await register({ name: form.name.trim(), email: form.email.trim(), password: form.password });
      if (result.pendingApproval) {
        setPendingMessage(result.message);
        setBusy(false);
      } else {
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      const normalized = normalizeError(err);
      setErrors((current) => ({ ...current, ...normalized.fieldErrors }));
      setServerError(getErrorMessage(err));
      setBusy(false);
    }
  };

  if (pendingMessage) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10">
        <div className="card p-6 text-center sm:p-8" role="status">
          <h1 className="text-3xl">Almost there</h1>
          <p className="mt-3 text-stone-700">{pendingMessage}</p>
          <p className="mt-2 text-sm text-stone-600">
            You will be able to log in as soon as the administrator approves your account.
          </p>
          <Link to="/" className="btn btn-primary mt-6">Back to home</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <div className="card p-6 sm:p-8">
        <h1 className="text-3xl">Create a host account</h1>
        <p className="mt-1 text-sm text-stone-600">Plan your wedding invitations in one place.</p>

        {serverError && (
          <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <FormField id="name" label="Your name" error={errors.name}>
            <input id="name" autoComplete="name" className="input" value={form.name} onChange={update('name')} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'name-error' : undefined} />
          </FormField>
          <FormField id="email" label="Email" error={errors.email}>
            <input id="email" type="email" autoComplete="email" className="input" value={form.email} onChange={update('email')} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'email-error' : undefined} />
          </FormField>
          <FormField id="password" label="Password" error={errors.password} hint="At least 8 characters.">
            <input id="password" type="password" autoComplete="new-password" className="input" value={form.password} onChange={update('password')} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? 'password-error' : undefined} />
          </FormField>
          <FormField id="confirm" label="Confirm password" error={errors.confirm}>
            <input id="confirm" type="password" autoComplete="new-password" className="input" value={form.confirm} onChange={update('confirm')} aria-invalid={Boolean(errors.confirm)} aria-describedby={errors.confirm ? 'confirm-error' : undefined} />
          </FormField>
          <button type="submit" className="btn btn-primary w-full" disabled={busy}>
            {busy && <Spinner />}
            Create account
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-stone-600">
          Already registered? <Link to="/login" className="font-medium text-maroon-700 underline">Log in</Link>
        </p>
      </div>
    </div>
  );
}
