/** Shown instead of the app when required environment variables are missing. */
export default function ConfigError({ errors }) {
  return (
    <div style={{ maxWidth: 560, margin: '10vh auto', padding: 24, fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ color: '#7a1f2b', fontSize: 24 }}>Configuration problem</h1>
      <p>The app cannot start because its environment is not set up:</p>
      <ul>
        {errors.map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
      <p>
        Copy <code>.env.example</code> to <code>.env</code>, fill in the values, and restart. On Vercel or Netlify, add
        the variables in the project settings and redeploy.
      </p>
    </div>
  );
}
