import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@jeeker/design-tokens', '@jeeker/i18n', '@jeeker/api-client', '@jeeker/shared'],
};

export default config;
