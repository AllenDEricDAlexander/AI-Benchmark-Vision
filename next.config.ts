import type { NextConfig } from 'next';

const config: NextConfig = {
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  outputFileTracingExcludes: { '/*': ['data/cache/**/*', 'data/local/**/*', 'data/generated/**/*'] },
};
export default config;
