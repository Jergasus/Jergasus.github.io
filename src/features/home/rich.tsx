import type { ReactNode } from 'react';

/** The one highlighted word of a statement: `<hi>abierto</hi>` in the messages. */
export const hi = (chunks: ReactNode) => <em>{chunks}</em>;

/** A name with its last word in the section's light: Le Tigre <em>Cakes</em>. */
export function lastWordLit(name: string): ReactNode {
  const cut = name.lastIndexOf(' ');
  if (cut < 0) return <em>{name}</em>;
  return (
    <>
      {name.slice(0, cut + 1)}
      <em>{name.slice(cut + 1)}</em>
    </>
  );
}
