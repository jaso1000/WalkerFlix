import { RefObject, useEffect } from 'react';
import { apiFetch } from '../../lib/backendApi';
import type { Cue, ServerSub } from './types';
import { parseVtt } from './vtt';

/** Fetches the words the server has taken out of the stream so far, every second and a half. `sidRef`: which stream. */
export function useSubtitleWords(profileId: string | undefined, sidRef: RefObject<string>, sub: ServerSub | undefined, setCues: (cues: Cue[]) => void) {
  useEffect(() => {
    if (!sub) return;
    let from = 0;
    let buf = '';
    let sid = sidRef.current;
    let asking = false; // one at a time: two at once would bring the same words twice
    let gone = false;
    const tick = async () => {
      if (asking) return;
      if (sid !== sidRef.current) {
        sid = sidRef.current;
        from = 0;
        buf = '';
      }
      asking = true;
      const r = await apiFetch<{ text: string; next: number; done: boolean }>(
        `/api/stream/${profileId}/subs?sid=${sid}&from=${from}`
      ).catch(() => null);
      asking = false;
      if (gone || !r || sid !== sidRef.current || !r.text) return;
      from = r.next;
      buf += r.text;
      setCues(parseVtt(buf));
    };
    void tick();
    const id = setInterval(tick, 1500);
    return () => {
      gone = true;
      clearInterval(id);
    };
  }, [sub, profileId]); // eslint-disable-line react-hooks/exhaustive-deps
}
