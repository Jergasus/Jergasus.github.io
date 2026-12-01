import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TrabajosPage } from '@/features/works/TrabajosPage';
import { worksMetadata } from '@/features/works/worksMetadata';

// The English work list only (/en/work/): its slug is localized, Catalan has /ca/treballs/.
export const dynamicParams = false;

export function generateStaticParams() {
  return [{ locale: 'en' }];
}

type Params = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale } = await params;
  return locale === 'en' ? worksMetadata('en') : {};
}

export default async function EnWorkPage({ params }: Params) {
  const { locale } = await params;
  if (locale !== 'en') notFound();
  return <TrabajosPage locale="en" />;
}
