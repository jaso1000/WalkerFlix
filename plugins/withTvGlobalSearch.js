// Android TV search integration (TV build only - app.config.js adds it for EXPO_TV=1):
// - the system search (home screen "Search" / the remote's mic) can find WalkerFlix titles: a
//   searchable config + TitleSearchProvider (modules/player-extras) declared on the manifest with a
//   TV-package authority, so it never clashes with the phone app on the same device;
// - MainActivity hands search intents and the remote's search key to JS (SearchBus): the key opens
//   WalkerFlix's own voice search while the app is open, and a picked result opens its page.
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod, withMainActivity, AndroidConfig } = require('expo/config-plugins');

const searchableXml = (authority) => `<?xml version="1.0" encoding="utf-8"?>
<searchable xmlns:android="http://schemas.android.com/apk/res/android"
  android:label="@string/app_name"
  android:hint="Search WalkerFlix"
  android:searchSettingsDescription="Movies and TV shows in WalkerFlix"
  android:includeInGlobalSearch="true"
  android:queryAfterZeroResults="true"
  android:voiceSearchMode="showVoiceSearchButton|launchRecognizer"
  android:searchSuggestAuthority="${authority}"
  android:searchSuggestIntentAction="com.jaso1000.walkerplay.OPEN_TITLE"
  android:searchSuggestSelection=" ?" />
`;

module.exports = function withTvGlobalSearch(config) {
  const pkg = config.android?.package ?? 'com.jaso1000.walkerplay.tv';
  const authority = `${pkg}.titlesearch`;

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'searchable.xml'), searchableXml(authority));
      return cfg;
    },
  ]);

  config = withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.provider = (app.provider ?? []).filter((p) => p.$['android:name'] !== 'expo.modules.playerextras.TitleSearchProvider');
    app.provider.push({ $: { 'android:name': 'expo.modules.playerextras.TitleSearchProvider', 'android:authorities': authority, 'android:exported': 'true' } });
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(cfg.modResults);
    main['intent-filter'] = main['intent-filter'] ?? [];
    main['intent-filter'].push({ action: [{ $: { 'android:name': 'android.intent.action.SEARCH' } }] });
    main['intent-filter'].push({
      action: [{ $: { 'android:name': 'com.jaso1000.walkerplay.OPEN_TITLE' } }],
      category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
      data: [{ $: { 'android:scheme': 'walkerplay' } }],
    });
    main['meta-data'] = (main['meta-data'] ?? []).filter((m) => m.$['android:name'] !== 'android.app.searchable');
    main['meta-data'].push({ $: { 'android:name': 'android.app.searchable', 'android:resource': '@xml/searchable' } });
    return cfg;
  });

  config = withMainActivity(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (src.includes('SearchBus')) return cfg;
    src = src.replace('import android.os.Bundle', 'import android.os.Bundle\nimport android.content.Intent\nimport android.view.KeyEvent\nimport expo.modules.playerextras.SearchBus');
    const methods = `
  // Android TV search hand-off (plugins/withTvGlobalSearch.js).
  override fun onStart() {
    super.onStart()
    SearchBus.fromIntent(intent)
  }

  override fun onNewIntent(intent: Intent) {
    SearchBus.fromIntent(intent)
    super.onNewIntent(intent)
  }

  // The remote's search key while WalkerFlix is open: WalkerFlix's own voice search.
  override fun onSearchRequested(): Boolean {
    SearchBus.emit(mapOf("kind" to "voice"))
    return true
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
    if (keyCode == KeyEvent.KEYCODE_SEARCH) {
      SearchBus.emit(mapOf("kind" to "voice"))
      return true
    }
    return super.onKeyDown(keyCode, event)
  }
`;
    const i = src.lastIndexOf('}');
    cfg.modResults.contents = src.slice(0, i) + methods + src.slice(i);
    return cfg;
  });
  return config;
};
