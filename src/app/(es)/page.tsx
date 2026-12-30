import { setRequestLocale } from 'next-intl/server';
import { Caida } from '@/features/caida/Caida';

export default function EsPage() {
  setRequestLocale('es');
  return <Caida locale="es" />;
}
