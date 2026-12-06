import { describe, expect, it } from 'vitest';
import { projects } from './projects';
import es from '../../messages/es.json';
import { BEATS, BEAT_VH, FEATURED, FILM_HEIGHT_VH, FIRST_CASE, JOURNEY_END, JOURNEY_MARKS, JOURNEY_VH, SCROLL_BEATS, SECTION_VH, beatAt, beatByAnchor, beatMid, beatValues } from './story';

describe('the film story (spec §8i: the ink world, from the hanging scroll to the plaza)', () => {
  // The journey's beats (the hanging scroll and the push into its painting, the short climb, the cloud sea,
  // the descent through the parting clouds, the plaza), where the scroll ends. The finale takes no scroll:
  // it sits on the plaza at p = 1.
  it('has the beats in order: the journey, the plaza, and the finale', () => {
    expect(BEATS.map((b) => b.id)).toEqual(['foot', 'climb', 'clouds', 'descent', 'hub', 'finale']);
    expect(SCROLL_BEATS.map((b) => b.id)).toEqual(['foot', 'climb', 'clouds', 'descent', 'hub']);
  });

  it('is contiguous from 0 to 1, every scroll beat with a length; the finale takes no scroll and sits on the plaza at 1', () => {
    expect(BEATS[0].from).toBe(0);
    expect(SCROLL_BEATS.at(-1)!.to).toBe(1);
    for (let i = 0; i < SCROLL_BEATS.length; i++) {
      expect(SCROLL_BEATS[i].to, SCROLL_BEATS[i].id).toBeGreaterThan(SCROLL_BEATS[i].from);
      if (i > 0) expect(SCROLL_BEATS[i].from, SCROLL_BEATS[i].id).toBe(SCROLL_BEATS[i - 1].to);
    }
    const finale = BEATS.at(-1)!;
    expect([finale.from, finale.to]).toEqual([1, 1]);
    expect(BEAT_VH.finale).toBe(0);
  });

  it('has unique anchors, the ones the deep links use', () => {
    const anchors = BEATS.map((b) => b.anchor);
    expect(new Set(anchors).size).toBe(anchors.length);
    expect(anchors).toEqual(['inicio', 'subida', 'nubes', 'descenso', 'plaza', 'contacto']);
  });

  // The owner approved the spike's pacing (8 viewport heights), then asked for a shorter torii climb (Task 5d):
  // the climb lost ~1.55 vh of stairs and the page lost them with it. The push into the painting and the
  // descent through the parting clouds keep the spike's lengths in viewport heights (~0.96 vh and 2 vh).
  it('paces the journey: 6.45 viewport heights, the spike\'s push and descent kept, the climb shortened, then a short hold', () => {
    expect(JOURNEY_VH).toBe(6.45);
    expect(JOURNEY_MARKS).toEqual({ swap: 0.149, sea: 0.428, cut: 0.505, plaza: 0.815 });
    const v = (from: number, to: number) => (to - from) * JOURNEY_VH;
    expect(BEAT_VH.foot).toBeCloseTo(v(0, 0.149), 9);
    expect(BEAT_VH.foot).toBeCloseTo(0.96, 1);
    expect(BEAT_VH.climb).toBeCloseTo(v(0.149, 0.428), 9);
    expect(BEAT_VH.clouds).toBeCloseTo(v(0.428, 0.505), 9);
    expect(BEAT_VH.descent).toBeCloseTo(v(0.505, 0.815), 9);
    expect(BEAT_VH.descent).toBeCloseTo(2, 2);
    // from the push done to the cut: ~2.3 vh (it was 3.84 vh)
    expect(v(0.149, 0.505)).toBeLessThan(2.35);
    expect(BEAT_VH.hub - v(0.815, 1)).toBeGreaterThan(0);
    expect(BEAT_VH.hub - v(0.815, 1)).toBeLessThan(0.1);
    const run = FILM_HEIGHT_VH - 1;
    expect(run).toBeLessThan(6.6);
    for (const b of BEATS) expect((b.to - b.from) * run, b.id).toBeCloseTo(BEAT_VH[b.id], 9);
    // the journey's marks fall on the beats' edges (the journey's u is p over JOURNEY_END)
    expect(BEATS[1].from / JOURNEY_END).toBeCloseTo(0.149, 9);
    expect(BEATS[3].from / JOURNEY_END).toBeCloseTo(0.505, 9);
  });

  it('keeps the build the reference section: 2281 px at 390 × 844', () => {
    expect(SECTION_VH.build * 844).toBeCloseTo(2281, 0);
  });

  it('ends the journey a short hold before the end of the scroll (≤ 0.1 vh), inside the plaza beat', () => {
    const hub = BEATS.find((b) => b.id === 'hub')!;
    expect(JOURNEY_END).toBeGreaterThan(hub.from);
    expect(JOURNEY_END).toBeLessThan(1);
    expect((1 - JOURNEY_END) * (FILM_HEIGHT_VH - 1)).toBeLessThanOrEqual(0.1);
  });

  it('finds the beat at any progress: the plaza at 1 (the scroll ends there), never the finale', () => {
    expect(beatAt(0).id).toBe('foot');
    expect(beatAt(BEATS[1].from).id).toBe('climb');
    expect(beatAt(1).id).toBe('hub');
    expect(beatAt(-1).id).toBe('foot');
    expect(beatAt(2).id).toBe('hub');
  });

  it('finds a beat by its anchor; a deep link lands in its middle, #plaza and #contacto on the plaza at the end', () => {
    const climb = beatByAnchor('subida')!;
    expect(climb.id).toBe('climb');
    expect(beatMid(climb)).toBeCloseTo((climb.from + climb.to) / 2, 12);
    expect(beatMid(beatByAnchor('plaza')!)).toBe(1);
    expect(beatMid(beatByAnchor('contacto')!)).toBe(1);
    expect(beatMid(beatByAnchor('inicio')!)).toBe(0);
    for (const gone of ['noche', 'cristal', 'construccion', 'vida', 'salida', 'tunel', 'nope']) expect(beatByAnchor(gone), gone).toBeUndefined();
  });

  it('shows no featured case in the scroll any more (the stories are opt-in, on the plaza)', () => {
    expect(BEATS.filter((b) => b.project)).toEqual([]);
  });

  it('takes the featured order from the data: featured[0] is the first case', () => {
    expect(FEATURED).toEqual(projects.filter((p) => p.featured).map((p) => p.slug));
    expect(FEATURED.length).toBeGreaterThanOrEqual(1);
    expect(FEATURED.length).toBeLessThanOrEqual(3);
    expect(FIRST_CASE).toBe(FEATURED[0]);
  });

  it('builds the plaza copy from the data, never naming a client in the messages', () => {
    for (const p of projects) expect(es.film.beats.hub.body).not.toContain(p.name);
    const hub = beatValues('hub', 'es');
    expect(hub.clients).toBe('Le Tigre Cakes y Los Tres Toboganes');
    expect(beatValues('hub', 'ca').products).toBe('QuestDay, SakurAI i Rally Voley');
    expect(beatValues('hub', 'en').products).toBe('QuestDay, SakurAI and Rally Voley');
    expect(beatValues('foot', 'es')).toEqual({});
  });

  it('pitches no "light up your business" any more (spec §8h: the site leans portfolio)', () => {
    const text = JSON.stringify(es.film);
    expect(text).not.toMatch(/encend|enciénd|tu negocio/i);
  });
});
