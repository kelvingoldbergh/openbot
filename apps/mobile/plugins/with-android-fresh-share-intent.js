const { withAndroidManifest, withMainActivity } = require("expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");

const imports = `import android.content.Intent
import expo.modules.sharing.SharingSingleton`;

const dropBeforeCreate = "    dropReplayedShareIntent(savedInstanceState)";

const freshShareMembers = `  private val shareUnreadState = "run.openbot.mobile.SHARE_UNREAD"
  private var launchShareReplaced = false

  override fun onNewIntent(intent: Intent) {
    val normalized = rewriteProcessTextIntent(intent) ?: intent
    if (isShareIntent(normalized)) {
      launchShareReplaced = true
      setIntent(normalized)
    }
    super.onNewIntent(normalized)
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putBoolean(shareUnreadState, !launchShareReplaced && SharingSingleton.intent != null)
  }

  private fun isShareIntent(intent: Intent): Boolean =
    intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE

  private fun rewriteProcessTextIntent(source: Intent?): Intent? {
    if (source == null || source.action != Intent.ACTION_PROCESS_TEXT) return source
    val text = source.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim()
    if (text.isNullOrEmpty()) return source
    return Intent(Intent.ACTION_SEND).apply {
      type = "text/plain"
      putExtra(Intent.EXTRA_TEXT, text)
      addFlags(source.flags)
    }
  }

  private fun dropReplayedShareIntent(savedInstanceState: Bundle?) {
    val raw = intent ?: return
    val launch = rewriteProcessTextIntent(raw) ?: return
    if (launch !== raw) setIntent(launch)
    if (!isShareIntent(launch)) return
    val alreadyRead =
      if (savedInstanceState != null) !savedInstanceState.getBoolean(shareUnreadState, false)
      else (launch.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
    if (alreadyRead) setIntent(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER))
  }`;

/** @param {string} src @param {string} newSrc @param {string} tag @param {RegExp} anchor @param {number} offset */
function merge(src, newSrc, tag, anchor, offset) {
  return mergeContents({ src, newSrc, tag, anchor, offset, comment: "//" }).contents;
}

/** @param {string} contents */
function addFreshShareIntent(contents) {
  let next = merge(contents, imports, "openbot-fresh-share-imports", /^import android\.os\.Bundle\s*$/, 1);
  next = merge(next, dropBeforeCreate, "openbot-fresh-share-create", /^\s*super\.onCreate\(/, 0);
  return merge(
    next,
    freshShareMembers,
    "openbot-fresh-share-members",
    /^class MainActivity\s*:\s*ReactActivity\(\)/,
    1,
  );
}

/** @param {any} androidManifest */
function addProcessTextIntentFilter(androidManifest) {
  const mainApp = androidManifest.manifest.application?.[0];
  if (!mainApp?.activity) return androidManifest;
  const mainActivity =
    mainApp.activity.find((a) => a.$?.["android:name"] === ".MainActivity") ??
    mainApp.activity.find((a) => a.$?.["android:name"]?.endsWith(".MainActivity"));
  if (!mainActivity) return androidManifest;
  const filters = mainActivity["intent-filter"] ?? (mainActivity["intent-filter"] = []);
  const hasProcessText = filters.some((filter) =>
    filter.action?.some((action) => action.$?.["android:name"] === "android.intent.action.PROCESS_TEXT"),
  );
  if (!hasProcessText) {
    filters.push({
      action: [{ $: { "android:name": "android.intent.action.PROCESS_TEXT" } }],
      category: [{ $: { "android:name": "android.intent.category.DEFAULT" } }],
      data: [{ $: { "android:mimeType": "text/plain" } }],
    });
  }
  return androidManifest;
}

/** @type {import('expo/config-plugins').ConfigPlugin} */
module.exports = (config) => {
  const withManifest = withAndroidManifest(config, (mod) => {
    mod.modResults = addProcessTextIntentFilter(mod.modResults);
    return mod;
  });
  return withMainActivity(withManifest, (mod) => {
    if (mod.modResults.language !== "kt") {
      throw new Error("The fresh share intent plugin requires a Kotlin MainActivity.");
    }
    mod.modResults.contents = addFreshShareIntent(mod.modResults.contents);
    return mod;
  });
};
