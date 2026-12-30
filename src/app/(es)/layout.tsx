import type { ReactNode } from 'react';
import { setRequestLocale } from 'next-intl/server';
import { Documento, metadataDe } from '@/features/caida/Documento';

export { viewport } from '@/features/caida/Documento';
export const generateMetadata = () => metadataDe('es');

export default function EsLayout({ children }: { children: ReactNode }) {
  setRequestLocale('es');
  return <Documento locale="es">{children}</Documento>;
}
