import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  // Ruling R4: always defined, so Next inlines it and the e2e-only debug hook
  // (exposeDebug) is dropped from deploy builds.
  // Next only inlines NEXT_PUBLIC_* variables that exist at build time.
  env: { NEXT_PUBLIC_E2E: process.env.NEXT_PUBLIC_E2E === '1' ? '1' : '0' },
  // src/app/global-not-found.tsx renders out/404.html as one document (two
  // root layouts leave a root not-found.tsx without a layout of its own).
  experimental: { globalNotFound: true },
  turbopack: {
    resolveAlias: {
      // KTX2Loader's zstd decoder: the plaza ships Basis ETC1S only (see the stub; plaza.test.ts checks every
      // shipped KTX2). Keeps the 3D chunk ≤ 250 KB gzip. The alias matches the request string, so it also swaps
      // the decoder of any other three/examples module importing '../libs/zstddec.module.js' (SPZLoader): none
      // ships here; one that does needs the real decoder back.
      '../libs/zstddec.module.js': './src/features/film/scene/vendor/zstddec.ts',
    },
  },
};

export default withNextIntl(nextConfig);
