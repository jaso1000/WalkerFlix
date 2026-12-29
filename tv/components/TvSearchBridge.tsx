// Android TV search hand-off (modules/player-extras SearchBus): the remote's search/mic key opens
// voice search, a query the system passes in opens search with it, and a WalkerFlix title picked in
// the TV's own search opens its page.
import { router } from 'expo-router';
import { useEffect } from 'react';
import { onTvSearch } from '../../modules/player-extras';

export function TvSearchBridge() {
  useEffect(
    () =>
      onTvSearch((e) => {
        if (e.kind === 'voice') router.push('/discover/search?voice=1' as never);
        else if (e.kind === 'query') router.push(`/discover/search?q=${encodeURIComponent(e.query)}` as never);
        else if (/^\/discover\/(movie|tv)\/\d+$/.test(e.path)) router.push(e.path as never);
      }),
    []
  );
  return null;
}
