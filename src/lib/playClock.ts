// How long a video has really been playing, for Watch Stats: pauses, loading and skipped parts don't
// count. Give it the player's own time a few times a second. The Android app's is PlayClock in
// data/Watch.kt and the Downloads page has its own copy (public/offline.html).
export interface Played {
  /** This sitting, so the server can tell what it has already counted. */
  play: string;
  /** Seconds so far in this sitting. */
  played: number;
}

export class PlayClock {
  private readonly id = Math.random().toString(36).slice(2, 12);
  private seconds = 0;
  private last: { at: number; media: number } | null = null;

  tick(media: number, now = Date.now()) {
    const l = this.last;
    this.last = { at: now, media };
    if (!l) return;
    const real = (now - l.at) / 1000;
    const moved = media - l.media;
    // It moved on about as much as the clock did. More is a skip, less than nothing is a rewind.
    if (real > 0 && real < 3 && moved > 0 && moved < real + 1) this.seconds += Math.min(moved, real);
  }
  read = (): Played => ({ play: this.id, played: Math.round(this.seconds) });
}
