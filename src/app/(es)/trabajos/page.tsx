import type { Metadata } from 'next';
import { TrabajosPage } from '@/features/works/TrabajosPage';
import { worksMetadata } from '@/features/works/worksMetadata';

export function generateMetadata(): Promise<Metadata> {
  return worksMetadata('es');
}

export default function EsTrabajosPage() {
  return <TrabajosPage locale="es" />;
}
