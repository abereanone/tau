(function () {
  const scriptUrl = document.currentScript && document.currentScript.src
    ? document.currentScript.src
    : "";
  const metaUrl = new URL("bible-tooltips-meta.json", scriptUrl || window.location.href);
  const versesUrl = new URL("bible-tooltips-verses.json", scriptUrl || window.location.href);
  // Headings are titles, not prose: a post called "5 Lessons from Acts 5" should read as a
  // title, not carry a tooltip link in the middle of it. That covers the post title, the
  // card titles in the listings, and any subheading in an article.
  const skipTags = new Set([
    "A", "SCRIPT", "STYLE", "TEXTAREA", "INPUT", "SELECT", "OPTION", "CODE", "PRE",
    "H1", "H2", "H3", "H4", "H5", "H6"
  ]);
  const skipClasses = ["entry-title", "post-title", "entry-summary", "excerpt"];
  let metaPromise;
  let versesPromise;
  let referenceRegex;
  let bookMap = {};
  let singleChapterBooks = new Set();

  function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function normalizeLeadingRomanNumeral(value) {
    return value.replace(/^(iii|ii|i)\s+/i, (match) => {
      const numeral = match.trim().toLowerCase();
      if (numeral === "i") return "1 ";
      if (numeral === "ii") return "2 ";
      if (numeral === "iii") return "3 ";
      return match;
    });
  }

  function normalizeBookKey(book) {
    return normalizeLeadingRomanNumeral(String(book || ""))
      .replace(/\./g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  }

  function toBookPattern(book) {
    let pattern = escapeRegex(book).replace(/\s+/g, "\\s+");
    pattern = pattern
      .replace(/^1(?=\\s\+)/, "(?:1|i)")
      .replace(/^2(?=\\s\+)/, "(?:2|ii)")
      .replace(/^3(?=\\s\+)/, "(?:3|iii)")
      .replace(/^1(?=[a-z])/, "(?:1|i)")
      .replace(/^2(?=[a-z])/, "(?:2|ii)")
      .replace(/^3(?=[a-z])/, "(?:3|iii)");
    if (/[a-z]$/i.test(book)) pattern += "\\.?";
    return pattern;
  }

  function getMeta() {
    if (!metaPromise) {
      metaPromise = fetch(metaUrl)
        .then((response) => response.json())
        .then((data) => {
          bookMap = data.bookMap || {};
          singleChapterBooks = new Set(data.singleChapterBooks || []);
          const bookPattern = Object.keys(bookMap)
            .sort((a, b) => b.length - a.length)
            .map(toBookPattern)
            .join("|");
          // A list item followed by a word is the number of the next book, not a verse:
          // "Phil. 1:9, 2 Pet. 3:18" is two references, not Phil. 1:9 and verse 2.
          referenceRegex = new RegExp(
            "\\b(" + bookPattern + ")\\s+(\\d+(?::\\d+(?:[-\\u2013\\u2014]\\d+)?(?:\\s*,\\s*(?:\\d+:)?\\d+(?:[-\\u2013\\u2014]\\d+)?(?!\\s+[A-Za-z]))*)?|\\d+(?:[-\\u2013\\u2014]\\d+)?(?:\\s*,\\s*\\d+(?:[-\\u2013\\u2014]\\d+)?(?!\\s+[A-Za-z]))*)\\b",
            "gi"
          );
          return data;
        });
    }
    return metaPromise;
  }

  function getVerses() {
    if (!versesPromise) {
      versesPromise = fetch(versesUrl).then((response) => response.json());
    }
    return versesPromise;
  }

  function normalizeReference(reference) {
    const match = String(reference || "")
      .trim()
      .replace(/\u2013|\u2014/g, "-")
      .match(/^((?:(?:[1-3]|iii|ii|i)\s+)?[a-z.]+(?:\s+[a-z.]+)*)\s+(.+)$/i);
    if (!match) return "";
    const bookCode = bookMap[normalizeBookKey(match[1])];
    if (!bookCode) return "";
    let chapterAndVerse = String(match[2] || "").trim();
    if (singleChapterBooks.has(bookCode) && !chapterAndVerse.includes(":")) {
      chapterAndVerse = "1:" + chapterAndVerse;
    }
    if (/^\d+$/.test(chapterAndVerse) && !singleChapterBooks.has(bookCode)) {
      return "";
    }
    return bookCode + " " + chapterAndVerse.toLowerCase();
  }

  function segmentKeys(bookCode, chapter, segment) {
    const qualified = String(segment).trim().match(/^(\d+):(.+)$/);
    if (qualified) {
      return segmentKeys(bookCode, Number(qualified[1]), qualified[2]);
    }
    const range = String(segment).trim().match(/^(\d+)(?:-(\d+))?$/);
    if (!range || !chapter) return [];
    const start = Number(range[1]);
    const end = Number(range[2] || range[1]);
    const low = Math.min(start, end);
    const high = Math.max(start, end);
    const keys = [];
    for (let verse = low; verse <= high && keys.length < 80; verse += 1) {
      keys.push(bookCode + " " + chapter + ":" + verse);
    }
    return keys;
  }

  // The BSB marks the plural "you" as you+ / your+ / yours+: show the + small and raised.
  function setVerseText(element, text) {
    element.textContent = "";
    String(text).split(/([A-Za-z])\+/).forEach((part, index) => {
      if (index % 2 === 0) {
        element.appendChild(document.createTextNode(part));
        return;
      }
      element.appendChild(document.createTextNode(part));
      const plus = document.createElement("sup");
      plus.textContent = "+";
      plus.style.fontSize = "0.7em";
      plus.style.lineHeight = "0";
      element.appendChild(plus);
    });
  }

  // A link under the verse to read it in context in the Bible reader at confess.catechize.ing.
  // A whole chapter ("Psalm 87", "Romans 8-9") has no verse to show, so its box holds only the link
  // and a click on the reference opens the chapter in the reader.
  const readerBase = "https://confess.catechize.ing/bible/";

  function chapterHref(reference) {
    const m = String(reference || "")
      .trim()
      .replace(/–|—/g, "-")
      .match(/^((?:(?:[1-3]|iii|ii|i)\s+)?[a-z.]+(?:\s+[a-z.]+)*)\s+(\d+)(?:-\d+)?$/i);
    if (!m) return "";
    const bookCode = bookMap[normalizeBookKey(m[1])];
    if (!bookCode || singleChapterBooks.has(bookCode)) return "";
    return readerBase + bookCode + "/" + m[2];
  }

  function appendReaderLink(tooltip, reference) {
    const chapter = chapterHref(reference);
    const m = normalizeReference(reference).match(/^([1-3]?[a-z]+)\s+(\d+)(?::(\d+))?/);
    if (!chapter && !m) return;
    const link = document.createElement("a");
    link.href = chapter || readerBase + m[1] + "/" + m[2] + (m[3] ? "#verse-" + m[3] : "");
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = chapter
      ? "Open " + String(reference).trim() + " in the Bible reader ↗"
      : "Read in the Bible reader ↗";
    link.style.cssText = "display:block;font-size:.85em;color:inherit;text-decoration:underline";
    if (tooltip.firstChild) link.style.marginTop = ".4em";
    tooltip.appendChild(link);
  }

  function resolveVerseText(reference, data) {
    const normalized = normalizeReference(reference);
    const match = normalized.match(/^([1-3]?[a-z]+)\s+(\d+):(.+)$/);
    if (!match) return "Verse not found.";
    const bookCode = match[1];
    const chapter = Number(match[2]);
    const segments = match[3].split(",").map((part) => part.trim()).filter(Boolean);
    const parts = [];
    const versions = [];
    segments.forEach((segment) => {
      segmentKeys(bookCode, chapter, segment).forEach((key) => {
        const entry = data.verses && data.verses[key];
        // An entry is plain text, or { text, version } when the verse is not the BSB reading.
        const verse = entry && typeof entry === "object" ? entry.text : entry;
        if (verse) {
          const version = (entry && entry.version) || data.version || "BSB";
          if (versions.indexOf(version) === -1) versions.push(version);
          // The reference is shown up front, so the first verse gets no number.
          parts.push(parts.length ? key.replace(/^[a-z0-9]+\s+\d+:/, "") + " " + verse : verse);
        }
      });
    });
    const label = String(reference || "").trim();
    return parts.length
      ? (label ? label + " - " : "") + parts.join(" ") + " (" + versions.join("/") + ")"
      : "Verse not found.";
  }

  function shouldSkip(node) {
    for (let current = node.parentElement; current; current = current.parentElement) {
      if (skipTags.has(current.tagName) || current.classList.contains("bible-ref")) return true;
      if (skipClasses.some((c) => current.classList.contains(c))) return true;
    }
    return false;
  }

  function linkTextNode(node) {
    const text = node.nodeValue;
    if (!text || !referenceRegex.test(text)) {
      referenceRegex.lastIndex = 0;
      return;
    }
    referenceRegex.lastIndex = 0;
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    let match;
    while ((match = referenceRegex.exec(text))) {
      if (match.index > cursor) fragment.append(document.createTextNode(text.slice(cursor, match.index)));
      const span = document.createElement("span");
      span.className = "bible-ref";
      span.tabIndex = 0;
      span.dataset.ref = match[0];
      span.textContent = match[0];
      fragment.append(span);
      cursor = match.index + match[0].length;
    }
    if (cursor < text.length) fragment.append(document.createTextNode(text.slice(cursor)));
    node.parentNode.replaceChild(fragment, node);
  }

  // Mouse, keyboard and touch, the same way heritagerestored.org does it: a reference opens on hover or
  // focus and pins open on click/tap, Enter or Space; a second tap, a tap anywhere else, or Escape closes it.
  // A touch skips the hover/focus opening: when a hover handler changes the page, iPhones treat the tap as a
  // hover and send no click, so the verse would open unpinned and never close.
  let pinnedRef = null;
  let shownRef = null;
  let lastTouch = 0;
  const touchedRecently = () => Date.now() - lastTouch < 1000;
  // Leaving a reference waits a moment before closing, so the mouse can cross to the link in the box.
  let hideTimer = 0;
  function scheduleHide(element) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (pinnedRef !== element) hideRef(element); }, 250);
  }

  function hideRef(element) {
    element.__bibleTooltipActive = false;
    if (element.__bibleTooltip) element.__bibleTooltip.style.display = "none";
    element.setAttribute("aria-expanded", "false");
    if (pinnedRef === element) pinnedRef = null;
    if (shownRef === element) shownRef = null;
  }

  function showRef(element) {
    clearTimeout(hideTimer);
    if (shownRef && shownRef !== element) hideRef(shownRef);
    shownRef = element;
    element.__bibleTooltipActive = true;
    element.setAttribute("aria-expanded", "true");
    ensureTooltip(element);
  }

  function enhanceReference(element) {
    if (element.dataset.bibleTooltipState) return;
    element.dataset.bibleTooltipState = "ready";
    element.setAttribute("role", "button");
    element.tabIndex = 0;
    element.setAttribute("aria-expanded", "false");
    element.addEventListener("pointerdown", (event) => { if (event.pointerType !== "mouse") lastTouch = Date.now(); });
    element.addEventListener("mouseenter", () => { if (!pinnedRef && !touchedRecently()) showRef(element); });
    element.addEventListener("mouseleave", () => { if (pinnedRef !== element) scheduleHide(element); });
    element.addEventListener("focus", () => { if (!touchedRecently()) showRef(element); });
    element.addEventListener("blur", () => { if (pinnedRef !== element) hideRef(element); });
    element.addEventListener("click", (event) => {
      event.preventDefault();
      const chapter = chapterHref(element.dataset.ref);
      if (chapter) {
        hideRef(element);
        window.open(chapter, "_blank", "noopener");
        return;
      }
      if (pinnedRef === element) {
        hideRef(element);
      } else {
        showRef(element);
        pinnedRef = element;
      }
    });
    element.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        element.click();
      } else if (event.key === "Escape") {
        hideRef(element);
        element.blur();
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && shownRef) hideRef(shownRef);
  });
  // pointerdown rather than click: iPhones send no click for a tap on plain text, so a document-level
  // click listener would never hear the tap that should close the verse.
  document.addEventListener("pointerdown", (event) => {
    if (!shownRef) return;
    const tip = shownRef.__bibleTooltip;
    // A tap on the verse box closes it too (on a phone the box covers the text right below the
    // reference, so that is where "tapping off" lands); only a link inside the box is left to work.
    if (shownRef.contains(event.target)) return;
    if (tip && tip.contains(event.target) && event.target.closest && event.target.closest("a")) return;
    hideRef(shownRef);
  }, true);

  function positionTooltip(anchor, tooltip) {
    const rect = anchor.getBoundingClientRect();
    tooltip.style.visibility = "hidden";
    tooltip.style.display = "block";
    let left = rect.left + window.scrollX;
    const width = tooltip.offsetWidth;
    if (left + width > window.innerWidth - 16) left = window.innerWidth - width - 16;
    if (left < 16) left = 16;
    tooltip.style.left = left + "px";
    tooltip.style.top = rect.bottom + window.scrollY + 8 + "px";
    tooltip.style.visibility = "visible";
    tooltip.style.display = anchor.__bibleTooltipActive ? "block" : "none";
  }

  function ensureTooltip(element) {
    if (element.__bibleTooltip) {
      positionTooltip(element, element.__bibleTooltip);
      return;
    }
    getVerses().then((data) => {
      const tooltip = document.createElement("div");
      tooltip.className = "bible-tooltip";
      if (!chapterHref(element.dataset.ref)) setVerseText(tooltip, resolveVerseText(element.dataset.ref, data));
      appendReaderLink(tooltip, element.dataset.ref);
      tooltip.addEventListener("mouseenter", () => clearTimeout(hideTimer));
      tooltip.addEventListener("mouseleave", () => { if (pinnedRef !== element) scheduleHide(element); });
      document.body.appendChild(tooltip);
      element.__bibleTooltip = tooltip;
      positionTooltip(element, tooltip);
    }).catch(() => {});
  }

  function scanScope(scope) {
    if (scope.dataset.bibleProcessed === "true") return;
    scope.dataset.bibleProcessed = "true";
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return shouldSkip(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(linkTextNode);
    scope.querySelectorAll(".bible-ref").forEach(enhanceReference);
  }

  function init() {
    getMeta().then(() => {
      document
        .querySelectorAll(".post-content, .entry-content, article")
        .forEach(scanScope);
    }).catch(() => {});
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
