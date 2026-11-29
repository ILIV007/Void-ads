/* Clipboard bridge.
   Borrowed pattern from AdsPower Assistant (REA: commands -> executeScript -> clipboard),
   including its Ctrl+Shift+4 / Ctrl+Shift+5 defaults. One scratch slot per identity, so a
   copy in identity A never lands in identity B by accident. */
(function () {
  const { api, getState, setState } = globalThis.VoidApi;

  const COPY = () => {
    const selection = String((window.getSelection && window.getSelection().toString()) || '').trim();
    const field = document.activeElement;
    const fieldValue = field && typeof field.value === 'string'
      ? String(field.value).substring(field.selectionStart || 0, field.selectionEnd || 0).trim()
      : '';
    const text = selection || fieldValue;
    if (!text) return '';
    const holder = document.createElement('textarea');
    holder.value = text;
    holder.setAttribute('readonly', 'readonly');
    holder.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.documentElement.appendChild(holder);
    holder.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    holder.remove();
    return ok ? text : '';
  };

  const PASTE = (text) => {
    const field = document.activeElement;
    const editable = field && (field.tagName === 'INPUT' || field.tagName === 'TEXTAREA' || field.isContentEditable);
    if (!editable) return false;
    if (field.isContentEditable) {
      return document.execCommand('insertText', false, text);
    }
    const start = field.selectionStart == null ? field.value.length : field.selectionStart;
    const end = field.selectionEnd == null ? field.value.length : field.selectionEnd;
    field.setRangeText(text, start, end, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  };

  async function activeTab() {
    const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
    return tab || null;
  }

  async function run(func, args, tabId) {
    const tab = tabId ? { id: tabId } : await activeTab();
    if (!tab || !tab.id) return null;
    try {
      const out = await api.scripting.executeScript({
        target: { tabId: tab.id, allFrames: false },
        func, args: args || []
      });
      return out && out[0] ? out[0].result : null;
    } catch (err) {
      return null;
    }
  }

  async function copyFromPage(tabId) {
    const text = await run(COPY, [], tabId);
    if (!text) return { ok: false, reason: 'nothing selected' };
    const stored = await api.storage.local.get(['scratch']);
    const st = await getState();
    const key = st.activeIdentityId || 'default';
    const scratch = Object.assign({}, stored.scratch || {}, { [key]: text });
    await setState({ scratch });
    return { ok: true, chars: text.length, identity: key };
  }

  async function pasteIntoPage(tabId) {
    const stored = await api.storage.local.get(['scratch']);
    const st = await getState();
    const key = st.activeIdentityId || 'default';
    const text = (stored.scratch || {})[key];
    if (!text) return { ok: false, reason: 'nothing remembered for this identity' };
    const ok = await run(PASTE, [text], tabId);
    return { ok: !!ok, chars: text.length };
  }

  function installMenus() {
    const items = [
      { id: 'va-copy', title: 'Void Ads: copy with this identity', contexts: ['selection'] },
      { id: 'va-paste', title: 'Void Ads: paste remembered text', contexts: ['editable'] },
      { id: 'va-hide', title: 'Void Ads: hide this element on this site', contexts: ['all'] }
    ];
    for (const item of items) {
      /* create() throws on a duplicate id; menus survive SW restarts, so no removeAll(). */
      try { api.contextMenus.create(item); } catch (_) {}
    }
  }

  globalThis.VoidBridge = { copyFromPage, pasteIntoPage, installMenus, activeTab };
})();
