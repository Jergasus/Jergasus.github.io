/*
 * What only a stall's story draws (spec §8h): the fly build, the paper build, the dive's passage and the
 * explore layer. Its own lazy chunk (review 4d, M3): FilmScene imports it once the plaza is first drawn or a
 * story is asked for, so the film's first chunk carries only the ink world and the plaza.
 */
export { createBuild } from './Build';
export { createDive } from './Dive';
export { createExplore } from './Explore';
export { PAPER_BG, createPaper } from './Paper';
