import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TrabajosPage } from '@/features/works/TrabajosPage';
import { worksMetadata } from '@/features/works/worksMetadata';

// The Catalan work list only (/ca/treballs/): its slug is localized, English has /en/work/.
export const dynamicParams = false;

export function generateStaticParams() {
  return [{ locale: 'ca' }];
}

type Params = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale } = await params;
  return locale === 'ca' ? worksMetadata('ca') : {};
}

export default async function CaTreballsPage({ params }: Params) {
  const { locale } = await params;
  if (locale !== 'ca') notFound();
  return <TrabajosPage locale="ca" />;
}
