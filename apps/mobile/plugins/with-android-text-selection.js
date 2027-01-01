const { withMainActivity } = require("expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");

const imports = `import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.ActionMode
import android.view.Menu
import android.view.MenuItem
import android.view.ViewGroup
import android.widget.EditText
import android.widget.TextView
import com.facebook.react.bridge.Arguments
import com.facebook.react.modules.core.DeviceEventManagerModule`;

const selectionMembers = `  private var openbotSelectionMessageId: String? = null
  private var openbotSelectionText: String? = null
  private var openbotSelectionHandler: Handler? = null
  private var openbotSelectionPoller: Runnable? = null
  private var openbotActiveFloatingMode: ActionMode? = null
  private var openbotLastContentView: android.view.View? = null

  override fun onWindowStartingActionMode(callback: ActionMode.Callback?, type: Int): ActionMode? {
    if (callback != null && type == ActionMode.TYPE_FLOATING) {
      Log.i("OpenBotSelection", "onWindowStartingActionMode type=$type cb=\${callback.javaClass.name}")
      val wrapped = if (callback is ActionMode.Callback2) {
        object : ActionMode.Callback2() {
          override fun onCreateActionMode(mode: ActionMode?, menu: Menu?): Boolean {
            val created = callback.onCreateActionMode(mode, menu)
            if (created) {
              openbotActiveFloatingMode = mode
              emitOpenBotTextSelection(openbotLastContentView, "create2")
              startOpenBotSelectionPoller()
            }
            return created
          }

          override fun onPrepareActionMode(mode: ActionMode?, menu: Menu?): Boolean {
            val prepared = callback.onPrepareActionMode(mode, menu)
            emitOpenBotTextSelection(openbotLastContentView, "prepare2")
            return prepared
          }

          override fun onActionItemClicked(mode: ActionMode?, item: MenuItem?): Boolean =
            callback.onActionItemClicked(mode, item)

          override fun onDestroyActionMode(mode: ActionMode?) {
            stopOpenBotSelectionPoller()
            openbotActiveFloatingMode = null
            openbotLastContentView = null
            callback.onDestroyActionMode(mode)
            clearOpenBotTextSelection()
          }

          override fun onGetContentRect(mode: ActionMode?, view: android.view.View?, outRect: Rect?) {
            if (view != null) openbotLastContentView = view
            callback.onGetContentRect(mode, view, outRect)
            emitOpenBotTextSelection(view, "rect2")
          }
        }
      } else {
        object : ActionMode.Callback {
          override fun onCreateActionMode(mode: ActionMode?, menu: Menu?): Boolean {
            val created = callback.onCreateActionMode(mode, menu)
            if (created) {
              openbotActiveFloatingMode = mode
              emitOpenBotTextSelection(openbotLastContentView, "create")
              startOpenBotSelectionPoller()
            }
            return created
          }

          override fun onPrepareActionMode(mode: ActionMode?, menu: Menu?): Boolean {
            val prepared = callback.onPrepareActionMode(mode, menu)
            emitOpenBotTextSelection(openbotLastContentView, "prepare")
            return prepared
          }

          override fun onActionItemClicked(mode: ActionMode?, item: MenuItem?): Boolean =
            callback.onActionItemClicked(mode, item)

          override fun onDestroyActionMode(mode: ActionMode?) {
            stopOpenBotSelectionPoller()
            openbotActiveFloatingMode = null
            openbotLastContentView = null
            callback.onDestroyActionMode(mode)
            clearOpenBotTextSelection()
          }
        }
      }
      return super.onWindowStartingActionMode(wrapped, type)
    }
    return super.onWindowStartingActionMode(callback, type)
  }

  override fun onActionModeStarted(mode: ActionMode?) {
    super.onActionModeStarted(mode)
    if (mode?.type == ActionMode.TYPE_FLOATING) {
      openbotActiveFloatingMode = mode
      emitOpenBotTextSelection(openbotLastContentView, "started")
      startOpenBotSelectionPoller()
    }
  }

  override fun onActionModeFinished(mode: ActionMode?) {
    super.onActionModeFinished(mode)
    if (mode === openbotActiveFloatingMode) {
      stopOpenBotSelectionPoller()
      openbotActiveFloatingMode = null
      openbotLastContentView = null
      clearOpenBotTextSelection()
    }
  }

  override fun onPause() {
    stopOpenBotSelectionPoller()
    super.onPause()
  }

  override fun onDestroy() {
    stopOpenBotSelectionPoller()
    super.onDestroy()
  }

  private fun startOpenBotSelectionPoller() {
    stopOpenBotSelectionPoller()
    val handler = openbotSelectionHandler ?: Handler(Looper.getMainLooper()).also { openbotSelectionHandler = it }
    val runnable = object : Runnable {
      override fun run() {
        if (openbotActiveFloatingMode == null) return
        emitOpenBotTextSelection(openbotLastContentView, "poll")
        handler.postDelayed(this, 120L)
      }
    }
    openbotSelectionPoller = runnable
    handler.postDelayed(runnable, 120L)
  }

  private fun stopOpenBotSelectionPoller() {
    openbotSelectionPoller?.let { openbotSelectionHandler?.removeCallbacks(it) }
    openbotSelectionPoller = null
  }

  private fun findOpenBotMessageId(start: android.view.View?): String? {
    var current: Any? = start
    while (current is android.view.View) {
      val tag = current.getTag(com.facebook.react.R.id.view_tag_native_id) as? String
      if (tag != null && tag.startsWith("openbot-msg:")) {
        return tag.substring("openbot-msg:".length)
      }
      current = current.parent
    }
    return null
  }

  private fun validSelectedTextView(view: android.view.View?): Pair<TextView, String>? {
    val tv = view as? TextView ?: return null
    if (tv is EditText) return null
    val start = tv.selectionStart
    val end = tv.selectionEnd
    if (start < 0 || end < 0 || start == end) return null
    val messageId = findOpenBotMessageId(tv) ?: return null
    return Pair(tv, messageId)
  }

  private fun scanForSelectedTextView(root: android.view.View?): Pair<TextView, String>? {
    if (root == null) return null
    validSelectedTextView(root)?.let { return it }
    if (root is ViewGroup) {
      for (i in 0 until root.childCount) {
        scanForSelectedTextView(root.getChildAt(i))?.let { return it }
      }
    }
    return null
  }

  private fun emitOpenBotTextSelection(view: android.view.View?, source: String) {
    try {
      val match =
        validSelectedTextView(view)
          ?: validSelectedTextView(window?.decorView?.findFocus())
          ?: scanForSelectedTextView(window?.decorView)
      if (match == null) {
        if (source != "poll") {
          var anyNativeId = false
          var c: Any? = view ?: window?.decorView?.findFocus()
          while (c is android.view.View) {
            if (c.getTag(com.facebook.react.R.id.view_tag_native_id) != null) { anyNativeId = true; break }
            c = c.parent
          }
          Log.i("OpenBotSelection", "no-match src=$source view=\${view?.javaClass?.simpleName} focus=\${window?.decorView?.findFocus()?.javaClass?.simpleName} anyId=$anyNativeId")
        }
        return
      }
      val (textView, messageId) = match
      val raw = textView.text ?: return
      val start = textView.selectionStart
      val end = textView.selectionEnd
      if (start < 0 || end < 0 || start == end) return
      val lo = minOf(start, end).coerceIn(0, raw.length)
      val hi = maxOf(start, end).coerceIn(0, raw.length)
      if (lo >= hi) return
      val selected = raw.subSequence(lo, hi).toString().replace('\\u00a0', ' ').trim()
      if (selected.isEmpty()) return
      if (messageId == openbotSelectionMessageId && selected == openbotSelectionText) return
      openbotSelectionMessageId = messageId
      openbotSelectionText = selected
      Log.i("OpenBotSelection", "emit src=$source msgFound=true len=\${selected.length} range=$lo..$hi")
      sendOpenBotSelectionEvent(messageId, selected, false)
    } catch (error: Throwable) {
      Log.w("OpenBotSelection", "emit-error src=$source type=\${error.javaClass.simpleName}")
    }
  }

  private fun clearOpenBotTextSelection() {
    try {
      val messageId = openbotSelectionMessageId ?: return
      openbotSelectionMessageId = null
      openbotSelectionText = null
      Log.i("OpenBotSelection", "clear msgFound=true")
      sendOpenBotSelectionEvent(messageId, "", true)
    } catch (_: Throwable) {
    }
  }

  private fun sendOpenBotSelectionEvent(messageId: String, text: String, ended: Boolean) {
    val reactApp = application as? com.facebook.react.ReactApplication ?: return
    val reactContext =
      try {
        reactApp.reactHost?.currentReactContext
      } catch (_: Throwable) {
        null
      } ?: try {
        @Suppress("DEPRECATION")
        reactApp.reactNativeHost.reactInstanceManager.currentReactContext
      } catch (_: Throwable) {
        null
      } ?: run {
        Log.w("OpenBotSelection", "no-react-context ended=$ended")
        return
      }
    if (!reactContext.hasActiveReactInstance()) return
    val params = Arguments.createMap().apply {
      putString("messageId", messageId)
      putString("text", text)
      putBoolean("ended", ended)
    }
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("openbotTextSelection", params)
  }`;

/** @param {string} src @param {string} newSrc @param {string} tag @param {RegExp} anchor @param {number} offset */
function merge(src, newSrc, tag, anchor, offset) {
  return mergeContents({ src, newSrc, tag, anchor, offset, comment: "//" }).contents;
}

/** @param {string} contents */
function addTextSelection(contents) {
  const next = merge(contents, imports, "openbot-text-selection-imports", /^import android\.os\.Bundle\s*$/, 1);
  return merge(
    next,
    selectionMembers,
    "openbot-text-selection-members",
    /^class MainActivity\s*:\s*ReactActivity\(\)/,
    1,
  );
}

/** @type {import('expo/config-plugins').ConfigPlugin} */
module.exports = (config) =>
  withMainActivity(config, (mod) => {
    if (mod.modResults.language !== "kt") {
      throw new Error("The text selection plugin requires a Kotlin MainActivity.");
    }
    mod.modResults.contents = addTextSelection(mod.modResults.contents);
    return mod;
  });
