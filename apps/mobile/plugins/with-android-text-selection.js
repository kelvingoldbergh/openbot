const { withMainActivity } = require("expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");

const imports = `import android.graphics.Rect
import android.view.ActionMode
import android.view.Menu
import android.view.MenuItem
import android.widget.EditText
import android.widget.TextView
import com.facebook.react.bridge.Arguments
import com.facebook.react.modules.core.DeviceEventManagerModule`;

const selectionMembers = `  private var openbotSelectionMessageId: String? = null
  private var openbotSelectionText: String? = null

  override fun onWindowStartingActionMode(callback: ActionMode.Callback?, type: Int): ActionMode? {
    if (callback is ActionMode.Callback2 && type == ActionMode.TYPE_FLOATING) {
      val wrapped = object : ActionMode.Callback2() {
        override fun onCreateActionMode(mode: ActionMode?, menu: Menu?): Boolean {
          val created = callback.onCreateActionMode(mode, menu)
          if (created) emitOpenBotTextSelection(window?.decorView?.findFocus())
          return created
        }

        override fun onPrepareActionMode(mode: ActionMode?, menu: Menu?): Boolean {
          val prepared = callback.onPrepareActionMode(mode, menu)
          emitOpenBotTextSelection(window?.decorView?.findFocus())
          return prepared
        }

        override fun onActionItemClicked(mode: ActionMode?, item: MenuItem?): Boolean =
          callback.onActionItemClicked(mode, item)

        override fun onDestroyActionMode(mode: ActionMode?) {
          callback.onDestroyActionMode(mode)
          clearOpenBotTextSelection()
        }

        override fun onGetContentRect(mode: ActionMode?, view: android.view.View?, outRect: Rect?) {
          callback.onGetContentRect(mode, view, outRect)
          emitOpenBotTextSelection(view)
        }
      }
      return super.onWindowStartingActionMode(wrapped, type)
    }
    return super.onWindowStartingActionMode(callback, type)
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

  private fun emitOpenBotTextSelection(view: android.view.View?) {
    try {
      val textView = view as? TextView ?: return
      if (textView is EditText) return
      val messageId = findOpenBotMessageId(textView) ?: return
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
      sendOpenBotSelectionEvent(messageId, selected, false)
    } catch (_: Throwable) {
    }
  }

  private fun clearOpenBotTextSelection() {
    try {
      val messageId = openbotSelectionMessageId ?: return
      openbotSelectionMessageId = null
      openbotSelectionText = null
      sendOpenBotSelectionEvent(messageId, "", true)
    } catch (_: Throwable) {
    }
  }

  private fun sendOpenBotSelectionEvent(messageId: String, text: String, ended: Boolean) {
    val reactApp = application as? com.facebook.react.ReactApplication ?: return
    val reactContext = reactApp.reactHost?.currentReactContext ?: return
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
