// Generic per-service proxy dispatcher - POST /api/proxy/:profileId/:service
// carries {path, method, params, body} (the same shape src/api/webProxy.ts
// sends), looks up that profile's stored ServiceConfig, and passes it to the
// matching server/src/services/*.ts module, which adds the key.
import { Router } from 'express';
import { arrProxyRequest } from './services/arrProxy';
import { mayReachHome } from './services/homeGuard';
import { mergeServiceConfig } from './services/mergeServiceConfig';
import { mdblist } from './services/mdblist';
import { omdbProxyRequest, tmdbProxyRequest } from './services/queryKeyProxy';
import { validateIdParam } from './auth';
import { isShared, serviceFor } from './limits';
import { isServiceName, ProxyRequestBody } from './types';

export const proxyRouter = Router();

// Every request still gets one cheap log line (service, method, path,
// ok/FAILED) - that's what `docker logs ... | grep <service>` debugging
// relies on. The query params and a preview of the upstream result are
// opt-in (WALKERLAB_DEBUG_PROXY=1): the preview re-serialized whole upstream
// responses just to keep 300 characters, and put what people look at in the log.
const DEBUG_PROXY = process.env.WALKERLAB_DEBUG_PROXY === '1';
proxyRouter.param('profileId', validateIdParam);

proxyRouter.post('/:profileId/:service', async (req, res) => {
  const { profileId, service } = req.params;
  if (!isServiceName(service)) {
    res.status(400).json({ error: `Unknown service "${service}".` });
    return;
  }
  const body = (req.body ?? {}) as ProxyRequestBody;
  // InfiniDysk's API runs the whole thing: not for someone who's only borrowing it.
  const shared = isShared(req.userId!) || !!req.lock;
  if (shared && service !== 'tmdb' && service !== 'omdb') {
    res.status(403).json({ error: 'Only the admin can see this.' });
    return;
  }
  const config = mergeServiceConfig(serviceFor(req.userId!, profileId, service), shared ? undefined : body.configOverride);
  if (!config) {
    res.status(400).json({ error: `${service} isn't configured for this profile.` });
    return;
  }

  const params = DEBUG_PROXY ? ` params=${JSON.stringify(body.params ?? {})}` : '';
  console.log(`[proxy] ${service} ${body.method ?? 'GET'} ${body.path}${params}`);

  config.home = shared || mayReachHome(req.userId!);
  try {
    let result: unknown;
    switch (service) {
      case 'infinidysk': // its admin API takes an X-Api-Key header
        result = await arrProxyRequest(config, body);
        break;
      case 'tmdb':
        result = await tmdbProxyRequest(config, body);
        break;
      case 'omdb':
        result = await omdbProxyRequest(config, body);
        break;
      // Only whether its key works: scores come from ratingsRoutes.ts.
      case 'mdblist':
        await mdblist(config.apiKey, '/user');
        result = { ok: true };
        break;
      // Indexers never go through the generic proxy: their search results
      // carry the API key inside each NZB link, so playRoutes.ts searches and
      // grabs for the client and strips the key before anything is returned.
      default:
        res.status(501).json({ error: `Proxying for "${service}" isn't implemented yet.` });
        return;
    }
    const preview = DEBUG_PROXY
      ? `, result=${Array.isArray(result) ? `array[${result.length}]` : JSON.stringify(result)?.slice(0, 300)}`
      : Array.isArray(result)
        ? `, array[${result.length}]`
        : '';
    console.log(`[proxy] ${service} ${body.path} -> ok${preview}`);
    res.json(result ?? {});
  } catch (e) {
    console.error('[proxy] %s %s -> FAILED:', service, body.path, e);
    res.status(502).json({ error: e instanceof Error ? e.message : 'Upstream request failed.' });
  }
});
