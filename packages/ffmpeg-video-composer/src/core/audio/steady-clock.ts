/**
 * The audio filter that puts a clip's sound on the clock of its samples. A phone's audio carries timestamps that
 * jitter by 10 ms around a steady stream, and FFmpeg cuts by timestamp: without this a cut lands that far from the
 * sound it names. A real hole (100 ms or more) is filled with silence, which keeps the sound on the picture. The
 * analysis and the cut both read the sound through it.
 */
export const STEADY_CLOCK = 'aresample=async=1:first_pts=0';
