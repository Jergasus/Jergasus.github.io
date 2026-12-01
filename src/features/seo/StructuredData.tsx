import { jsonLdScript } from './jsonld';

/** One structured-data block, rendered into the static HTML. */
export function StructuredData({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(data) }} />;
}
