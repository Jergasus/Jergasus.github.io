import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  // src/app/global-not-found.tsx renders out/404.html as one document (two
  // root layouts leave a root not-found.tsx without a layout of its own).
  experimental: { globalNotFound: true },
};

export default withNextIntl(nextConfig);
