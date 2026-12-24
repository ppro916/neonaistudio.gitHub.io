/**
 * NEONAISTUDIO_BACKEND — Google Drive + Sheets portfolio API for https://neonaistudio.in
 *
 * Reads NEONAISTUDIO_PORTFOLIO_DB (Projects, Categories, Settings) and, when
 * Settings.auto_sync_folders is TRUE, also lists files dropped straight into the
 * Images / Videos folders. Returns one JSON document for the website gallery.
 *
 * Deploy: Deploy > New deployment > Web app > Execute as: Me,
 *         Who has access: Anyone. Copy the /exec URL into PORTFOLIO_API_URL
 *         in assets/js/portfolio-drive.js.
 *
 * Query params:
 *   ?refresh=1   bypass the script cache and rebuild
 *   ?setup=...   (not supported over the web; run setupPublicSharing from the editor)
 */

var CONFIG = {
  SHEET_ID: '1M3GAKA3HcipwJbwQzQrWVeEEcxA4QWXYEzF6VbuiKFM',      // NEONAISTUDIO_PORTFOLIO_DB
  ROOT_FOLDER_ID: '1LsTv8Y8tgKxNYO8s5pPFZYbLSmg4jm6B',          // NEONAISTUDIO_PORTFOLIO
  IMAGES_FOLDER_ID: '1vmLhkUYNduJMQZbsWqGdnSVf5VRicA4h',        // NEONAISTUDIO_PORTFOLIO/Images
  VIDEOS_FOLDER_ID: '1g2R4vXBA8sPX9QdzEb2jvBP698azWdm9',        // NEONAISTUDIO_PORTFOLIO/Videos
  THUMBNAILS_FOLDER_ID: '1lI3w0UKRZ0LimSY5IK8bzjQnMLGOWC7E',    // NEONAISTUDIO_PORTFOLIO/Thumbnails
  DEFAULT_CACHE_SECONDS: 300,
  CACHE_KEY: 'neonai_portfolio_v1',
  CACHE_CHUNK: 90000,          // CacheService limit is 100 KB per key
  MAX_FOLDER_FILES: 300
};

var DEFAULT_CATEGORIES = [
  { slug: 'ai-videos', label: 'AI Videos & Ads', order: 1 },
  { slug: 'websites', label: 'Websites', order: 2 },
  { slug: 'mobile-apps', label: 'Mobile Apps', order: 3 },
  { slug: 'custom-software', label: 'Custom Software', order: 4 },
  { slug: 'graphic-3d', label: 'Graphic & 3D', order: 5 }
];

/* ---------------------------------------------------------------- HTTP */

