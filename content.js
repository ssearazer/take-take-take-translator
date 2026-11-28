(() => {
  const attrs = ["alt", "title", "placeholder", "aria-label", "aria-description", "aria-valuetext"];
  const skip = 'script,style,noscript,textarea,code,pre,[contenteditable]:not([contenteditable="false"]),[translate="no"],.notranslate,[data-player-label-name]';
  const profileSelector = 'a[href*="/users/"],a[href*="/@"],a[aria-label$=" profile" i],a[aria-label^="Профиль "]';

  function profileHandle(path) {
    const handle = path.match(/\/(?:users\/|@)([^/]+)\/?$/)?.[1];
    if (!handle) return "";
    try { return decodeURIComponent(handle); } catch { return handle; }
  }

  // Recent-game cards can render the opponent as plain text before "(rating)".
  function precedesRating(node) {
    const rating = /^\s*\(\s*\d{1,4}[?]?\s*\)/;
    if (/\(\s*\d{1,4}\??\s*\)\s*$/.test(node.data)) return true;
    let suffix = "";
    let current = node;
    for (let level = 0; current && level < 4; level++, current = current.parentElement) {
      for (let next = current.nextSibling; next; next = next.nextSibling) {
        if (next.nodeType === Node.COMMENT_NODE) continue;
        suffix += (next.textContent || "").slice(0, 32);
        if (rating.test(suffix)) return true;
        if (!/^\s*(?:\(\s*\d{0,4}\??\s*)?$/.test(suffix) || suffix.length > 32) return false;
      }
      if (current.nodeType === Node.ELEMENT_NODE && current.matches("a,button,li,article,tr,body")) break;
    }
    return false;
  }

  function isPlayerName(el, attr, text) {
    const link = el.closest(profileSelector);
    if (link && (!attr || attr === "alt" || attr === "title" || attr === "aria-label")) {
      if (attr === "alt" || text === link.textContent.trim() ||
          text === profileHandle(link.pathname || "")) return true;
    }
    const handle = profileHandle(location.pathname);
    return !!handle && (text === handle || text === handle + " · Take Take Take");
  }
  const notation = /^(?:(?:\d+\.{1,3}\s*)?(?:[KQRBN]?[a-h1-8]?x?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#!?]*\s*)+$/;
  const pending = new Map(), cache = new Map(), last = new WeakMap();
  let running = false;

  function interfaceText(text) {
    const exact = terms.get(text.toLowerCase());
    if (exact) return exact;
    let match = text.match(/^(.+) won as (white|black)$/i);
    if (match) return match[1] + " — победа " + (match[2].toLowerCase() === "white" ? "белыми" : "чёрными");
    match = text.match(/^(.+) profile$/i);
    if (match) return "Профиль " + match[1];
    const patterns = [
      [/^(\d+)h ago$/i, "$1 ч назад"], [/^(\d+)d ago$/i, "$1 дн. назад"],
      [/^(\d+)m ago$/i, "$1 мин назад"], [/^(\d+)h left$/i, "Осталось $1 ч"],
      [/^(\d+) min$/i, "$1 мин"], [/^Game (\d+)$/i, "Партия $1"],
      [/^Level (\d+)$/i, "Уровень $1"], [/^Rating:\s*([\d?]+)$/i, "Рейтинг: $1"],
      [/^(\d+) comments?\. Open discussion$/i, "Комментарии ($1). Открыть обсуждение"],
      [/^(\d+) reactions?\. See who reacted$/i, "Реакции ($1). Посмотреть, кто отреагировал"]
    ];
    for (const [pattern, replacement] of patterns) {
      if (pattern.test(text)) return text.replace(pattern, replacement);
    }
  }

  function inspect(node, attr = "") {
    const el = attr ? node : node.parentElement;
    if (!el || el.closest(skip) || el.isContentEditable) return;
    const source = attr ? el.getAttribute(attr) : node.data;
    const text = source?.trim();
    if (!text || !/[a-z]/i.test(text) || last.get(node)?.get(attr) === source ||
        notation.test(text) || /^(?:https?:\/\/|\S+@\S+\.\S+)|^(?:[a-h]|GM|IM|FM|CM|WGM|WIM|WFM|WCM|Take Take Take|Lichess|Chess960)$/.test(text)) return;
    const protectedName = () => isPlayerName(el, attr, text) || (!attr && precedesRating(node));
    if (protectedName()) return;
    const apply = result => {
      if (!result || !node.isConnected || (attr ? el.getAttribute(attr) : node.data) !== source) return;
      if (el.closest(skip) || protectedName()) return;
      const value = source.replace(text, () => result);
      if (!last.has(node)) last.set(node, new Map());
      last.get(node).set(attr, value);
      if (value === source) return;
      if (attr) el.setAttribute(attr, value);
      else node.data = value;
    };
    const parts = text.split(/(?<![\p{L}\p{N}_])(@[\p{L}\p{M}\p{N}_-]+)/u);
    if (parts.length === 1) return translate(text, apply);
    let remaining = parts.filter((part, i) => i % 2 === 0 && /[a-z]/i.test(part)).length;
    if (!remaining) return;
    parts.forEach((part, i) => {
      if (i % 2 || !/[a-z]/i.test(part)) return;
      const fragment = part.trim();
      translate(fragment, result => {
        parts[i] = part.replace(fragment, () => result);
        if (--remaining === 0) apply(parts.join(""));
      });
    });
  }

  function translate(text, apply) {
    const known = interfaceText(text) || cache.get(text);
    if (known) return apply(known);
    if (!pending.has(text)) pending.set(text, []);
    pending.get(text).push(apply);
    if (!running) { running = true; setTimeout(flush, 0); }
  }

  async function flush() {
    try {
      while (pending.size) {
        const batch = [];
        for (const pair of pending) {
          batch.push(pair);
          pending.delete(pair[0]);
          if (batch.length === 24) break;
        }
        const results = await browser.runtime.sendMessage({texts: batch.map(([text]) => text)});
        batch.forEach(([text, callbacks], i) => {
          if (cache.size >= 4000) cache.delete(cache.keys().next().value);
          cache.set(text, results[i]);
          callbacks.forEach(apply => apply(results[i]));
        });
      }
    } catch (error) { console.error("Take Take Take по-русски", error); }
    finally { running = false; }
  }

  function scan(node) {
    if (node.nodeType === Node.TEXT_NODE) return inspect(node);
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches(skip)) return;
    for (const attr of attrs) if (node.hasAttribute(attr)) inspect(node, attr);
    if (node.matches('input[type="button"],input[type="submit"],input[type="reset"]') && node.hasAttribute("value")) inspect(node, "value");
    for (const child of node.childNodes) scan(child);
    if (node.shadowRoot) observe(node.shadowRoot);
  }
  const observed = new WeakSet();
  function observe(root) {
    if (observed.has(root)) return;
    observed.add(root);
    new MutationObserver(records => {
      for (const r of records) {
        if (r.type === "attributes") {
          if (r.attributeName !== "value" || r.target.matches('input[type="button"],input[type="submit"],input[type="reset"]')) inspect(r.target, r.attributeName);
        } else if (r.type === "characterData") inspect(r.target);
        else r.addedNodes.forEach(scan);
      }
    }).observe(root, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:[...attrs, "value"]});
    root.childNodes.forEach(scan);
  }
  observe(document);
})();
