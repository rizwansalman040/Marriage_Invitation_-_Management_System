/**
 * Demo accounts created by `npm run seed` in the backend (development
 * passwords). The condition is written inline against the build-time flag, so
 * when VITE_ENABLE_DEV_LOGIN is not "true" the bundler removes this list and the
 * credentials never ship in the production build.
 */
export const DEV_ACCOUNTS =
  import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEV_LOGIN === 'true'
    ? [
        { label: 'Admin', email: 'admin@example.com', password: 'Admin@12345' },
        { label: 'Host 1 (Ayesha)', email: 'host1@example.com', password: 'Host1@12345' },
        { label: 'Host 2 (Bilal)', email: 'host2@example.com', password: 'Host2@12345' },
      ]
    : [];