function doGet(e) {
  var p = (e && e.parameter) || {};
  var refresh = String(p.refresh || '') === '1';
  var payload;
  try {
    payload = refresh ? null : cacheGet_(CONFIG.CACHE_KEY);
    if (!payload) {
      var data = buildPortfolio_();
      payload = JSON.stringify(data);
      cachePut_(CONFIG.CACHE_KEY, payload, data.cacheSeconds);
    }
  } catch (err) {
    payload = JSON.stringify({ ok: false, error: String(err && err.message || err), projects: [], categories: [] });
  }
  // Apps Script serves ContentService responses with permissive CORS headers,
  // so a plain GET from neonaistudio.in works without a preflight.
  return ContentService.createTextOutput(payload).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------------------------------------------------- ONE-TIME SETUP */

/**
 * Run ONCE from the Apps Script editor (select setupPublicSharing > Run) and
 * approve the Drive permission. Makes the portfolio folder and its subfolders
 * "Anyone with the link can view", so images/videos render on the website.
 * The spreadsheet itself is NOT made public.
 */
function setupPublicSharing() {
  var ids = [CONFIG.ROOT_FOLDER_ID, CONFIG.IMAGES_FOLDER_ID, CONFIG.VIDEOS_FOLDER_ID, CONFIG.THUMBNAILS_FOLDER_ID];
  ids.forEach(function (id) {
    DriveApp.getFolderById(id).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  });
  clearPortfolioCache();
  Logger.log('Portfolio folders are now viewable by anyone with the link.');
}

/** Run from the editor to drop the cached API response immediately. */
function clearPortfolioCache() {
  var cache = CacheService.getScriptCache();
  var keys = [CONFIG.CACHE_KEY, CONFIG.CACHE_KEY + '_n'];
  for (var i = 0; i < 40; i++) keys.push(CONFIG.CACHE_KEY + '_' + i);
  cache.removeAll(keys);
}

/* ------------------------------------------------------------- BUILD */

function buildPortfolio_() {
  var ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var settings = readSettings_(ss);
  var categories = readCategories_(ss);
  var projects = readProjects_(ss, categories);

  if (isTrue_(settings.auto_sync_folders === undefined ? 'TRUE' : settings.auto_sync_folders)) {
    projects = projects.concat(scanFolders_(projects, categories));
  }

  projects.sort(function (a, b) {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    var ao = a.order === null ? 1e9 : a.order, bo = b.order === null ? 1e9 : b.order;
    if (ao !== bo) return ao - bo;
    return String(b.date || '').localeCompare(String(a.date || ''));
  });

  var cacheSeconds = parseInt(settings.cache_seconds, 10);
  if (!(cacheSeconds > 0)) cacheSeconds = CONFIG.DEFAULT_CACHE_SECONDS;
  cacheSeconds = Math.min(Math.max(cacheSeconds, 30), 21600);

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    cacheSeconds: cacheSeconds,
    settings: {
      studio_name: settings.studio_name || 'NeonAiStudio',
      whatsapp: String(settings.whatsapp || '+919226520552').replace(/[^\d]/g, ''),
      phone: settings.phone || '+917038821854'
    },
    categories: categories,
    projects: projects
  };
}

function sheetRows_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) return [];
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var obj = {}, empty = true;
    for (var c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      var v = values[r][c];
      if (v instanceof Date) v = Utilities.formatDate(v, 'Asia/Kolkata', 'yyyy-MM-dd');
      if (v !== '' && v !== null) empty = false;
      obj[headers[c]] = typeof v === 'string' ? v.trim() : v;
    }
    if (!empty) { obj._row = r + 1; rows.push(obj); }
  }
  return rows;
}

function readSettings_(ss) {
  var out = {};
  sheetRows_(ss, 'Settings').forEach(function (r) {
    if (r.key) out[String(r.key).trim().toLowerCase()] = r.value;
  });
  return out;
}

function readCategories_(ss) {
  var rows = sheetRows_(ss, 'Categories');
  var cats = rows.length ? rows
    .filter(function (r) { return r.slug && isTrue_(r.active === undefined || r.active === '' ? 'TRUE' : r.active); })
    .map(function (r) { return { slug: slugify_(r.slug), label: String(r.label || r.slug), order: num_(r.order) }; })
    : DEFAULT_CATEGORIES.slice();
  cats.sort(function (a, b) { return (a.order || 999) - (b.order || 999); });
  return cats;
}

function readProjects_(ss, categories) {
  return sheetRows_(ss, 'Projects')
    .filter(function (r) { return String(r.status || '').trim().toLowerCase() === 'published'; })
    .filter(function (r) { return r.title || r.media_url || r.live_link; })
    .map(function (r) {
      var mediaId = extractDriveId(r.media_url);
      var thumbId = extractDriveId(r.thumbnail_url);
      var type = String(r.type || '').trim().toLowerCase();
      if (!type) type = mediaId ? 'image' : (r.live_link ? 'link' : 'image');
      var item = {
        id: String(r.id || ('row-' + r._row)),
        title: String(r.title || 'Untitled'),
        category: resolveCategory_(r.category, categories),
        type: type,
        description: String(r.description || ''),
        liveLink: safeUrl_(r.live_link),
        featured: isTrue_(r.featured),
        order: r.order === '' || r.order === undefined ? null : num_(r.order),
        date: String(r.date || ''),
        source: 'sheet',
        driveId: mediaId || ''
      };
      if (type === 'video') {
        item.videoUrl = mediaId ? videoPreview_(mediaId) : safeUrl_(r.media_url);
        item.thumb = thumbId ? imageUrl_(thumbId, 1000)
          : (mediaId ? videoThumb_(mediaId) : safeUrl_(r.thumbnail_url));
        item.thumbLarge = item.thumb;
      } else if (type === 'image') {
        item.image = mediaId ? imageUrl_(mediaId, 1000) : safeUrl_(r.media_url);
        item.imageLarge = mediaId ? imageUrl_(mediaId, 1600) : safeUrl_(r.media_url);
        item.thumb = thumbId ? imageUrl_(thumbId, 1000) : item.image;
        item.thumbLarge = thumbId ? imageUrl_(thumbId, 1600) : item.imageLarge;
      } else {
        // link (e.g. Instagram reel / YouTube): optional thumbnail only
        item.thumb = thumbId ? imageUrl_(thumbId, 1000) : safeUrl_(r.thumbnail_url);
        item.thumbLarge = thumbId ? imageUrl_(thumbId, 1600) : item.thumb;
      }
      return item;
    });
}

