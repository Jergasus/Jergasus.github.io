import Link from 'next/link';

/** The 404 message (Spanish: the site-wide fallback serves every unmatched URL). */
export function NotFoundNotice() {
  return (
    <main>
      <h1>No se encuentra la página</h1>
      <p>
        La página que buscas no existe o ha cambiado de dirección. Comprueba el enlace o vuelve al
        inicio.
      </p>
      <p>
        <Link href="/">Volver al inicio</Link>
      </p>
    </main>
  );
}
