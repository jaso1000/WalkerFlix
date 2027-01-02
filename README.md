<img src="assets/branding/walkerflix-lockup-dark.png" alt="WalkerFlix" width="520">

# WalkerFlix

<img src="docs/images/hero.jpg" alt="WalkerFlix on a TV, a phone and a tablet" width="100%">

Stream movies and TV straight from Usenet. Press **Play** and it finds the best
release for your screen and streams it. No downloads, no Radarr, Sonarr or Plex.

Web, Android and Android TV, with Samsung and LG TVs in beta. Powered by
**[InfiniDysk](https://github.com/infinidysk/infinidysk)**, which does the actual
streaming. If you like this, give them a star too.

**Already running Sonarr and Radarr?** Use [WalkerLab](https://github.com/jaso1000/WalkerLab) instead. It
manages the whole arr stack from one app.

## Take a look

<img src="docs/images/find.jpg" alt="Find something to watch" width="100%">

<img src="docs/images/track.jpg" alt="Keep track of it all" width="100%">

<img src="docs/images/player.jpg" alt="The player" width="100%">

<img src="docs/images/people.jpg" alt="Profiles, stats, settings and downloads" width="100%">

<img src="docs/images/tv.jpg" alt="WalkerFlix on a TV" width="100%">

<img src="docs/images/tablet.jpg" alt="WalkerFlix on a tablet" width="100%">

<img src="docs/images/fold.jpg" alt="WalkerFlix on a foldable" width="100%">

**[See the full gallery](docs/GALLERY.md)**

## What you need

- A 64-bit Intel or AMD computer with [Docker](https://docs.docker.com/engine/install/).
  No Docker? There's a [Windows version](#windows-without-docker-beta), in beta
- [InfiniDysk](https://github.com/infinidysk/infinidysk) version 2, with a Usenet provider
- One to three Newznab indexers
- A free [TMDB API key](https://www.themoviedb.org/settings/api)
- Optional: a free [MDBList key](https://mdblist.com/preferences/) for IMDb, Rotten Tomatoes and Metacritic scores,
  and a free [OMDb key](https://www.omdbapi.com/apikey.aspx) for the scores of single episodes

## Setup

Replace `192.168.1.10` with your computer's address.

**1. Install InfiniDysk** with [its quick start](https://github.com/infinidysk/infinidysk#quick-start)
and add your Usenet provider. Copy its **admin API key** (not the SABnzbd one).

**2. Save this as `docker-compose.yml`** in a new folder:

```yaml
services:
  walkerflix:
    image: ghcr.io/jaso1000/walkerflix-server:latest
    container_name: walkerflix
    restart: unless-stopped
    ports:
      - "3001:3000"
    volumes:
      - ./data:/data
    devices: # Intel graphics. Remove these two lines if you have none.
      - /dev/dri:/dev/dri
```

**3. Start it** from that folder:

```
docker compose up -d
```

**4. Open `http://192.168.1.10:3001`** and create your admin account.

**5. Fill these in under Settings**, pressing Test then Save on each:

| | URL | API key |
|---|---|---|
| InfiniDysk | `http://192.168.1.10:3000` (not `localhost`) | Admin key from step 1 |
| Indexer 1 | e.g. `https://api.nzbgeek.info` | From your indexer |
| TMDB | - | From TMDB |

**6. Get the apps** from the [latest release](../../releases/latest):

- **Android:** `WalkerFlix-Phone.apk`
- **Android TV:** `WalkerFlix-TV.apk`
- **Samsung and LG TVs (beta):** [see below](#samsung-and-lg-tvs-beta)
- **iPhone and iPad:** open the web app, then Share > Add to Home Screen

Sign in with `http://192.168.1.10:3001` and your username and password.

## Samsung and LG TVs (beta)

The same look as the Android TV app, worked with the TV's own remote. **These haven't been tried on many TVs yet**, so
please [report problems](../../issues). They're for 2023 and newer sets (Samsung Tizen 7, LG webOS 23); 2022 ones may work.

Neither is in the TV's app store, so they go on from a computer on the same network:

**Samsung:** `WalkerFlix-Samsung-beta.wgt`

1. On the TV, open Apps and type `12345` on the remote. Turn on Developer Mode, enter your computer's address, and restart the TV.
2. Install the file with [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung), which signs it for your TV.

**LG:** `WalkerFlix-LG-beta.ipk`

1. Install LG's **Developer Mode** app on the TV, sign in with a free LG developer account and turn it on.
2. Install the file with [Dev Manager](https://github.com/webosbrew/dev-manager-desktop).
3. LG removes the app when Developer Mode runs out. Open the Developer Mode app now and then and press Extend.

Open it, type your server's address, and sign in with the code it shows.

- **Picture and sound:** films go to the TV's own player untouched, so the TV does HDR itself, and Dolby Digital and
  Dolby Digital Plus (with Atmos) go on to your soundbar or receiver. Dolby Vision is LG only.
- **Converted instead:** TrueHD and DTS. See below.
- **Try it first:** open `/tv` on your server in any browser, for example `http://192.168.1.10:3001/tv`.
  The arrow keys, Enter and Esc are the remote.

### Why not DTS or TrueHD?

It's down to what these TVs let an app play, not WalkerFlix:

| | Samsung | LG |
|---|---|---|
| Dolby Digital, Dolby Digital Plus (and its Atmos) | Untouched | Untouched |
| DTS, DTS-HD, DTS:X | [Not supported](https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2026-tv-video-specifications.html) | [Some models only](https://webostv.developer.lge.com/develop/specifications/video-audio-250) |
| TrueHD (and its Atmos) | Not in its list of formats | Not in its list of formats |

- **LG and DTS:** we've found no reliable way for an app to ask an LG whether it's one of the models with DTS. A wrong
  guess means a film with no sound, so DTS is always converted.
- **What you get instead:** if the film also has a surround Dolby track in the same language, that one plays, untouched.
  If not, your server turns the sound into Dolby Digital 5.1. That loses the two extra channels of 7.1, and the height
  sound of Atmos or DTS:X. In original quality the picture isn't touched.
- **To get them as they are:** use the Android TV app on a TV or box connected to your soundbar or receiver. It sends DTS
  and TrueHD straight through when they say they can take it. **Passthrough** in Stats for nerds shows whether it is.

## Windows without Docker (beta)

This runs the server as a Windows service. It works, but has had far less use than Docker, so please
[report problems](../../issues).

InfiniDysk is included. It isn't made for Windows, so this is our own build of it: report problems with it here,
not to them. If you already run it somewhere else, the installer can use that instead.

1. Download `WalkerFlix-Server-Setup.exe` from the [latest release](../../releases/latest) and run it.
   It isn't signed, so Windows may warn you: choose More info > Run anyway.
2. Keep port `3001`, and pick your movie and TV folders if you want [Keep on server](#keep-on-server).
3. Open **InfiniDysk (Usenet provider)** from the Start menu, make its admin account and add your Usenet provider.
4. Open `http://localhost:3001` and carry on from step 4 above. InfiniDysk is already connected.

- **Updating:** Settings > Admin > Update, or turn on "Update by itself". If a new version won't start, the old one is put back.
- **Converting video** uses the processor only, not the graphics card.
- **InfiniDysk** can only be opened on that PC, is updated along with WalkerFlix, and can't be mounted as a drive.
- **Your data** is in `C:\ProgramData\WalkerFlix` and `C:\ProgramData\WalkerFlix InfiniDysk`, with logs. Uninstalling keeps it unless you say otherwise.
- **Https:** run the reverse proxy on the same computer.

## Away from home

Put WalkerFlix behind a reverse proxy with https, for example
[Caddy](https://caddyserver.com):

```
walkerflix.example.com {
    reverse_proxy 192.168.1.10:3001
}
```

Https is also needed for casting, notifications, offline downloads and voice search
in a browser. Don't expose InfiniDysk to the internet.

## Updating

- **Server:** `docker compose pull && docker compose up -d`
- **Windows server:** Settings > Admin
- **Android:** Settings > App Updates
- **Samsung and LG TVs:** nothing to do. They update with the server

What's new in each version is in the [changelog](CHANGELOG.md).

Your settings, lists and history are [backed up](#backups) each night.

## Backups

**Settings > Admin > Backups.** One is made every night, and one before each new version first runs. They hold
every account, profile, list, setting and service key, your watch history and stats.

- **Restore** puts everything back to how it was then. How it is now is saved first, so you can undo it. Everyone signs in again.
- **Download** one, locked with a password you choose, to keep somewhere safe. Without the password it can't be opened.
- **Moving to a new server**, or between Docker and Windows: download one, set up the new server with any account,
  then Restore from a file. Sign in with your old account.
- **If the drive fails**, the nightly ones go with it. For a second copy on another drive, mount a folder there as
  `/backups` ([docker-compose.yml](docker-compose.yml) has the line), or on Windows pick one in the installer. Then
  set its password on the Backups page.
- **Not included:** videos kept on the server, and InfiniDysk's own settings with your Usenet login. Back up
  InfiniDysk's folder yourself.

## Problems

| | |
|---|---|
| Error about `/dev/dri` | Remove the two `devices` lines |
| Port already in use | Change `3001` to another number |
| InfiniDysk test fails | Use the computer's address, not `localhost`, and the admin key |
| Nothing found on Play | Test your indexer and check its daily limit |
| No posters | Check your TMDB key |
| Anything else | `docker compose logs --tail 100`, then [open an issue](../../issues) |

## Features

### Watching
- **Play picks the release for you**, to suit the device: resolution, HDR and Dolby Vision, and the
  audio it can handle. If one fails, it tries the next.
- **Choose release** lists everything found, with size, bitrate and quality tags, and says why one won't suit.
- **Player:** skip intro, chapters, seek previews, subtitle styles and delay, next episode
  countdown, picture-in-picture, and frame rate matching on Android TV.
- **In a browser**, video it can't play is converted as you watch.
- **Chromecast** from the Android phone app, Chrome or Edge. Nothing to install on the TV.
- **AirPlay** from the web app in Safari, on iPhone, iPad and Mac. Android can't send to AirPlay.

### Finding something
- **Home** has Continue Watching, new episodes from your list, recommendations, trending, coming soon
  and streaming services.
- **TV Shows** and **Movies** list everything you've saved, with filters and sorting.
- **Franchises** puts Marvel, Star Wars, Bond and more in watch order, and tracks how far you've got.
- **Collections** show the other films in the set, such as every Thor film, on a film's page.
- **Spin** picks for you from a wheel you fill yourself.
- **Voice search** on phones, Android TV and the web.
- **Import** your list and history from Radarr, Sonarr and Plex.

### Phones and travel
- **Offline downloads** in 1080p or 720p on Android and in most browsers. What you watch offline
  syncs back later.
- **Mobile data limits:** a separate resolution and bitrate for when you're off Wi-Fi. Safari and Firefox can't
  tell, so there they apply whenever you're away from home.
- **Notifications** for new episodes, new seasons, digital releases and cinema releases on your list. Turn them on
  per device in Settings > Notifications. iPhones and iPads need WalkerFlix on the Home Screen first.
  With more than one profile turned on, each one says whose list it's from.

### Family
- **Profiles** each have their own list, history, settings and optional PIN.
- **Kids profiles** hide anything above the age level you pick. You can also hide single titles, allow one above
  the limit, remove search so they only get their list, or remove Spin and Franchises.
- **Lock a tablet to one profile** from the web app, or any device from the Admin page. Getting out takes your password.
- **Add to someone else's list** from any title.

### Sharing your server
- **Accounts** give other people their own sign-in and profiles. They use your services without seeing the keys.
  They can't point your server at addresses on your home network unless you allow it.
- **Limits** per account: top quality, speed per stream, and streams at once.
- **Admin page:** see who's watching and every signed-in device. See and change a device's quality
  at home and away, as a preference or a hard limit. Name it, turn off playing, lock it to one profile, or sign it out.
- **Stats** show who's watching what, and how it's being played.

### Keep on server
Saves a movie, season or show to your own drive in Radarr and Sonarr's folder layout, so Plex and Jellyfin see it
too. New episodes are added as they air, and it stops when space runs low. Add your folders under `volumes`
(user 1000 must be able to write to them):

```yaml
      - "/path/to/Movies:/media/movies"
      - "/path/to/TV shows:/media/tv"
```

All other options are in [`docker-compose.yml`](docker-compose.yml).

## Credits

Player pictures show [*Sintel*](https://durian.blender.org), © copyright Blender Foundation,
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

- **[InfiniDysk](https://github.com/infinidysk/infinidysk)** streams everything. Thank you to
  everyone who works on it. WalkerFlix is a separate project, so please report its problems here, not there.
- **[WalkerLab](https://github.com/jaso1000/WalkerLab)**: WalkerFlix began as a fork of it.
- [TMDB](https://www.themoviedb.org): titles, posters and dates. This product uses the TMDB API but is not
  endorsed or certified by TMDB.
- [MDBList](https://mdblist.com), [OMDb](https://www.omdbapi.com), [TheIntroDB](https://theintrodb.org) and [IntroDB](https://introdb.app): ratings and intro times.
- [FFmpeg](https://ffmpeg.org), [Media3](https://github.com/androidx/media) and
  [Jellyfin's decoder](https://github.com/jellyfin/jellyfin-androidx-media): video.

WalkerFlix includes no content. What you watch with it is your responsibility.
