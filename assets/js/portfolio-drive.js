/*!
 * Neon AI Studio — Google Drive portfolio gallery (Obsidian & Champagne Gold)
 * Data: NEONAISTUDIO_PORTFOLIO_DB + Drive Images/Videos folders via Apps Script (apps-script/Code.gs)
 *
 * Usage: add <div data-drive-portfolio data-mode="home|page"></div> and load this file with defer.
 * If PORTFOLIO_API_URL is empty or the API fails, nothing is injected and the existing
 * Selected Work stays exactly as it is.
 */
(function () {
  "use strict";

  /* ====== CONFIG: paste the Apps Script Web App URL (ends with /exec) here ====== */
  var PORTFOLIO_API_URL = "https://script.google.com/macros/s/AKfycbwcIOovel6VhpVwkEhwfcyhGqmeZLvQQb5HvlJ2dhZjx8qG3gXynUf4nuQpC0WWOMvu/exec";
  /* ========================================================================== */

  var STORE_KEY = "neonai_drive_portfolio_v1";
  var MAX_AGE_MS = 7 * 24 * 3600 * 1000; // ignore cached data older than a week
  var HOME_LIMIT = 6;
  var WA_FALLBACK = "919226520552";

  var mounts = Array.prototype.slice.call(document.querySelectorAll("[data-drive-portfolio]"));
  if (!mounts.length || !PORTFOLIO_API_URL) return;

  /* ---------- cache (stale-while-revalidate) ---------- */
  function readCache() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || !obj.data || Date.now() - obj.t > MAX_AGE_MS) return null;
      return obj.data;
    } catch (e) { return null; }
  }
  function writeCache(data) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ t: Date.now(), data: data })); } catch (e) {}
  }

  function fetchFresh() {
    var url = PORTFOLIO_API_URL + (PORTFOLIO_API_URL.indexOf("?") > -1 ? "&" : "?") + "t=" + Math.floor(Date.now() / 60000);
    return fetch(url, { method: "GET", credentials: "omit", redirect: "follow" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) {
        if (!d || d.ok === false || !Array.isArray(d.projects)) throw new Error("bad payload");
        return d;
      });
  }

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function hostLabel(u) {
    try {
      var h = new URL(u).hostname.replace(/^www\./, "");
      if (h.indexOf("instagram") > -1) return "Watch on Instagram";
      if (h.indexOf("youtube") > -1 || h.indexOf("youtu.be") > -1) return "Watch on YouTube";
      if (h.indexOf("github") > -1) return "View on GitHub";
      return "Visit project";
    } catch (e) { return "Visit project"; }
  }
  /* ---------- styles (injected once, only when the gallery renders) ---------- */
  /* Editorial layout: media, then a quiet caption underneath. Hairlines only, no glows. */
  var CSS = '' +
    '.dp{--dp-line:rgba(214,179,106,.16);--dp-line2:rgba(214,179,106,.34);--dp-gold:var(--gold,#D6B36A)}' +
    '.dp-filters{display:flex;flex-wrap:wrap;gap:6px 28px;margin-top:40px;padding-bottom:14px;border-bottom:1px solid var(--dp-line)}' +
    '.dp-f{appearance:none;background:none;border:0;border-bottom:1px solid transparent;margin-bottom:-15px;padding:0 0 14px;color:var(--muted,#9C968A);font:400 12px/1 var(--sans,Inter,sans-serif);letter-spacing:.18em;text-transform:uppercase;cursor:pointer;transition:color .3s,border-color .3s}' +
    '.dp-f:hover{color:var(--ink,#F3EEE3)}' +
    '.dp-f[aria-pressed="true"]{color:var(--ink,#F3EEE3);border-bottom-color:var(--dp-gold)}' +
    '.dp-grid{display:grid;grid-template-columns:repeat(3,1fr);column-gap:28px;row-gap:56px;margin-top:44px}' +
    '.dp-card{display:block;width:100%;padding:0;text-align:left;border:0;background:none;color:inherit;cursor:pointer;font:inherit}' +
    '.dp-card.dp-hide{display:none}' +
    '.dp-media{position:relative;display:block;overflow:hidden;aspect-ratio:4/5;background:#0F0F12;border:1px solid var(--dp-line)}' +
    '.dp-media img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .6s ease,transform 1.1s cubic-bezier(.2,.6,.2,1)}' +
    '.dp-media.dp-loaded img{opacity:1}' +
    '.dp-card:hover .dp-media img,.dp-card:focus-visible .dp-media img{transform:scale(1.02)}' +
    '.dp-media.dp-noimg{display:flex;align-items:flex-end;padding:26px;background:#0E0E11}' +
    '.dp-ph{font-family:var(--serif,"Cormorant Garamond",Georgia,serif);font-style:italic;font-size:30px;line-height:1.15;color:rgba(243,238,227,.55)}' +
    '.dp-meta{display:grid;grid-template-columns:auto 1fr;align-items:baseline;column-gap:14px;row-gap:6px;margin-top:16px;padding-top:14px;border-top:1px solid var(--dp-line)}' +
    '.dp-n{font-size:11px;letter-spacing:.14em;color:var(--muted,#9C968A);font-variant-numeric:tabular-nums}' +
    '.dp-t{font-family:var(--serif,"Cormorant Garamond",Georgia,serif);font-size:25px;line-height:1.15;color:var(--ink,#F3EEE3);transition:color .3s}' +
    '.dp-card:hover .dp-t{color:var(--dp-gold)}' +
    '.dp-k{grid-column:2;justify-self:start;text-align:left;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--muted,#9C968A)}' +
    '.dp-more{margin-top:56px;padding-top:22px;border-top:1px solid var(--dp-line)}' +
    '.dp-more a{font-size:12.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--dp-gold)}' +
    '.dp-more a:hover{color:var(--ink,#F3EEE3)}' +
    '.dp-lb{position:fixed;inset:0;z-index:200;background:#0A0A0C;opacity:0;transition:opacity .3s ease}' +
    '.dp-lb[hidden]{display:none}' +
    '.dp-lb.dp-open{opacity:1}' +
    '.dp-lb-box{display:grid;grid-template-rows:auto 1fr;width:100%;height:100%}' +
    '.dp-lb-bar{display:flex;align-items:center;justify-content:space-between;gap:20px;height:68px;padding:0 32px;border-bottom:1px solid var(--dp-line)}' +
    '.dp-lb-count{font-size:11.5px;letter-spacing:.2em;color:var(--muted,#9C968A);font-variant-numeric:tabular-nums}' +
    '.dp-lb-tools{display:flex;align-items:center;gap:26px}' +
    '.dp-x,.dp-nav{appearance:none;background:none;border:0;padding:6px 0;color:var(--text,#CFC9BC);font:400 12px/1 var(--sans,Inter,sans-serif);letter-spacing:.18em;text-transform:uppercase;cursor:pointer;transition:color .25s}' +
    '.dp-nav{font-size:20px;letter-spacing:0;color:var(--muted,#9C968A)}' +
    '.dp-x:hover,.dp-nav:hover{color:var(--dp-gold)}' +
    '.dp-x[hidden],.dp-nav[hidden]{display:none}' +
    '.dp-lb-main{display:grid;grid-template-columns:minmax(0,1fr) 360px;min-height:0}' +
    '.dp-lb-stage{position:relative;background:#070708;display:flex;align-items:center;justify-content:center;min-height:0;padding:40px}' +
    '.dp-lb-stage img{max-width:100%;max-height:100%;object-fit:contain}' +
    '.dp-lb-stage iframe{width:100%;height:100%;border:0;background:#000}' +
    '.dp-lb-stage .dp-ext{max-width:420px;text-align:center;font-family:var(--serif,"Cormorant Garamond",Georgia,serif);font-style:italic;font-size:28px;color:rgba(243,238,227,.6)}' +
    '.dp-lb-info{padding:48px 40px;overflow:auto;border-left:1px solid var(--dp-line)}' +
    '.dp-lb-info h3{font-family:var(--serif,"Cormorant Garamond",Georgia,serif);font-weight:500;font-size:40px;line-height:1.06;color:var(--ink,#F3EEE3);margin:14px 0 18px}' +
    '.dp-lb-info p{color:var(--text,#CFC9BC);font-weight:300;line-height:1.7}' +
    '.dp-lb-acts{display:flex;flex-direction:column;align-items:flex-start;gap:16px;margin-top:36px;padding-top:24px;border-top:1px solid var(--dp-line)}' +
    '.dp-lb-acts a{font-size:12.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--dp-gold);padding-bottom:4px;border-bottom:1px solid transparent;transition:border-color .25s,color .25s}' +
    '.dp-lb-acts a:hover{border-bottom-color:var(--dp-gold)}' +
    '@media (max-width:960px){.dp-lb-main{grid-template-columns:minmax(0,1fr) 300px}.dp-lb-info{padding:36px 28px}.dp-lb-info h3{font-size:34px}}' +
    '@media (max-width:860px){.dp-grid{grid-template-columns:repeat(2,1fr);column-gap:20px;row-gap:44px}.dp-lb-main{grid-template-columns:1fr;grid-template-rows:minmax(0,1.25fr) auto;overflow:auto}.dp-lb-stage{padding:20px;min-height:46vh}.dp-lb-stage iframe{min-height:46vh}.dp-lb-info{border-left:0;border-top:1px solid var(--dp-line);padding:28px 22px 40px;overflow:visible}.dp-lb-bar{padding:0 20px;height:60px}}' +
    '@media (max-width:560px){.dp-grid{grid-template-columns:1fr;row-gap:40px;margin-top:32px}.dp-media{aspect-ratio:4/4.6}.dp-filters{gap:6px 20px;margin-top:28px}.dp-t{font-size:24px}}' +
    '@media (prefers-reduced-motion:reduce){.dp-media img,.dp-lb{transition:none}.dp-card:hover .dp-media img{transform:none}}';

  function injectCss() {
    if (document.getElementById("dp-css")) return;
    var s = document.createElement("style");
    s.id = "dp-css";
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* ---------- state ---------- */
  var state = { data: null, sig: "" };

  function normalize(data) {
    var cats = (data.categories || []).map(function (c) { return { slug: c.slug, label: c.label || c.slug }; });
    var known = {};
    cats.forEach(function (c) { known[c.slug] = c.label; });
    var projects = (data.projects || []).filter(function (p) {
      return p && p.title && (p.thumb || p.image || p.videoUrl || p.liveLink);
    }).map(function (p) {
      if (p.category && !known[p.category]) {
        known[p.category] = p.category.replace(/-/g, " ").replace(/\b\w/g, function (m) { return m.toUpperCase(); });
        cats.push({ slug: p.category, label: known[p.category] });
      }
      p._catLabel = known[p.category] || "";
      return p;
    });
    return { projects: projects, categories: cats, settings: data.settings || {} };
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function cardHtml(p, i, n) {
    var thumb = safeUrl(p.thumb || p.image);
    var kind = p.type === "video" ? "Film" : "";
    var cat = [p._catLabel, kind].filter(Boolean).join(" \u00b7 ");
    return '<button type="button" class="dp-card" data-i="' + i + '" data-cat="' + esc(p.category || "") + '" aria-label="Open ' + esc(p.title) + '">' +
      '<span class="dp-media' + (thumb ? "" : " dp-noimg") + '">' +
      (thumb ? '<img src="' + esc(thumb) + '" alt="' + esc(p.title) + '" loading="lazy" decoding="async" width="800" height="1000">'
             : '<span class="dp-ph" aria-hidden="true">' + esc(p._catLabel || "") + "</span>") +
      "</span>" +
      '<span class="dp-meta"><span class="dp-n">' + pad(n) + '</span><span class="dp-t">' + esc(p.title) + "</span>" +
      (cat ? '<span class="dp-k">' + esc(cat) + "</span>" : "") +
      "</span></button>";
  }

  function bindImages(root) {
    Array.prototype.forEach.call(root.querySelectorAll(".dp-media img"), function (img) {
      var box = img.parentNode;
      function ok() { box.classList.add("dp-loaded"); }
      function fail() { img.remove(); box.classList.add("dp-noimg"); }
      if (img.complete) { img.naturalWidth ? ok() : fail(); }
      img.addEventListener("load", ok);
      img.addEventListener("error", fail);
    });
  }

  function renderMount(mount, view) {
    var mode = mount.getAttribute("data-mode") || "page";
    var list = view.projects;
    if (mode === "home" && list.length > HOME_LIMIT) list = list.slice(0, HOME_LIMIT);
    var used = {};
    list.forEach(function (p) { used[p.category] = true; });
    var cats = view.categories.filter(function (c) { return used[c.slug]; });

    var html = "";
    if (cats.length > 1) {
      html += '<div class="dp-filters" role="group" aria-label="Filter portfolio by category">' +
        '<button type="button" class="dp-f" data-f="all" aria-pressed="true">All</button>' +
        cats.map(function (c) { return '<button type="button" class="dp-f" data-f="' + esc(c.slug) + '" aria-pressed="false">' + esc(c.label) + "</button>"; }).join("") +
        "</div>";
    }
    html += '<div class="dp-grid">' + list.map(function (p, n) { return cardHtml(p, view.projects.indexOf(p), n + 1); }).join("") + "</div>";
    if (mode === "home") {
      html += '<p class="dp-more"><a href="/portfolio.html">See all portfolio work &rarr;</a></p>';
    }
    mount.innerHTML = html;
    mount.classList.add("dp");
    mount._list = view.projects;
    bindImages(mount);

    var section = mount.closest("[data-drive-portfolio-section]");
    if (section) section.hidden = false;
  }

  function renderAll(data) {
    var view = normalize(data);
    if (!view.projects.length) return false;
    var sig = JSON.stringify(view);
    if (sig === state.sig) return true;
    state.sig = sig;
    state.data = view;
    injectCss();
    mounts.forEach(function (m) { renderMount(m, view); });
    return true;
  }

  /* ---------- filtering ---------- */
  document.addEventListener("click", function (e) {
    var f = e.target.closest && e.target.closest(".dp-f");
    if (f) {
      var mount = f.closest("[data-drive-portfolio]");
      var slug = f.getAttribute("data-f");
      Array.prototype.forEach.call(mount.querySelectorAll(".dp-f"), function (b) { b.setAttribute("aria-pressed", b === f ? "true" : "false"); });
      Array.prototype.forEach.call(mount.querySelectorAll(".dp-card"), function (c) {
        c.classList.toggle("dp-hide", slug !== "all" && c.getAttribute("data-cat") !== slug);
      });
      return;
    }
    var card = e.target.closest && e.target.closest(".dp-card");
    if (card) {
      var m = card.closest("[data-drive-portfolio]");
      openLightbox(m, parseInt(card.getAttribute("data-i"), 10), card);
    }
  });

  /* ---------- lightbox ---------- */
  var lb = null, lbMount = null, lbIndex = 0, lbVisible = [], lastFocus = null;

  function visibleIndexes(mount) {
    return Array.prototype.slice.call(mount.querySelectorAll(".dp-card:not(.dp-hide)")).map(function (c) { return parseInt(c.getAttribute("data-i"), 10); });
  }

  function stageHtml(p) {
    if (p.type === "video" && safeUrl(p.videoUrl)) {
      return '<iframe src="' + esc(p.videoUrl) + '" title="' + esc(p.title) + '" allow="autoplay; fullscreen; encrypted-media" allowfullscreen loading="lazy"></iframe>';
    }
    var big = safeUrl(p.imageLarge || p.thumbLarge || p.image || p.thumb);
    if (big) return '<img src="' + esc(big) + '" alt="' + esc(p.title) + '" decoding="async">';
    return '<div class="dp-ext">' + esc(p.title) + "</div>";
  }

  function fillLightbox() {
    var view = state.data;
    var p = view.projects[lbIndex];
    if (!p) return;
    var wa = String(view.settings.whatsapp || WA_FALLBACK).replace(/\D/g, "") || WA_FALLBACK;
    var msg = "Hi Neon AI Studio! I saw \"" + p.title + "\" in your portfolio and I'd like something similar.";
    var live = safeUrl(p.liveLink);
    lb.querySelector(".dp-lb-stage").innerHTML = stageHtml(p);
    lb.querySelector(".dp-lb-k").textContent = p._catLabel || "";
    var pos = lbVisible.indexOf(lbIndex);
    lb.querySelector(".dp-lb-count").textContent = pad(pos + 1) + " / " + pad(lbVisible.length);
    lb.querySelector(".dp-lb-t").textContent = p.title;
    lb.querySelector(".dp-lb-d").textContent = p.description || "";
    lb.querySelector(".dp-lb-d").hidden = !p.description;
    var acts = '<a href="https://wa.me/' + wa + "?text=" + encodeURIComponent(msg) + '" target="_blank" rel="noopener">Enquire on WhatsApp &rarr;</a>';
    if (live) acts += '<a href="' + esc(live) + '" target="_blank" rel="noopener">' + esc(hostLabel(live)) + " &rarr;</a>";
    lb.querySelector(".dp-lb-acts").innerHTML = acts;
    var multi = lbVisible.length > 1;
    lb.querySelector(".dp-prev").hidden = !multi;
    lb.querySelector(".dp-next").hidden = !multi;
  }

  function openLightbox(mount, index, opener) {
    if (!state.data) return;
    injectCss();
    lastFocus = opener || document.activeElement;
    lbMount = mount;
    lbIndex = index;
    lbVisible = visibleIndexes(mount);
    if (!lb) {
      lb = document.createElement("div");
      lb.className = "dp dp-lb";
      lb.setAttribute("role", "dialog");
      lb.setAttribute("aria-modal", "true");
      lb.setAttribute("aria-label", "Project preview");
      lb.innerHTML = '<div class="dp-lb-box">' +
        '<div class="dp-lb-bar"><span class="dp-lb-count"></span><div class="dp-lb-tools">' +
        '<button type="button" class="dp-nav dp-prev" aria-label="Previous project">&#8592;</button>' +
        '<button type="button" class="dp-nav dp-next" aria-label="Next project">&#8594;</button>' +
        '<button type="button" class="dp-x" aria-label="Close">Close</button></div></div>' +
        '<div class="dp-lb-main"><div class="dp-lb-stage"></div>' +
        '<div class="dp-lb-info"><span class="dp-k dp-lb-k"></span><h3 class="dp-lb-t"></h3><p class="dp-lb-d"></p><div class="dp-lb-acts"></div></div></div>' +
        "</div>";
      document.body.appendChild(lb);
      lb.addEventListener("click", function (e) {
        if (e.target === lb || e.target.closest(".dp-x")) closeLightbox();
        else if (e.target.closest(".dp-prev")) step(-1);
        else if (e.target.closest(".dp-next")) step(1);
      });
    }
    fillLightbox();
    document.documentElement.style.overflow = "hidden";
    requestAnimationFrame(function () { lb.classList.add("dp-open"); });
    lb.querySelector(".dp-x").focus();
  }

  function step(dir) {
    if (!lbVisible.length) return;
    var pos = lbVisible.indexOf(lbIndex);
    pos = (pos + dir + lbVisible.length) % lbVisible.length;
    lbIndex = lbVisible[pos];
    fillLightbox();
  }

  function closeLightbox() {
    if (!lb) return;
    lb.classList.remove("dp-open");
    lb.querySelector(".dp-lb-stage").innerHTML = "";
    document.documentElement.style.overflow = "";
    setTimeout(function () { if (lb && !lb.classList.contains("dp-open")) lb.hidden = true; }, 250);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  document.addEventListener("keydown", function (e) {
    if (!lb || lb.hidden || !lb.classList.contains("dp-open")) return;
    if (e.key === "Escape") closeLightbox();
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "ArrowRight") step(1);
  });
  // reset hidden flag when reopening
  var _open = openLightbox;
  openLightbox = function (m, i, o) { _open(m, i, o); lb.hidden = false; };

  /* ---------- boot: stale-while-revalidate ---------- */
  var cached = readCache();
  var shownFromCache = cached ? renderAll(cached) : false;

  fetchFresh().then(function (fresh) {
    writeCache(fresh);
    renderAll(fresh);
  }).catch(function () {
    // Network/API problem: keep cached gallery if shown, otherwise leave existing Selected Work untouched.
    if (!shownFromCache) return;
  });
})();