/* ---------------------------------------------------------- AUTO-SYNC */

function scanFolders_(existing, categories) {
  var listed = {};
  existing.forEach(function (p) { if (p.driveId) listed[p.driveId] = true; });

  var thumbs = thumbnailIndex_();
  var out = [];
  out = out.concat(scanFolder_(CONFIG.IMAGES_FOLDER_ID, 'image', 'graphic-3d', listed, thumbs, categories));
  out = out.concat(scanFolder_(CONFIG.VIDEOS_FOLDER_ID, 'video', 'ai-videos', listed, thumbs, categories));
  return out;
}

function scanFolder_(folderId, kind, defaultCat, listed, thumbs, categories) {
  var out = [];
  var it;
  try { it = DriveApp.getFolderById(folderId).getFiles(); } catch (e) { return out; }
  var count = 0;
  while (it.hasNext() && count < CONFIG.MAX_FOLDER_FILES) {
    var f = it.next();
    count++;
    var mime = String(f.getMimeType() || '');
    if (kind === 'image' && mime.indexOf('image/') !== 0) continue;
    if (kind === 'video' && mime.indexOf('video/') !== 0) continue;
    var id = f.getId();
    if (listed[id]) continue;
    listed[id] = true;

    var parsed = parseFilename_(f.getName());
    var baseKey = normalizeKey_(parsed.base);
    var thumbId = thumbs[baseKey] || '';
    var updated = f.getLastUpdated();
    var item = {
      id: 'drive-' + id,
      title: parsed.title,
      category: resolveCategory_(parsed.category || defaultCat, categories),
      type: kind,
      description: '',
      liveLink: '',
      featured: parsed.featured,
      order: parsed.order,
      date: updated ? Utilities.formatDate(updated, 'Asia/Kolkata', 'yyyy-MM-dd') : '',
      source: 'drive',
      driveId: id
    };
    if (kind === 'video') {
      item.videoUrl = videoPreview_(id);
      item.thumb = thumbId ? imageUrl_(thumbId, 1000) : videoThumb_(id);
      item.thumbLarge = item.thumb;
    } else {
      item.image = imageUrl_(id, 1000);
      item.imageLarge = imageUrl_(id, 1600);
      item.thumb = thumbId ? imageUrl_(thumbId, 1000) : item.image;
      item.thumbLarge = thumbId ? imageUrl_(thumbId, 1600) : item.imageLarge;
    }
    out.push(item);
  }
  return out;
}

/** Map of normalized thumbnail filename (without extension) -> file id. */
function thumbnailIndex_() {
  var map = {};
  try {
    var it = DriveApp.getFolderById(CONFIG.THUMBNAILS_FOLDER_ID).getFiles();
    while (it.hasNext()) {
      var f = it.next();
      if (String(f.getMimeType()).indexOf('image/') !== 0) continue;
      map[normalizeKey_(stripExt_(f.getName()))] = f.getId();
    }
  } catch (e) {}
  return map;
}

