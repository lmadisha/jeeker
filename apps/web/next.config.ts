import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@jeeker/design-tokens', '@jeeker/i18n', '@jeeker/api-client', '@jeeker/shared'],
  experimental: {
    // Pages loaded ahead stay usable offline for as long as saved reads last, 24 hours.
    staleTimes: { static: 24 * 60 * 60 },
    // A page that cannot be fetched waits for the connection, instead of the browser's error page.
    useOffline: true,
    // app/global-not-found.tsx answers unknown addresses without the layout.
    globalNotFound: true,
  },
};

export default config;
