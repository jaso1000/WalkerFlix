// Casting: following what the Chromecast is doing. A pretend Google script and Chromecast.
const now = Date.now();
let active = 'default';
const casts = [],
  dels = [],
  ops = [],
  nows = [],
  plays = [];
const probe = {
  duration: 3000,
  bitrate: 8e6,
  video: { codec: 'hevc', width: 1920, height: 1080 },
  audio: [
    { index: 0, codec: 'ac3', channels: 6, language: 'jpn', default: true },
    { index: 1, codec: 'ac3', channels: 6, language: 'eng', default: false },
  ],
  subs: [{ index: 0, codec: 'subrip', language: 'eng', default: false, forced: false, image: false }],
};
const SDK = `(()=>{const add=HTMLHeadElement.prototype.appendChild;HTMLHeadElement.prototype.appendChild=function(s){if(!(s.src||'').includes('cast_sender'))return add.call(this,s);setTimeout(()=>{
const L={};const on=(k,f)=>(L[k]=L[k]||[]).push(f),fire=(k,e)=>(L[k]||[]).forEach(f=>f(e||{}));const F=window.F={loads:[],edits:[],cs:'NOT_CONNECTED',ses:null,m:null,ended:0,fire};
const C={DEFAULT_MEDIA_RECEIVER_APP_ID:'CC1AD845',StreamType:{BUFFERED:'BUFFERED'},MediaInfo:function(a,b){this.contentId=a;this.contentType=b},TvShowMediaMetadata:function(){},MovieMediaMetadata:function(){},TextTrackStyle:function(){},LoadRequest:function(m){this.media=m},EditTracksInfoRequest:function(i){this.ids=i}};
window.chrome=window.chrome||{};chrome.cast={media:C,Image:function(u){this.url=u},AutoJoinPolicy:{ORIGIN_SCOPED:'o'}};
const ses={getCastDevice:()=>({friendlyName:'Living Room'}),getMediaSession:()=>F.m,loadMedia:async r=>{F.loads.push(r);if(F.fail){F.fail--;throw 'load_media_failed'}if(F.mute){F.mute--;F.m={media:{...r.media,tracks:[]},playerState:'IDLE',idleReason:'ERROR',getEstimatedTime(){return 0}};setTimeout(()=>fire('any'),300);return new Promise(()=>{})}const tr=[{trackId:1,type:'AUDIO',language:'jpn',name:'jpn'},{trackId:2,type:'AUDIO',language:'eng',name:'eng'},{trackId:3,type:'TEXT',language:'eng',name:'eng'}];F.m={media:{...r.media,duration:3000,tracks:tr},playerState:'PLAYING',currentTime:r.currentTime,activeTrackIds:[1],t:Date.now(),getEstimatedTime(){return this.currentTime+(this.playerState==='PLAYING'?(Date.now()-this.t)/1000:0)},editTracksInfo(q,ok){F.edits.push(q.ids);this.activeTrackIds=q.ids;ok()}};}};
F.connect=()=>{F.ses=ses;F.cs='CONNECTED';fire('cs')};
const ctx={setOptions(){},getCastState:()=>F.cs,getCurrentSession:()=>F.ses,addEventListener:on,requestSession:async()=>{if(F.no)throw 'cancel';F.connect()},endCurrentSession(){F.ended++;F.ses=null;F.m=null;F.cs='NOT_CONNECTED';fire('cs');fire('ss',{sessionState:'SESSION_ENDED'})}};
function RP(){this.currentTime=0}function RC(p){this.addEventListener=on;this.playOrPause=()=>{const m=F.m;m.currentTime=m.getEstimatedTime();m.t=Date.now();m.playerState=m.playerState==='PLAYING'?'PAUSED':'PLAYING';fire('any')};this.seek=()=>{F.m.currentTime=p.currentTime;F.m.t=Date.now();fire('any')}}
window.cast={framework:{CastContext:{getInstance:()=>ctx},RemotePlayer:RP,RemotePlayerController:RC,CastState:{CONNECTED:'CONNECTED',NO_DEVICES_AVAILABLE:'NO'},CastContextEventType:{CAST_STATE_CHANGED:'cs',SESSION_STATE_CHANGED:'ss'},SessionState:{SESSION_ENDED:'SESSION_ENDED',SESSION_RESUMED:'SESSION_RESUMED'},RemotePlayerEventType:{ANY_CHANGE:'any'}}};
const k=JSON.parse(sessionStorage.getItem('was')||'null');window.__onGCastApiAvailable(true);if(k){F.m={...k,t:Date.now(),getEstimatedTime(){return this.currentTime},editTracksInfo(){}};F.connect();fire('ss',{sessionState:'SESSION_RESUMED'})}
},50);return s}})();`;
const day = '2020-01-01';
const ep = (n) => ({
  id: n,
  episode_number: n,
  season_number: 1,
  name: 'Part ' + n,
  air_date: day,
  runtime: 50,
  still_path: null,
  overview: 'x',
});
const show = {
  id: 9,
  name: 'Boat Show',
  first_air_date: day,
  last_air_date: day,
  seasons: [{ season_number: 1, episode_count: 3, name: 'Season 1', air_date: day }],
  number_of_seasons: 1,
  genres: [],
  credits: { cast: [], crew: [] },
  external_ids: { imdb_id: 'tt9', tvdb_id: 9 },
  status: 'Ended',
  content_ratings: { results: [] },
  poster_path: '/p.jpg',
  last_episode_to_air: ep(3),
};
require('./lib')({
  port: 9617,
  size: [390, 844],
  h: (u, q, b, j, r) => {
    if (u === '/api/auth/session') return (j({ state: 'authenticated', username: 'sam', role: 'admin' }), true);
    if (u === '/api/profiles/active') {
      if (q.method === 'PUT') active = JSON.parse(b).id;
      return (j({ id: active }), true);
    }
    if (u === '/api/profiles') return (j([{ id: 'default', name: 'Jamie' }]), true);
    if (/^\/api\/player-prefs/.test(u))
      return (j({ prefs: { audioLang: 'en', subs: 'en', autoPlay: true, stillAfter: 3 } }), true);
    if (/^\/api\/watch\/default\/ops/.test(u)) {
      ops.push(...(JSON.parse(b).ops ?? JSON.parse(b)));
      return (j({ ok: true }), true);
    }
    if (u === '/api/watch/default/now') {
      nows.push(JSON.parse(b));
      return (j({ again: 2000 }), true);
    }
    if (u.startsWith('/api/watch/'))
      return (
        j({
          list: [],
          progress: {
            'tv:9:1:1': {
              tmdbId: 9,
              type: 'tv',
              title: 'Boat Show',
              season: 1,
              episode: 1,
              episodeTitle: 'Part 1',
              position: 600,
              duration: 3000,
              watched: false,
              updatedAt: now,
            },
          },
        }),
        true
      );
    if (/\/start$/.test(u) && q.method === 'POST') {
      plays.push(JSON.parse(b));
      return (j({ id: 'j' + plays.length }), true);
    }
    if (/\/start\/j/.test(u))
      return (
        j({
          done: true,
          step: 'linking',
          attempt: 1,
          stream: {
            url: 'http://x/f',
            fileName: 'f.mkv',
            size: 1,
            path: '/content/uncategorized/f' + plays.length + '.mkv',
            release: { guid: 'g', title: 'Boat.Show.1080p', size: 1e9, indexer: 'i' },
          },
        }),
        true
      );
    if (/\/cast$/.test(u) && q.method === 'POST') {
      casts.push(JSON.parse(b));
      return (j({ token: 'tok' + casts.length, url: '/api/cast/tok' + casts.length + '/master.m3u8' }), true);
    }
    if (/\/cast\/tok/.test(u)) {
      dels.push(u.split('/').pop());
      return (j({ ok: true }), true);
    }
    if (u.startsWith('/api/stream/') && u.includes('probe')) return (j(probe), true);
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      if (/^\/tv\/9\/season\/1/.test(p))
        return (j({ id: 1, season_number: 1, name: 'Season 1', episodes: [1, 2, 3].map(ep) }), true);
      if (/^\/tv\/9$/.test(p)) return (j(show), true);
      return (j({ results: [], genres: [], logos: [], cast: [], crew: [] }), true);
    }
  },
  run: async ({ S, ev, click, see, shot, go, ok, zz, text }) => {
    await S('Page.enable');
    await S('Page.addScriptToEvaluateOnNewDocument', { source: SDK });
    const F = async (x) => ev(x);
    await go('/', 3500);
    await click('Boat Show', 2500);
    if ((await ev('location.pathname')) !== '/player') {
      await go('/discover/episode/9?season=1&episode=1', 3000);
      console.log('   at', await ev('location.pathname'), ((await text()) ?? '').slice(0, 200).replace(/\n/g, ' | '));
      await click('Resume', 3500);
    }
    const mv = async () => {
      await S('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 180 + Math.random() * 20, y: 300 });
      await zz(200);
    };
    const tapv = async () => {
      if (!(await ev(`!!document.querySelector('[aria-label="Cast to a TV"]')`))) {
        for (const type of ['mousePressed', 'mouseReleased'])
          await S('Input.dispatchMouseEvent', { type, x: 190, y: 250, button: 'left', clickCount: 1 });
        await zz(700);
      }
    };
    await mv();
    await tapv();
    ok('a cast button', await ev(`!!document.querySelector('[aria-label="Cast to a TV"]')`), (await text())?.slice(0, 300));
    await shot('cast71-button');
    await F('F.no=1');
    await click('Cast to a TV', 500);
    ok('closing the list stays in the player', (await ev('location.pathname')) === '/player' && !casts.length);
    await F('F.no=0');
    await tapv();
    await click('Cast to a TV', 2500);
    ok('left the player', (await ev('location.pathname')) !== '/player');
    ok(
      'one address asked for, with the English sound',
      casts.length === 1 && casts[0].audio === 1 && casts[0].path.endsWith('f1.mkv'),
      casts,
    );
    const l = JSON.parse(await ev('JSON.stringify(F.loads[0])'));
    ok(
      'sent whole address, type and place',
      l.media.contentId.endsWith('/api/cast/tok1/master.m3u8') &&
        l.media.contentId.startsWith('http') &&
        l.media.contentType === 'application/x-mpegURL' &&
        l.media.hlsSegmentFormat === 'ts_aac' &&
        l.currentTime >= 590 &&
        l.currentTime < 610,
      l,
    );
    ok('knows the episode', l.media.metadata.seriesTitle === 'Boat Show' && l.media.metadata.episode === 1, l.media.metadata);
    ok('sound and words chosen', (await ev('JSON.stringify(F.edits)')).includes('2'), await ev('JSON.stringify(F.edits)'));
    await see('On Living Room');
    await shot('cast71-bar');
    await click('Casting controls', 900);
    await see('Stop casting');
    await see('Next episode');
    await see('S1 E2');
    await see('English');
    await shot('cast71-sheet');
    await click('Subtitles', 600);
    await click('Off', 700);
    ok('subtitles off', (await ev('F.m.activeTrackIds.join()')) === '2', await ev('F.m.activeTrackIds.join()'));
    const p0 = await ev('F.m.getEstimatedTime()');
    await click('Forward 30 seconds', 400);
    const p1 = await ev('F.m.getEstimatedTime()');
    ok('skips', p1 - p0 > 28 && p1 - p0 < 34, [p0, p1]);
    await ev(`[...document.querySelectorAll('[aria-label="Pause"]')].pop().click()`);
    await zz(1300);
    ok('pauses', (await ev('F.m.playerState')) === 'PAUSED');
    await ev(`[...document.querySelectorAll('[aria-label="Play"]')].pop().click()`);
    await zz(300);
    await zz(10500);
    ok(
      'saves how far',
      ops.some((o) => o.op === 'progress-set' && o.value.position > 625 && o.value.season === 1 && o.value.release),
      ops.slice(-1),
    );
    ok(
      'tells Watch Stats',
      nows.some((n) => n.cast && n.state === 'playing' && n.rows[0][1].includes('Living Room')),
      nows.slice(-1),
    );
    // reload: still the remote
    await ev(`sessionStorage.setItem('was',JSON.stringify({...F.m,currentTime:900}))`);
    await go('/', 4500);
    await see('On Living Room');
    ok('no new address for it', casts.length === 1);
    await ev(`sessionStorage.removeItem('was')`);
    // finished: next one by itself
    await zz(1500);
    await ev(`F.m.playerState='IDLE';F.m.idleReason='FINISHED';F.fire('any')`);
    await zz(4000);
    ok('next episode by itself', casts.length === 2 && plays.length === 2 && dels.includes('tok1'), {
      casts,
      dels,
      plays: plays.length,
    });
    ok(
      'last one marked watched',
      ops.some((o) => o.op === 'progress-set' && o.value.episode === 1 && o.value.watched),
      ops.slice(-2),
    );
    ok('E2 loaded from the start', await ev('F.loads[0].media.metadata.episode===2&&F.loads[0].currentTime===0'));
    await click('Casting controls', 900);
    await see('S1 E3');
    await click('Stop casting', 1500);
    ok('stopped both ends', dels.includes('tok2') && (await ev('F.ended')) === 1, dels);
    ok('bar gone', !(await ev(`!!document.querySelector('[aria-label="Casting controls"]')`)));
    // a Nest Hub: 1080p fails, 720p doesn't
    const n = casts.length;
    await go('/', 3500);
    await click('Boat Show', 2500);
    console.log('   on', await ev('location.pathname'));
    await mv();
    await tapv();
    await F('F.mute=1');
    await click('Cast to a TV', 3000);
    ok('tried again in 720p', casts.length === n + 2 && !casts[n].small && casts[n + 1].small === true, casts.slice(n));
    await see('On Living Room');
    ok('with no error', !(await text()).includes('couldn’t play'));
    await ev(`F.m.playerState='IDLE';F.m.idleReason='ERROR';F.fire('any')`);
    await zz(1500);
    await see('stopped playing it');
    ok('not over and over', casts.length === n + 2, casts.length);
  },
});
