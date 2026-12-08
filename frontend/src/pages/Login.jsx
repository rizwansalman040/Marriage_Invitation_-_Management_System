import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getErrorMessage } from '../api/axios';
import { DEV_ACCOUNTS } from '../config/devAccounts';
import { homePathFor, useAuth } from '../context/AuthContext';
import useDocumentTitle from '../hooks/useDocumentTitle';
import FormField from '../components/ui/FormField';
import Spinner from '../components/ui/Spinner';

export default function Login() {
  useDocumentTitle('Log in');
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  const submitCredentials = async (email, password) => {
    setBusy(true);
    setServerError('');
    try {
      const user = await login(email, password);
      const from = location.state && location.state.from;
      const target = user.role === 'host' && from && from.startsWith('/dashboard') ? from : homePathFor(user);
      navigate(target, { replace: true });
    } catch (err) {
      setServerError(getErrorMessage(err));
      setBusy(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const next = {};
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) next.email = 'Enter a valid email address.';
    if (!form.password) next.password = 'Enter your password.';
    setErrors(next);
    if (Object.keys(next).length === 0) submitCredentials(form.email.trim(), form.password);
  };

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <div className="card p-6 sm:p-8">
        <h1 className="text-3xl">Welcome back</h1>
        <p className="mt-1 text-sm text-stone-600">Log in to manage your invitations.</p>

        {serverError && (
          <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <FormField id="email" label="Email" error={errors.email}>
            <input id="email" type="email" autoComplete="email" className="input" value={form.email} onChange={update('email')} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'email-error' : undefined} />
          </FormField>
          <FormField id="password" label="Password" error={errors.password}>
            <input id="password" type="password" autoComplete="current-password" className="input" value={form.password} onChange={update('password')} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? 'password-error' : undefined} />
          </FormField>
          <button type="submit" className="btn btn-primary w-full" disabled={busy}>
            {busy && <Spinner />}
            Log in
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-stone-600">
          New host? <Link to="/register" className="font-medium text-maroon-700 underline">Create an account</Link>
        </p>

        {DEV_ACCOUNTS.length > 0 && (
          <div className="mt-6 rounded-lg border border-dashed border-gold-500 bg-gold-50 p-3">
            <p className="text-xs font-medium text-gold-700">Development quick login</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {DEV_ACCOUNTS.map((account) => (
                <button key={account.email} type="button" disabled={busy} className="btn btn-outline btn-sm" onClick={() => submitCredentials(account.email, account.password)}>
                  {account.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