/**
 * Filename conventions (all optional):
 *   "[Websites] My Project.png"      -> category websites, title "My Project"
 *   "03 - My Project.mp4"            -> order 3, title "My Project"
 *   "star - My Project.jpg"          -> featured
 *   "my_project-final.png"           -> title "My Project Final"
 */
function parseFilename_(name) {
  var base = stripExt_(String(name || ''));
  var res = { base: base, title: '', category: '', order: null, featured: false };
  var m = base.match(/^\s*\[([^\]]+)\]\s*(.*)$/);
  if (m) { res.category = m[1].trim(); base = m[2]; }
  m = base.match(/^\s*(\d{1,3})\s*[-_.)]\s+(.*)$/);
  if (m) { res.order = parseInt(m[1], 10); base = m[2]; }
  m = base.match(/^\s*(star|featured)\s*[-_:]\s*(.*)$/i);
  if (m) { res.featured = true; base = m[2]; }
  res.base = base;
  var t = base.replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/\b\w/g, function (ch) { return ch.toUpperCase(); });
  res.title = t || 'Untitled';
  return res;
}

/* ------------------------------------------------------------- HELPERS */

/** Accepts any Google Drive / Docs share link (or a bare ID) and returns the file ID, or ''. */
function extractDriveId(url) {
  if (url === null || url === undefined) return '';
  var s = String(url).trim();
  if (!s) return '';
  if (/^[\w-]{20,}$/.test(s)) return s;
  var patterns = [
    /\/file\/d\/([\w-]{20,})/,
    /\/d\/([\w-]{20,})/,
    /[?&]id=([\w-]{20,})/,
    /googleusercontent\.com\/d\/([\w-]{20,})/,
    /\/thumbnail\?id=([\w-]{20,})/
  ];
  for (var i = 0; i < patterns.length; i++) {
    var m = s.match(patterns[i]);
    if (m) return m[1];
  }
  return '';
}

function imageUrl_(id, w) { return 'https://lh3.googleusercontent.com/d/' + id + '=w' + w; }
function videoPreview_(id) { return 'https://drive.google.com/file/d/' + id + '/preview'; }
function videoThumb_(id) { return 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1000'; }

function resolveCategory_(value, categories) {
  var v = String(value || '').trim();
  if (!v) return '';
  var key = slugify_(v);
  var labelKey = normalizeKey_(v);
  for (var i = 0; i < categories.length; i++) {
    var c = categories[i];
    if (c.slug === key || normalizeKey_(c.label) === labelKey || normalizeKey_(c.slug) === labelKey) return c.slug;
  }
  return key;
}

function slugify_(s) {
  return String(s || '').toLowerCase().trim().replace(/&/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
function normalizeKey_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
function stripExt_(s) { return String(s || '').replace(/\.[a-z0-9]{2,5}$/i, ''); }
function num_(v) { var n = parseFloat(v); return isNaN(n) ? null : n; }
function isTrue_(v) {
  if (v === true) return true;
  var s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === '1' || s === 'y';
}
function safeUrl_(u) {
  var s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

/* --------------------------------------------------------- CACHE (chunked) */

function cacheGet_(key) {
  var cache = CacheService.getScriptCache();
  var n = parseInt(cache.get(key + '_n') || '0', 10);
  if (!n) return null;
  var keys = [];
  for (var i = 0; i < n; i++) keys.push(key + '_' + i);
  var parts = cache.getAll(keys);
  var out = '';
  for (var j = 0; j < n; j++) {
    var part = parts[key + '_' + j];
    if (part === null || part === undefined) return null;
    out += part;
  }
  return out;
}

function cachePut_(key, value, seconds) {
  try {
    var cache = CacheService.getScriptCache();
    var n = Math.ceil(value.length / CONFIG.CACHE_CHUNK) || 1;
    if (n > 40) return;
    var obj = {};
    for (var i = 0; i < n; i++) obj[key + '_' + i] = value.substr(i * CONFIG.CACHE_CHUNK, CONFIG.CACHE_CHUNK);
    obj[key + '_n'] = String(n);
    cache.putAll(obj, Math.min(seconds || CONFIG.DEFAULT_CACHE_SECONDS, 21600));
  } catch (e) {}
}
