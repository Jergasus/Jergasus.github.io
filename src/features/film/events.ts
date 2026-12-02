/*
 * The film's page events (window), shared by the page's own code and the lazy 3D chunk without either
 * importing the other's modules.
 */

/** The journey is ready (its real load is in): the torii loader opens, the scene may start loading. */
export const JOURNEY_READY = 'film:journey-ready';
/** The real-time canvas left the screen (back up into the journey): the journey's player draws again. */
export const GL_HIDDEN = 'film:gl-hidden';
