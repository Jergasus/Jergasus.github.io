import { HUD_LABELS } from './timeline';

/** The localized words of beat 3's HUD (the size label is numbers, set by the layout). */
export interface HudStrings {
  header: string;
  image: string;
  text: string;
  buttons: string;
}

/**
 * The fly build's HUD (spec §8e item 3, in ink §8i): sumi labels on washi chips with brush
 * leader lines to each piece of the site as it flies in and snaps, and the
 * page's size along its top edge. Decorative and aria-hidden: the story's
 * text is in the beat sections. The scene places it and hud.ts writes it
 * every frame (strength, decoding text, side); CSS shows it only while the
 * film is drawn.
 */
export function BuildHud({ strings }: { strings: HudStrings }) {
  const words: Record<(typeof HUD_LABELS)[number], string> = {
    header: strings.header,
    hero: strings.image,
    text: strings.text,
    buttons: `${strings.buttons} ✓`,
    size: '',
  };
  return (
    <div data-film-hud className="film-hud" aria-hidden="true">
      {HUD_LABELS.map((id) =>
        id === 'size' ? (
          <div key={id} data-hud-label data-label={id} className="film-hud__size" style={{ opacity: 0 }}>
            <span className="film-hud__rule" />
            <span data-hud-text className="film-hud__text" />
          </div>
        ) : (
          <div key={id} data-hud-label data-label={id} data-source={words[id]} className="film-hud__label" style={{ opacity: 0 }}>
            <span className="film-hud__dot" />
            <svg className="film-hud__leader" viewBox="0 0 58 16" aria-hidden="true">
              <path d="M0 16 L14 2 H58" pathLength={1} />
            </svg>
            <span data-hud-text className="film-hud__text" />
          </div>
        ),
      )}
    </div>
  );
}
