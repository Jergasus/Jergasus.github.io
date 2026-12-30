import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Where the engine is: scripts/build-motor.ts writes it before every build, with a new name when it changes. */
export const motor = () => (JSON.parse(readFileSync(join(process.cwd(), 'public/caida/motor/manifest.json'), 'utf8')) as { main: string }).main;
