# Changelog

Every version of WalkerFlix, newest first. Downloads are on the [releases page](https://github.com/jaso1000/WalkerFlix/releases), from 0.3.79 on. Earlier versions were private, so their notes are here but their downloads aren't.

## 0.4.6 (2027-01-02)

Android phone and TV need the app update; the rest comes with the server.

### Changed

- **Top Picks for You only goes by what you've finished**, plus My List: a full movie, or at least one full episode of a show. Something you only started doesn't count, and isn't suggested.
- Samsung and LG: settings pages fill the screen, as on Android TV.

## 0.4.5 (2027-01-02)

The apps now match each other. Android phone and TV need the app update; the rest comes with the server.

### Changed

- **Top Picks for You is a better mix.** It goes by everything you've watched and listed, not just your newest titles, and one kind of film can't fill the row.

### Added

- Android phone and TV: **Sort titles into profiles** and **Lock this device to a profile** in Settings, and **Backups** and the Windows server's updates in Admin. Saving a backup to the device, and restoring from a file, are on phones only.
- Samsung and LG: **Posters** under More, a person's photos, and where a show is streaming.
- Holding a card opens its menu on category and person pages on the web, and has more in it on Samsung and LG.

### Fixed

- Buttons on settings pages are as wide as the cards around them, on every screen.
- A collection's banner shows more faces and less sky.
- Samsung and LG: after closing a menu, the remote can get back to the button that opened it.

## 0.4.4 (2027-01-02)

### Added

- **Collections.** A film that's part of a set, like the Thor films, says so on its page. Open it for every film in the order they came out, how far you've got and what's next. They come from TMDB by themselves. Kids profiles without Franchises don't get them.
- **Budget and box office** in a film's details, in US dollars.

## 0.4.3 (2027-01-02)

### Added

- **Search by actor.** Search finds people as well as movies and shows, in every app. Pick someone to see what they've been in. Kids profiles only find people known for something they can watch.

## 0.4.2 (2027-01-02)

Getting around with a TV remote. Android TV needs the app update; Samsung and LG (beta) get it with the server.

### Fixed

- **Rows remember your place.** Going down past a row and back up returns to the card you were on. Cast & Crew on Android TV went to the fourth person instead.
- The same for a title's buttons, seasons, scores and reviews, and for franchises, on Samsung and LG.
- Android TV: Down from a show's buttons always stops at the seasons, and Right at the end of a row stays there.
- Android TV: "Are you still watching?" always opens with Continue watching selected.

## 0.4.1 (2027-01-02)

TV fixes, mostly for Samsung and LG (beta). They come with the server, so there's nothing to reinstall on the TV.

### Fixed

- **LG: Back closes every pop-up.** Some, like Change Password, stayed open until you moved first.
- **No more bright line around the picture** at the top of a page.
- Back on a device in Admin, or on an account, goes back to the list instead of leaving the page.
- Menus start on the choice that's set, not on the first one.

## 0.4.0 (2027-01-02)

### Changed

- **Tidier Details on a TV.** Release dates, studio, language, country and themes are in three panels above the reviews, on Android TV, Samsung and LG. Scores and the network aren't repeated there any more.

### Fixed

- Samsung and LG (beta): the remote stops on Details instead of going past it.
- Android TV: going down to the reviews or More Like This starts on the first one.

## 0.3.100 (2027-01-02)

More Samsung and LG (beta) fixes, from watching on them with a real server. They come with the server, so there's nothing to reinstall on the TV.

### Fixed

- **A TV that says it plays Dolby, and can't, gets plain stereo.** It used to stop with "Playback stopped".
- Franchises, InfiniDysk and your lists start on the first item. The open menu was hiding it, so they started further along.
- Choose release starts on the first release instead of the way back.
- On Home, the logo of the title before could show for a moment.

## 0.3.99 (2027-01-02)

Samsung and LG (beta), after going through every screen with the remote. These come with the server, so there's nothing to reinstall on the TV.

### Changed

- **Filters work with the remote.** Runtime, score and vote count have − and + buttons, and release dates are picked by year.
- Settings that do nothing on these TVs are gone: notifications, mobile data and matching the frame rate.

### Fixed

- **Back no longer goes straight to closing the app.** It goes Home first, then to the menu, then asks.
- Filters opened on the way out. It starts on the first choice now.
- After a spin, the remote is on Open instead of Edit.
- On a slower TV, a category could start on Filters instead of its first title.
- "No credits found" could show for a moment while someone's page was loading, on the web too.

## 0.3.98 (2027-01-02)

### Added

- **Backups.** Settings > Admin > Backups, in a browser. One is made every night, and one before each new version first runs. They hold every account, profile, list and setting, your service keys, watch history and stats.
  - **Restore** any of them. How things are now is saved first, so you can undo it. Everyone signs in again afterwards.
  - **Download** one, locked with a password you choose. It also moves everything to a new server, or between Docker and Windows.
  - **A second copy** can go to another drive: mount a folder as `/backups` in Docker, or pick one in the Windows installer.
  - Videos kept on the server and InfiniDysk's own settings aren't included. See [Backups](https://github.com/jaso1000/WalkerFlix#backups).

### Changed

- **People's pages start with what they're best known for**, on every app. Talk shows, one-off visits and small parts come later.
- **On TV, Cast & Crew starts with the cast**, then directors and writers. Someone who did both is there once.

### Fixed

- **Samsung and LG: Connect works with a plain address.** It ignored an address typed without `http://`. Install the app from this release over the old one.
- The server didn't start with your own encryption key and a data folder that wasn't there yet.

Update the server too: backups need it.

## 0.3.97 (2027-01-01)

### Added

- **Samsung and LG TV apps (beta).** Install files for both are with this release. They need a 2023 or newer TV and your own server, and haven't been tried on many TVs yet, so please say how yours goes. See [Samsung and LG TVs](https://github.com/jaso1000/WalkerFlix#samsung-and-lg-tvs-beta) for how to install them.
- **The TV layout in a browser.** Open `/tv` on your server's address to see it on a computer, using the arrow keys and Enter.
- **Films as they are on Samsung and LG.** Where the TV can play a file itself, it gets the original, with HDR and Dolby Digital untouched. Anything else is converted by the server.
- **Ratings on episode pages.** The same icons as films and shows, where there's a score for that episode.

### Changed

- **Stats for nerds is easier to read.** It's now under headings: File, Playing, Device and Connection. The same goes for the playback details in Stats.
- **More in it.** Whether the sound is passed through to your TV or soundbar, the file's tracks, when it ends, how long it took to start and, on Android, colour, heat and memory.
- **Notifications show WalkerFlix's own icon**, the walker, in place of a plain play button.

Update the server too: `/tv` and the Samsung and LG apps need it.

## 0.3.96 (2027-01-01)

### Added

- **Start over.** Part-way through a film or an episode, there's now a button beside Resume to play it from the beginning.
- **Every rating at the top of the page.** IMDb, Rotten Tomatoes' critics (tomato) and audience (popcorn), TMDB and Metacritic, each with its icon. On a phone or the web, press one to open it there.
- **Reviews.** What people wrote on TMDB, on every film and show. Press one to read all of it. Kids profiles don't get them.
- **What an age rating means.** Press PG-13, say, to find out. It also leads to Common Sense Media's guide for parents, by a code to scan on TV.

### Setting it up

For all the scores, get a free [MDBList key](https://mdblist.com/preferences/) and add it in **Settings** under MDBList. Update the server too. An OMDb key still works: it gives IMDb, Rotten Tomatoes' critics and Metacritic, and is where the scores of single episodes come from.

## 0.3.95 (2027-01-01)

### Changed

- **Alerts take you to the right season.** Tapping "Season 3 is out", or an alert about a new episode, opens the show with that season picked and its episodes on screen. Before, it opened at the top of the show's page, on whichever season you were up to.

## 0.3.94 (2027-01-01)

### Changed

- **Episode alerts come as soon as there's something to watch.** The server looks for a copy from the moment an episode could be out, wherever the show is from. Before, it waited out the evening in America, so an Australian show was told a day late. With no indexers set up it still goes by the date.
- **The Android app checks for alerts every 15 minutes** instead of every hour.

## 0.3.93 (2026-12-30)

### Changed

- **WalkerFlix blue throughout.** Details icons, rating stars, "Show All" and "See all" were still green in places.

## 0.3.92 (2026-12-30)

### Changed

- **Spin wheels leave out what isn't out yet.** When you edit a wheel, My List shows only titles you can watch at home. Untick **Released only** to see the rest.

## 0.3.91 (2026-12-30)

### Added

- **Streaming logos on TV.** "Also streaming on" now shows each service's logo. If you have its app on your TV, select the logo to open it.

### Changed

- **The spin wheel fills the screen** on phones, folds, tablets and computers, with bigger posters and sharper pictures where it stops.

## 0.3.90 (2026-12-30)

### Security

- **Other accounts can no longer point your server at your home network.** Services that an account adds itself, and imports from Radarr, Sonarr or Plex, must now be at an internet address. Accounts that use your services aren't affected.

### Added

- **Can reach my home network**, a switch for each account under **Settings > Accounts**. It's off to begin with. Turn it on for someone whose InfiniDysk or indexer runs in your home.

### Fixed

- The server now refuses "keep on server" requests for titles that don't exist.

## 0.3.89 (2026-12-30)

### Fixed

- An ad blocker that stops part of Google's casting script can no longer break the web player.

### Security

- **Groundwork for locking down the web app.** The server now tells browsers where its pages may load things from. For now it only notes in the server log what it would have stopped.

### Behind the scenes

- The old TV app and other unused code are gone. The phone and TV apps are the same as in 0.3.88.
- The web and server tests are now in the repo and run on every change, with a code scan every week.

## 0.3.88 (2026-12-30)

### New

- **InfiniDysk on Windows (beta).** The Windows installer can now set it up too, already connected, so one PC is all you need. If you have the Windows server already, run the new installer and choose "Install it on this PC".

### Security

- Went through GitHub's code scanner. A signed-in account can no longer freeze the server with an oddly long address.

## 0.3.87 (2026-12-30)

### New

- **Windows server (beta).** An installer for running the server without Docker, which updates itself from Settings > Admin. InfiniDysk still needs a Linux machine or NAS.

### Fixed

- **Voice search on a TV** hears you inside the app, and shows the words as you say them. Google's page could stay open until you pressed Back. It asks to use the microphone the first time.

### Changed

- **Clearer update notification** on phones: "New update available".

### Security

- Updated the web app's packages, clearing every open alert.

## 0.3.86 (2026-12-30)

### Changed

- **Double-tap to skip** on phones, tablets and the web shows just the slim timeline, as on a TV, instead of all the controls or nothing.

### Fixed

- **Left on the TV's Stats page** opens the menu, instead of jumping up to the tabs.

## 0.3.85 (2026-12-30)

### Fixed

- **"Playback stopped" on some phones.** When the device's own decoder breaks on a file's sound, the app now decodes the sound itself and carries on from the same spot.
- **Closing a video while it was loading** could leave the server converting it, taking up a place in your streams.
- **Signing in as someone else** after being signed out could show the last account's list for a moment, and send them its unsent changes. The web app could do the same between profiles.
- **Losing the connection** could put your section names and order back to the defaults.
- **Switching seasons quickly** could show "No episodes listed", or another season's episodes on the web.
- **The Notifications page** says when Android is blocking them.
- Older search results no longer replace newer ones in the web app.

### Changed

- **Quicker to open** a profile in the phone and TV apps.
- **Less battery** while downloads wait for Wi-Fi.
- Tablets say "this device" instead of "this phone".

### Security

- An indexer's key is only ever sent to that indexer's own site.
- Changing a password is limited to 10 tries in 15 minutes.

## 0.3.84 (2026-12-30)

### Added

- **AirPlay** from the web app in Safari, on iPhone, iPad and Mac, to an Apple TV or a TV with AirPlay. The button is at the top of the player. The TV gets up to 1080p with stereo sound, and has to be able to reach your server's address by itself.

## 0.3.83 (2026-12-29)

### Fixed

- **Freezing part-way on iPads and iPhones** should no longer happen. Safari can throw away video it has loaded but not shown yet, so it's now given less at a time.
- **The web player gets itself going again** when it's stuck with more video loaded: from the same spot, and with the server converting it if it sticks there twice.

### Changed

- **Stats for nerds and the Stats page say where a video comes from**: the server's drive, or Usenet.

## 0.3.82 (2026-12-29)

### Changed

- **The Admin page counts devices, not sign-ins.** Signing in again on the same device takes the old entry's place, and keeps its name, limits and notifications. A different browser on the same device still counts as its own.
- **Sign out old ones together.** One button signs out the sign-ins that are left over, or haven't been used for a week. Blocked devices stay.

## 0.3.81 (2026-12-29)

### New

- **An Admin page** in Settings, on the web, phones and TVs. It shows who's watching, how much drive space is left, and every device that's signed in. Accounts, Kept on Server and the other server settings are in there now too.
- **Settings for each device.** See what's set on it, and change it from here: top quality and bandwidth (with separate ones for away from home) and avoiding DTS. What you set is used instead, and the device shows it as set by the admin. You choose whether it's a preference, which still plays something bigger when that's all there is, or a limit, where the server shrinks it to fit.
- **More for each device.** Give it a name, turn off playing, lock it to one profile, or sign it out.
- **You can see when something's saved on the server**, on the page of a movie, show or episode, with how far along it is.
- **Type a PIN with the remote's number buttons** on a TV.

### Changed

- **Kept on Server** shows posters. A show opens into its seasons and their episodes, and you can stop keeping a single season.
- Settings has far less to read and is in a more sensible order. A device locked to a profile no longer shows settings it can't use.

Update the server and the apps together. The Admin page only shows and changes a device's own settings once it has the new app.

## 0.3.80 (2026-12-29)

### New

- **Notifications say whose list they're from** when a phone or browser has them turned on for more than one profile. The same news from two lists comes as one notification with both names.

### Changed

- The README points to [WalkerLab](https://github.com/jaso1000/WalkerLab) if you already run Sonarr and Radarr.

Update the server too: the names come from there.

## 0.3.79 (2026-12-29)

### New

- **Limits for mobile data.** Settings > Playback & Quality has a separate resolution and bitrate for when you're off Wi-Fi, on Android and the web. They can be set for a kids profile or for one device too.
- **Notifications.** Settings > Notifications tells you when something on your My List comes out: new episodes, new seasons, digital releases and cinema releases. Works in browsers over https, on iPhones and iPads from the Home Screen, and in the Android phone app.
- **App Updates.** Settings > App Updates in the Android phone and TV apps shows what's new and installs it.

### Changed

- A shorter, clearer README with step-by-step setup.

The first public release. Update the server too: notifications need it.

## 0.3.78 (2026-12-28)

### New
- Quality limits for one device: Settings > Playback & Quality > Use these limits on > This device only. For a kids profile, use Manage profiles > their profile > Quality on this device.
- Settings is grouped better, and Edit profile is much shorter, with everything for kids together under Kids settings.

### Fixed
- Tapping Home in the nav bar now always clears the search on Home. Back from a title still keeps it.

## 0.3.77 (2026-12-28)

### Kids profiles
- New: Allow everything on their list, on Edit profile. Lets a kids profile open and play what's already on its My List, even if it's rated above them. Useful after lowering their rating.

### Web
- iPads, iPhones, Macs and other browsers that can play HEVC now get 1080p HEVC as it is, with only the sound converted. 4K and HDR are still converted there unless you pick Original.
- If a browser can't show it after all, it switches to the converted version by itself.
- Stats for nerds now shows what the server is really sending.

## 0.3.76 (2026-12-28)

### Kids profiles
- **Fixed: search in the web app showed titles above a kids profile's rating.** They're left out now, artwork included. The phone and TV apps already did this.
- Fixed: opening or refreshing a title's page in the web app could skip the rating check.
- You can now add a title rated above a kids profile with Add to someone else's list. It warns you first, and then that profile can find and play that one title. Hide from kids takes it away again.

Update the server, and the phone and TV apps too: older ones won't open a title you've let through.

## 0.3.75 (2026-12-28)

### iPad and Safari
- Films and episodes should start playing by themselves in Safari, instead of sitting paused until you press play.

### Sidebar
- The web app remembers whether you expanded or shrunk the sidebar, separately on each device.

Updating the server is enough. The phone and TV apps have no changes.

## 0.3.74 (2026-12-28)

### Take Spin or Franchises away from a kids profile
- Edit a kids profile and you'll find Spin and Franchises there. Tap one, then **Remove it**, and it's gone from that profile's menu on the web, phone and TV. Put it back the same way.

Update the server and the apps: an older app still shows them.

## 0.3.73 (2026-12-28)

### Casting to a Nest Hub from the web
- Casting from the web app to a Nest Hub or other smart display now works. They only play 720p, and the server now spots them by itself, whichever app the cast comes from.
- If any other screen refuses 1080p, the web app is more dependable at trying again in 720p.

Updating the server is enough. The phone and TV apps have no changes.

## 0.3.72 (2026-12-28)

### Plays on iPhones
- Films wouldn't start in Safari on an iPhone. The web app now plays them the way iPhones need. iPads and computers are as before.
- A film paused for a long time no longer gives up when the browser's video memory is full.

### Casting to a Google Nest Hub
- Nest Hubs and other smart displays can only play **720p**, so 1080p failed on them. The phone app now sends those 720p straight away.
- Anything else that refuses 1080p is tried again in 720p by itself, from the phone app and the web.

Update the server and the phone app.

## 0.3.71 (2026-12-28)

### Hide a title from the kids
- **More > Hide from kids** on any movie or show, then pick which kids profiles. It disappears for them everywhere, whatever its rating: their list, search, Discover, franchises and wheels.
- Nothing is lost. Show it again from the same place, or from the profile's **Hidden titles** when editing it.

### Cast to a Chromecast
- A **cast button in the player**, in the Android phone app and in Chrome or Edge on the web. It carries on from the same spot, with nothing to install on the TV.
- A bar at the bottom of the app is the remote: pause, skip, audio, subtitles, next episode, stop. Progress saves as usual, and the next episode starts by itself.
- It plays in 1080p with stereo sound. The web app has to be opened over HTTPS, and Safari (any iPhone or iPad) can't cast.

Update the server too: both need it.

## 0.3.70 (2026-12-27)

**Episode pages**

- A clear **Go to Season** button, full width on phones and the web, and in the row of buttons on TV.
- **Keep on server** is now its own button.
- My List is gone from episodes. It's for whole shows, so it's on the show's page.

Everything in 0.3.69 is included. Update the server along with the apps.

## 0.3.69 (2026-12-27)

**Choose which release is saved on the server.** Keep on server now has "Choose a release to keep" for a movie, a single episode or a whole season. Choosing a different one later swaps the saved copy. If the one you chose doesn't work, it tells you instead of quietly taking another.

**Lock a tablet to one profile** (web app). Settings > Lock this device to a profile. It always opens as that profile, with no Settings, other profiles or Log Out until the account's password is entered. On an iPad, add WalkerFlix to the Home Screen first, then sign in and lock it from there.

**Kids profiles can be kept to their My List.** Edit the profile > What they can watch. There's no search or browsing, and they can't add to the list. You do, with Add to someone else's list.

**Episode pages have the missing buttons**: My List, More and a button to the season.

Update the server along with the apps: the new options need it.

## 0.3.68 (2026-12-27)

**Haptics feel the same everywhere** on phones and tablets.

- Swiping between tabs on InfiniDysk, and between photos, now taps like Stats does.
- Choosing something taps: filters, menu options, seasons, profile pictures and colours, PIN keys, wheel titles and the player's buttons.
- Adding to My List or marking something watched gives the firmer confirm wherever you do it, menus included. Before, only some buttons did.
- Just opening a page stays quiet.

The changes are only in the phone app. The TV app and server work as they did in 0.3.67.

## 0.3.67 (2026-12-27)

- **Safari no longer gets stuck buffering.** Safari kept downloading far more of a film than it could use, until the video and the pictures on the page stopped. The server now stays a little way ahead of what's been played and no further.
- **Stats by account.** A Usage by Account list shows how much each account watches. Tap one to see its profiles. The Who filter has all accounts, each account and each profile.
- **Adding to someone else's list** only shows profiles on your own account.
- **TV: the highlight stays put.** Take something off My List or Continue Watching and the highlight goes to the poster next to it, not the menu.
- **TV: episode descriptions.** With an episode highlighted, the description at the top of the show's page is that episode's.
- **Haptics on phones and tablets:** switching tabs, the A–Z slider, switches, skipping, My List, Watched and the Spin wheel. Your phone's touch feedback setting turns them on or off.
- **Stats for nerds says what happened to the sound**, such as DTS being converted on the device.

Update the server and the apps.

## 0.3.66 (2026-12-26)

- **Shared wheels stay within an account.** A shared Spin wheel now only shows for the other profiles on the same account. Before, every account on the server could see and change it.
- **Stats lists everyone.** The Person list now has every profile, even before they've watched anything. A viewing still goes into the history once it has played for a minute.
- **Users are now called Accounts** in Settings. An account signs in, and profiles live inside it. Nothing about existing accounts changes.

The fixes are in the server, so update that. The apps have the new wording.

## 0.3.65 (2026-12-26)

- **Stats for nerds now says what's happening with Dolby Vision** on phones and TVs, in the player and on Watching Now cards: playing as it is, being converted from disc format (profile 7 to 8), or playing as HDR10 because the device doesn't support it or converting didn't work.

Only the apps need updating for this one, if the server is already on 0.3.64.

## 0.3.64 (2026-12-26)

- **See everything about a stream.** On the Stats page, open a Watching Now card for the full stats for nerds: file, video, bit rate, audio, subtitles, buffering, dropped frames, stalls, connection, download speed and what the server is doing. It updates every 3 seconds. Works on the web, phone and TV.
- Watching Now shows when someone has paused or is loading, and their card goes as soon as they close the player.
- Opening the title is now a button inside the card.

This one needs both the server and the apps updated. Each device shows its details once it has this version.

## 0.3.63 (2026-12-25)

- **Accounts with limits can play anything.** They still get the best release that fits their quality and bandwidth. When nothing fits, the server now converts the video down to fit, on the web, phone and TV. Skipping, resuming, languages and text subtitles all work.
- Choose release shows those accounts the bigger releases too, marked as converted.
- Subtitles stored as pictures, as on discs, aren't available in the apps while converting.
- Fixed a rare crash that could happen while the app was switching pages.
- **One version number for everything:** the phone app, TV app, web app and server.

This one needs both the server and the apps updated.

## 0.3.62 (2026-12-25)

- **The TV app asks who's watching every time.** It asks when you open it, when you come back after Home, and when the TV has been turned off and on. The last profile is already selected, so OK carries on.
- It doesn't ask after a screensaver or voice search, or if there's only one profile without a PIN.
- A profile's PIN is asked for each time, even if it was the last one used.

Only the TV app changes. Phones still open the last profile, and the server can stay on 0.3.61.

## 0.3.61 (2026-12-25)

- **The right episode for shows that are numbered differently.** Some shows, Pokémon above all, are split into seasons differently depending on who's counting, so S2 E4 could play another episode. Episodes are now matched by name as well as number, in Play, Choose release, season packs and Keep on server.
- When the numbers look wrong, releases are also searched for by the episode's name.
- Another show with a similar name, like Pokémon Horizons, is no longer picked.
- If the wrong episode was remembered from last time, the right one is looked for instead.

A release that doesn't say its episode's name can't be checked, so it's only used when nothing better is found.

The fix is in the server, so update that. The apps work the same as 0.3.60.

## 0.3.60 (2026-12-25)

- **The next episode pop-up works with the remote straight away (TV).** When it appears, Play now is already selected. Left and right move between Play now and Hide, and OK presses the one you're on. Back still hides it, and up or down still brings up the player controls.
- If the player controls are already on screen when it appears, your place there is kept.

Only the TV app changes, so the server can stay on 0.3.59.

## 0.3.59 (2026-12-25)

- **Theme music is gone.** The setting and the clips on movie and show pages have been taken out. If you had it on, there's nothing to do.
- **New shows appear on time.** On phone and TV, a show in My List that premieres today now reaches Continue Watching from midnight your time, not late in the morning.
- Everything else is as it was in 0.3.58, including Dolby Vision for remuxes.

## 0.3.58 (2026-12-25)

- **Remuxes play in Dolby Vision on more devices.** 4K Blu-ray remuxes use a kind of Dolby Vision that many TVs and projectors don't accept, so WalkerFlix played them in HDR10. It now converts them as they play, the same way Plex does. The picture itself isn't touched.
- **HDR10 is still there as a backup.** If a film can't be converted, or your device won't play the result, WalkerFlix switches to HDR10 by itself.
- Devices that already play Blu-ray Dolby Vision directly carry on as before.

Only the apps changed, so the server can stay on 0.3.57.

## 0.3.57 (2026-12-25)

- **New shows pop up when they premiere.** A show in My List that you haven't started goes to the front of Continue Watching the day it premieres, ready to play. It stays for 30 days, or until you start it or remove it.
- **Theme music.** Open a movie or show and hear a quiet 30 seconds from its soundtrack. It's off to begin with: turn it on in Settings > Playback & Quality > Theme music. It's saved to your profile, stops when you leave the page or press Play, and stays silent for titles without a soundtrack to be found. **It needs the server on 0.3.57 too.**
- **How long it's been in cinemas.** The "Only in theatres" banner now says since when, for example "In cinemas since 18 Dec 2026 (7 days)", using your own country's date when there is one.

## 0.3.56 (2026-12-25)

- **Dolby Vision remuxes that never started.** On devices that can't play the Blu-ray disc version of Dolby Vision, some remuxes sat on "buffering". They now play there in HDR10, still in 4K. Devices that can play it keep Dolby Vision.
- **Freezes on films with a lot of subtitles.** The app decoded every subtitle track in the file, even ones that were off, which could stall films with a lot of them. Now it only decodes the one you've picked.
- **More room for big films.** The app can use more memory for high-quality releases.
- **New sorting: Recently released.** In Movies and TV Shows, on web, phone and TV. Movies go by when they came out to watch at home, shows by their latest episode.
- **New episodes show up on the day.** A show that premiered today could stay out of New Episodes until the next day.

## 0.3.55 (2026-12-25)

- **Security updates.** 24 packages behind the web app now have their latest security fixes. Most are only used while building it.
- The Windows installer script now uses Node 24.24.0.
- Nothing else changes on phone or TV.

## 0.3.54 (2026-12-25)

- **Releases without English audio are skipped.** Play now checks a release's sound before starting it, and moves on to the next one if it isn't in your language. If none has it (some films were never dubbed), the best release plays anyway.
- **New setting: Audio language**, under Settings > Playback & Quality. English to begin with, another language, or Any to turn the check off. Each profile has its own.
- A release you pick yourself with Choose release always plays. The ones passed over are marked there, such as "No English audio".

## 0.3.53 (2026-12-25)

**Android TV**
- A bigger logo on the TV's home screen: larger icon and name, no tagline.

## 0.3.52 (2026-12-25)

**Android TV**
- While Skip Intro is showing, Up or Down takes you to Pause and the other controls. OK still skips for the first 10 seconds, then the button hides and OK opens the controls as usual.
- Turning the TV off, or leaving the app, now saves your spot and closes the player completely. When you come back you're on the title page, ready to resume. Pausing long enough for a screensaver still keeps your film open.
- Something still loading when the TV is turned off no longer starts by itself later.

**Kids profiles, everywhere**
- Hold Play, an episode or a Continue Watching card to get Choose release. It isn't shown otherwise.
- The web title page no longer shows kids a Releases button that didn't work.

**Phones and web**
- Going back from Downloads returns you to the page you were on, instead of Home.

## 0.3.51 (2026-12-25)

**Stats**
- Watch history is now kept forever. It used to drop the oldest plays after 20,000.

## 0.3.50 (2026-12-24)

**Everywhere**
- Home has a Genres row under Studios: Action, Adventure, Animation, Comedy, Crime, Documentary, Drama and more. Each opens the most popular titles in that genre, with filters and a switch between movies and TV where it has both.
- Kids profiles don't get Horror.

## 0.3.49 (2026-12-24)

**Web app on iPad and iPhone**
- The full screen button now works when WalkerFlix is saved to the Home Screen. It opens Apple's own video player, which hides the status bar, and your subtitles go with it.

**Everywhere**
- "Who's watching?" has a small Add profile button next to Manage profiles, so your profiles sit in the centre. Phone browsers show two across.

## 0.3.48 (2026-12-24)

**Android TV, phones and tablets**
- If the player gets stuck "buffering" with plenty already loaded, such as after Skip intro, it restarts itself from the same spot after a few seconds.
- If a release never starts, the player moves on to the next one by itself after about 30 seconds. If you picked the release, or were already watching, it asks you to try another one.

The web app is unchanged.

## 0.3.47 (2026-12-24)

**Kids profiles**
- Kids profiles now go by your own region's ratings first. Before, a film rated PG-13 in the US but M in Australia could get through in Franchises, Discover, search and title pages.
- In Franchises, anything rated too high is greyed out with a lock and can't be opened. It's left out of the watched count, Up next and "Add all to My List".
- Horror franchises aren't shown on kids profiles at all.
- The Android apps work out your region from the time zone, not the phone's language.

## 0.3.46 (2026-12-24)

### Tidier movie and show pages on TV

- **The same banner as Home** on movie, show and episode pages: the whole picture at the top right, instead of one zoomed to fill the screen.
- **Smaller buttons, seasons and episode cards**, so more fits.
- **Read the whole overview:** when it's cut short, press Up from the buttons, then OK.
- **A thinner white outline** around whatever is selected.

The phone app has no changes of its own in this version.

## 0.3.45 (2026-12-24)

### Better pictures in Continue Watching

- The wide cards now use wide pictures, with the title on them where there is one, instead of a cropped poster. No more heads cut off.
- On TV, phone and the web.

## 0.3.44 (2026-12-24)

### Fixed

- **Missing titles in the TV and phone apps.** Some title logos, such as Killing Eve's, are a kind of file Android can't open, which left a gap in the Home banner, on title pages and in the player. The apps now get a copy they can open.
- If a logo ever won't load, the title is shown in words instead.

## 0.3.43 (2026-12-24)

### More on the TV screen

- **Everything on TV is 10% smaller**, menus and the player included, so more fits.
- **Home shows about seven posters across**, and TV Shows and Movies are seven across to match.
- **Continue Watching** has its progress bar inside the picture again.
- **Names and the line under them** sit closer together on every card.

### Fixed

- Franchises said it needed a TMDB key on profiles that share another profile's services. This one is fixed on the server. Importing from Plex had the same problem.

The phone app has no changes of its own in this version.

## 0.3.42 (2026-12-24)

### Franchises

A new section on TV, phone and web that lays out big series in the order to watch them.

- **32 franchises**, including Marvel, DC, the Arrowverse, Star Wars, Star Trek, Doctor Who, Bond, Harry Potter, The Matrix and Toy Story.
- **Pick your order**: release, story, or favourites like Machete order, split into chapters.
- **Your progress**: ticks from each profile's own history, and Up next to play or resume where you are.
- **Split seasons**: the Arrowverse is cut at its crossovers, so each one plays in one go.
- **Add all to My List** in one press, and a countdown to what's still to come.
- **Kids profiles** only see what suits their age limit.

The server needs this version too. On a phone, Franchises is under More.

## 0.3.41 (2026-12-24)

### New
- **Avoid DTS**, for a soundbar or TV that can't play it: Settings > Playback & Quality > Sound on this device (Android TV and phone). Play picks releases with other sound. If DTS is all there is, the app converts it so you still hear it. It stays on that device and is off to begin with.
- **Episode ratings**: an episode's page shows its own content rating and IMDb score. Needs an OMDb key; without one you see the show's rating.

### Changed
- Android TV: the big banner on Home shows the content rating.
- Android TV player: rewind, play/pause and forward come before the time and when it ends.

Avoid DTS works best with the server on 0.3.41 too.

## 0.3.40 (2026-12-24)

### New
- **Content ratings** (M, PG-13, TV-MA and so on) show next to the year on every movie and show page, on TV, phone and web. It's your region's rating, or the US one if there isn't one.

## 0.3.39 (2026-12-24)

### Changed
- **Watch Stats count only real watching time.** Each player now times how long the video is really playing, so pauses, loading and skipped parts never count, and downloads watched offline are counted in full once they're sent.

Viewings already recorded keep the times they had. Update the server and the TV and phone apps to 0.3.39: until an app is updated, the server estimates its times.

## 0.3.38 (2026-12-24)

### Fixed
- **Watching downloads in the browser**: pressing Play could do nothing if the browser still had an old copy of one of the player's files. The player now copes with that, and browsers are told not to keep old copies.
- **TV**: the buttons on a title's page fit on the screen again, and the outline around Play is no longer cut off.

### Changed
- **One row of buttons on a title's page**: on phone and web it's Play, then Releases, My List, Watched, Download and More. The full-width cards are gone, and Download shows how it's going.
- **More** holds Keep on server and Add to someone else's list, and Posters on TV.
- **Hold My List** (hold OK on a TV, right-click on a computer) to add a title to someone else's list, for profiles allowed to.

The browser fix needs the server updated to 0.3.38.

## 0.3.37 (2026-12-24)

**Add to other people's lists** (web, phone and TV)
- "Add to someone else's list" on a title's page ("Add for others" on TV), and in the menu when you hold a card.
- The admin's own profile can always do it. Turn it on for anyone else in Settings > Add to Others' Lists.
- It only adds, never removes. A kids profile's list refuses anything rated above its level.

**Watching offline on the web**
- The offline player now looks and works like the normal one: same layout and icons, chapters, skip intro, up next, "Are you still watching?", double-tap to skip, the settings menu and stats for nerds.
- It uses your profile's subtitle and auto-play settings. Changes made offline are sent when you're back.
- Dragging along the timeline shows a preview picture.
- Videos downloaded before this version should still play, without the logo and chapters. Download them again to get those.

Update the server along with the apps: both of these need it.

## 0.3.36 (2026-12-24)

**Users and limits**
- Settings > Users adds sign-ins for other people. They set up their own profiles and play through your services without seeing your keys.
- Limit each one's top quality, top speed and streams at once. The server enforces it in every app.

**Watching offline**
- Android phone and tablet: Download a movie, a season or an episode in 1080p or 720p. It carries on after a lost connection, and waits for Wi-Fi unless told otherwise.
- What you watch without internet syncs back to the server later. If another device has got further since, that one wins.
- Web: works too, from the https address only. Keep WalkerFlix open while it downloads.

**Keep on server**
- Save a movie, a season, a whole show or only new episodes to your drive, so it doesn't depend on staying on Usenet. New episodes are fetched by themselves.
- Files go in the folders Radarr and Sonarr use. Give the container those folders first: see "Keeping things on the server" in the README.

**Stats**
- Swipe between the tabs, and the page uses the whole width on a big screen.

Update the server along with the apps: the new features need both.

## 0.3.35 (2026-12-23)

**Play keeps trying**
- Play works down every suitable release until one plays, instead of giving up after 3, and shows how far it's got.
- It stops early only if InfiniDysk itself is failing or releases keep being too slow to load, and tells you why nothing worked.

**Failed releases are remembered**
- Choose release marks the ones that didn't work, when and why ("Didn't work 3d ago: Missing pieces"). Play skips them; you can still pick one yourself.
- If a video stops partway, "Try another release" marks it and carries on from the same spot. On TV and phone, a file that's damaged from the start is skipped by itself.

**Player**
- The episode name, "Ends" time and clock are bigger, bolder and white with a shadow, so they're readable over bright scenes.

## 0.3.34 (2026-12-23)

**Top Picks for You**
- Uses My List as well as what you've watched, about half and half. It never suggests something you've already listed, started or watched.
- Has its own See all page that loads more as you scroll, with a button for movies, TV shows or both.

**Web**
- Trending, Popular, Upcoming and streaming service pages now have the movies / TV shows / both button too, as the apps do.

## 0.3.33 (2026-12-23)

**Android TV**
- Rows no longer bounce as you move along them.
- Back from TV Shows, Movies or any other section goes to Home instead of closing the app.
- Continue Watching uses the wide cards from phone and web. OK opens the movie, or the show with that episode selected, instead of playing straight away. Hold OK for Resume/Play.
- A show's title, buttons, seasons and episodes all fit on one screen.
- Text under posters is no longer cut off at the bottom on actor pages, Home and the TV Shows and Movies lists.

**Everywhere**
- Hold an episode in Continue Watching or New Episodes to choose a release for that episode.

## 0.3.32 (2026-12-23)

**Stats is now in the nav bar**, on the web app, phones, tablets and Android TV.

- The admin's own profile always has it. On phones it gets a fifth spot in the bar, so nothing moves into More.
- **Settings > Who Can See Stats** turns it on for other profiles and accounts. Kids profiles never see it.
- Move or rename it in Settings > Section Order, like any other section.

## 0.3.31 (2026-12-23)

**Watch Stats** (Settings > Watch Stats, for the admin's own profile): who watched what, when and on which device, across every account and profile on the server.

- Watching now, most watched movies and shows, most active people and devices, and the most streams at once.
- Graphs by date, day of the week and time of day.
- Full history. Search for a movie, show or episode to see how many times it was played and by whom, or pick a person or a day.
- Kept encrypted on the server: under 1 KB per viewing, 20,000 at most (about 20 MB).

Recording starts when the server is updated. Older apps are counted too, as "Android app"; this version gives the device's name.

## 0.3.30 (2026-12-23)

- English audio and English subtitles are now the default for every profile that hasn't chosen its own. Before, you got the file's own default audio, and subtitles only for foreign parts.
- A choice made in the player or in Settings > Playback & Quality is still remembered for that profile, on every device.
- Web: opening the player or settings directly now waits for your profile, so your own subtitle choice is always used.

## 0.3.29 (2026-12-23)

- TV app: some 4K TVs are now recognised as 4K. They were taken for 1080p, so Play picked 1080p releases over 4K ones.
- Stats for nerds shows the TV's real screen size.

The web app and server are the same as 0.3.28 apart from the version number.

## 0.3.28 (2026-12-23)

**Faster Home and profile switching**
- The server now sends all its TMDB requests over one shared connection and remembers the answers for 10 minutes. Loading a profile's rows used to take 5 to 10 seconds, and sometimes failed with a 502.
- Web: each row on Home appears as soon as it's ready, and one that fails no longer hides the rest.
- If TMDB or the server hiccups, it's tried again before you see an error.

**Web**
- The slim sidebar shows your profile picture, like the Android app.

The apps are the same as 0.3.27 apart from the version number. Update the server to get the speed-up.

## 0.3.27 (2026-12-23)

**Local address at home**
- Settings > Connection > Local Connection Switching (TV and phone apps): add your server's address on your home network and the app uses it at home, and your main address everywhere else. It checks again each time you change network, and only uses the local address when your own server answers there. No location permission needed.
- Films in the apps now also play away from home, through the server, when InfiniDysk can't be reached directly.

**Sign in on TV with your phone**
- The TV's sign-in screen shows a QR code. Scan it, sign in on your phone and tap Sign in TV.

**TV player**
- OK opens the controls on the pause button; press it again to pause.
- The line shown while skipping is bolder, and also appears for the remote's fast-forward and rewind buttons.

The server needs updating to 0.3.27 too.

## 0.3.26 (2026-12-23)

**Sort titles into profiles (web)**
- Settings > **Sort titles into profiles** lists everything in the current profile's My List and watch history. Pick one or more profiles for each title, then press Apply.
- The My List entry and all the watch history go together. Pick the current profile too if you want to share a title instead of moving it.
- Your picks are remembered in that browser until you apply them, and the server saves a backup before each change.

The Android TV and phone apps work the same as 0.3.25, so there's no need to update them for this.

## 0.3.25 (2026-12-23)

**TV Shows and Movies**
- The pages are now titled "TV Shows in My List" and "Movies in My List" on web, phone and TV, with the count beside the title.
- New **Released** button next to Filters, on by default. It hides movies that are only in theatres or not out yet, and shows with no episodes out. Tap it to see everything. Anything you've started or watched always stays.

**Android TV**
- The white outline on a highlighted card no longer covers its blue progress bar.

## 0.3.24 (2026-12-23)

**Finished shows get their tick**
- Marking a season or whole series watched no longer skips episodes that have no air date. Those left a finished show at "1 left" with no tick.
- If a show is stuck like that now, open it and choose Mark watched > Mark whole series watched once more.

## 0.3.23 (2026-12-23)

**Tablets and wide screens**
- The search bar in Movies and TV Shows now fills its row instead of stopping partway, on Android tablets and on web.

Nothing new for the TV app in this one.

## 0.3.22 (2026-12-23)

**Extra small subtitles**
- A new "Extra small" size in Settings > Playback & Quality, and in the player's gear menu, on TV, phone and web.

Update the server too, so the new size is saved.

## 0.3.21 (2026-12-23)

**No more long black screen on TV**
- Match frame rate is now off unless you turn it on. It made many TVs go black for a few seconds when a video started and when you left it.
- The setting is in Settings > Playback & Quality on TV, phone and web, and belongs to your profile. If you want it, turn it on once after updating.
- With it on, the TV no longer switches when its current rate already suits the video.
- Leaving a video shows the page you came from sooner.

Update the server too, so the setting is saved.

## 0.3.20 (2026-12-23)

**Know what's out yet**
- A movie's page now says "Only in theatres" above Play when it has no digital or disc release yet, with the digital date if there is one.
- Movies and shows that haven't come out say "Not out yet", with the date if it's known.
- The same on TV, phone and web. Play still works.

**TV app**
- Back on Home goes to the top of the page (Continue Watching) first, and only leaves the app from there.

## 0.3.18 (2026-12-23)

Web app:
- Text colours match the Android app: grey for episodes and dates, blue for "You're on…", progress bars and filters.
- The search bar is full width on an unfolded phone.
- "You're on…" only shows when you're behind the newest episode.

The Android apps are the same as 0.3.17 apart from the version number.

## 0.3.17 (2026-12-23)

- Change the order of your profiles: Manage profiles, choose a profile, then Change order. It's the same order on every device.
- Phone: tapping a profile's name now works, not just its picture.

## 0.3.16 (2026-12-23)

### Spin
- A prize wheel, on web, phone and TV. Fill a wheel from My List or a search, then let it pick what to watch.
- Titles can come off the wheel once they're picked, and a wheel can be shared with the other profiles (never kids profiles).
- On phones, InfiniDysk moves into More to make room. You can change the order in Settings > Section Order.

### TV Shows and Movies
- Both sections are now a plain A to Z list of everything in My List, with filters and letters down the side, on TV, phone and web.
- A show's poster says how many episodes you have left.
- Search has its own full-width line on an unfolded phone.

### TV app
- No search bar on the pages; Search is in the side bar.
- Text under posters no longer gets cut off.
- Hold OK on Continue Watching to go to the season or the episode's details.

### Phone and TV apps
- Hold a title under More Like This, or on an actor's page, for its menu.

## 0.3.14 (2026-12-22)

**Episode pages match the movie page**
- On phone and web, an episode's description sits in the same Overview box as a movie's, and its guest stars and crew have a heading too.
- On phones, long guest lists show six people with a Show All button.

Update the server along with the apps to get this in the web app too.

## 0.3.13 (2026-12-22)

**A page for each episode**
- Full description, air date, length, rating, director, writers and guest stars, with Play, Choose release, Mark watched, and previous and next episode.
- Phone and web: tap an episode to open its page, or its picture to play it straight away. TV: hold OK and choose "Episode details".

**Holding a card on web works**
- Holding a card opens its menu with a mouse or by touch, and the menu stays open. Right-click opens it too.
- Holding a poster that isn't in your list offers "Add to My List".

**Home**
- The My List row is gone. Your list is under TV Shows and Movies.

Update the server along with the apps to get this in the web app too. Includes everything from 0.3.12, which wasn't released on its own.

## 0.3.11 (2026-12-22)

**Episode lists show air dates**
- Every episode on a show's page has its air date next to its length, on web, phone and TV. Episodes that aren't out yet still say "Airs" before the date.
- Web: dates no longer show a day early in the Americas.

Update the server along with the apps to get this in the web app too.

## 0.3.10 (2026-12-22)

**Mark a whole season or series watched**
- A show's page has a **Mark watched** button next to My List (or hold a season tab), for the chosen season or the whole series. It can mark them unwatched again too, after asking.
- Only episodes that are already out are marked, so new ones still turn up when they air. "Whole series" leaves specials out.

**Also**
- A show's Play button picks the same next episode as Continue Watching.
- On narrow phones the buttons under Play show their full labels.
- Long lists of watched changes are sent to the server in batches, so none are dropped.

Update the server along with the apps to get this in the web app too.

## 0.3.9 (2026-12-22)

**Continue Watching**
- Finish an episode and the next one goes to the front of the row. The row is now in the order you last watched things; before, next episodes sat behind everything you were partway through.
- Rewatching a show, or going back to an earlier episode, carries on from the one you just finished.
- Web: finishing the first episode of a new show no longer leaves the next one missing.
- Android phone and TV: a new first card no longer slips in out of sight to the left.

Update the server along with the apps to get this in the web app too.

## 0.3.8 (2026-12-22)

**Android phone and TV apps**
- Back clears a search first. With something in the search box on Home, TV Shows or Movies, Back empties it and returns to the top of the page, instead of leaving the page or the app.
- From a title opened in the results, Back returns to the results.

No server or web changes since 0.3.7.

## 0.3.7 (2026-12-22)

**Settings follow your profile**
- Everything on Playback & Quality now belongs to the profile and follows it onto every device: resolution and bitrate limits, auto-play, countdown, still watching, subtitles and audio language.

**Web app**
- Pop-ups look like the native app's: they slide up from the bottom, with icons, current values and Cancel.
- Settings has the native app's layout. Each service's on/off switch is now on that service's own page, and Section Order has a menu to move, rename or open a section first.

**Native apps**
- The InfiniDysk page now says which API key it needs (the admin key).

Update the server along with the apps: settings per profile need the 0.3.7 server.

## 0.3.6 (2026-12-22)

**New**
- **Are you still watching?** After 3 episodes start by themselves with nobody touching anything, playback pauses and asks.
- **Next episode settings** in Settings > Playback & Quality, per device: auto-play on/off, countdown, and how many episodes before asking (or never).
- **Bigger Up next card** with the next episode's picture.
- All TV shows and all movies in My List now default to A-Z.

**Fixed**
- Android apps: Trending, Popular, Upcoming and the other See all pages load again.
- Android apps: damaged parts of a file are skipped instead of stopping playback.

## 0.3.5 (2026-12-22)

**Web player fix.** Only the server and web app changed.

- **Playback no longer stops on a damaged frame.** Some Usenet copies have a bad frame here and there, and the browser would give up on the whole video ("Failed to execute 'appendBuffer'..."). The server now leaves those frames out.
- **Recovers by itself.** If the connection drops or the browser can't show part of a video, the player picks up where you were, converting the video if it needs to.
- On Wi-Fi, the player no longer says it's converting to 1080p when it's sending the original.

**Android TV and phone:** no changes. The APKs here are the same as 0.3.4 and still show that version, so there's no need to reinstall.

## 0.3.4 (2026-12-22)

**The Android TV and phone apps are now native** (Kotlin), rebuilt from scratch to be faster and much smaller: about 9 MB each, down from 45 MB (TV) and 118 MB (phone). They look and work like the old ones.

**Before you update:** the native apps always sign in to a WalkerFlix server, and it needs to be on 0.3.4 too. Using the app without a server is no longer supported.

**Android TV and phone**
- Player with the full settings menu: subtitle size, colour, style and position, stats for nerds, frame-rate matching (TV), chapters, seek previews, skip intro, up next.
- Phone: picture-in-picture, from its button or by leaving the app while something is playing.
- Phone: the nav bar becomes an icon rail or a full sidebar on bigger screens, and when you unfold or rotate.
- TV: Search at the top of the side rail.

**Web**
- Goes full screen as soon as you press Play.

**Everywhere**
- TV Shows and Movies show Continue Watching, then everything of that kind in My List.

## 0.1.4 (2026-12-22)

**Android TV fixes**
- **Remote during playback**: OK plays/pauses, left/right skip, up/down show the controls. (The app was ignoring button releases, which is how Android TV reports them.)
- **Sound**: DTS, DTS-HD and TrueHD now play on any TV - decoded on the device with FFmpeg (as Jellyfin and Wholphin do) when the TV can't decode them or take them through passthrough. Passthrough to a receiver/soundbar still comes first when it's supported.

## 0.1.3 (2026-12-22)

**Android TV**
- **Hero** at the top of Home, TV Shows and Movies: the focused title's artwork, logo, year, rating, runtime or seasons, genres and summary. Continue Watching shows where you're up to.
- **Remote works during playback**: OK pauses/plays, left/right skip, up/down bring the controls back (before, buttons did nothing once the controls hid).
- **Sound**: picks an audio track the TV can actually play (remuxes often lead with TrueHD/DTS, which played silently). If none in the file can play, it says so and suggests Choose release.
- **Sizes**: Who's watching and the player no longer look oversized.
- **Show page**: episodes are widescreen tiles with a watched tick and progress bar; Continue Watching posters get a progress bar.

## 0.1.2 (2026-12-22)

**Profile pictures**
- Manage profiles > a profile > **Change picture**: upload a photo (phone and web; it's cropped square and kept small, and shows on every device including the TV), pick one of 28 fun defaults, choose the colour behind it, or go back to just the initial.
- New profiles start with a random picture and colour.
- Pictures show on Who's watching, the sidebar profile button and the TV side menu.

The phone app only opens your photo library for this - no camera or microphone permission is added.

## 0.1.1 (2026-12-22)

**Continue Watching keeps up with your shows**
- After you finish an episode, the show stays in Continue Watching as **Up next · S1 E6** instead of disappearing.
- Finished a season? The show comes back as **New season · S2 E1** once the new season airs, ahead of your other up-next shows.
- Only for shows you watched in the last 60 days, or a new season that premiered after you last watched, so old shows you dropped don't come back.
- "Remove from Continue Watching" on one of these cards just hides that episode and keeps your history.

Also: the home-screen web app (iPhone/iPad and Android) now uses the WalkerFlix icon and name.

## 0.1.0 (2026-12-22)

The first version: stream movies and TV straight from Usenet through InfiniDysk, with its own player.

**Highlights**
- **Home**: My List and Discover in one page with search on top. Rows: Continue Watching, New Episodes / New Movies in My List, My List, Top Picks for You, Trending, New to Watch at Home (in your region), Popular, Coming Soon (next month, dated), Upcoming, Streaming Services and Studios.
- **Play** picks the best release for the device; **Choose release** for movies and single episodes.
- **Player**: chapters, seek previews, skip intro, up next, double-tap skip, subtitle styling, audio/subtitle delay (web), quality, picture-in-picture, stats for nerds, frame-rate matching on TV; controls stay clear of Android's navigation.
- **Profiles**: Who's watching picker, kids profiles (Little kids, Older kids, Pre-teens, Teens), PINs, shared services, per-device active profile.
- **Voice search** on phone, web (https) and Android TV, including the remote's search key and the TV's system search.
- Import history and list from Radarr, Sonarr and Plex.
- New WalkerFlix icon across the apps and the web app.
