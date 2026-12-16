/* app.js: sandbox UI. Reads window.__wiretap (filled by wiretap.js) and drives the mParticle SDK. */
(function () {
  'use strict';
  var S = window.__sandbox;
  var settings = S.settings;
  var platform = S.platform;
  var APPS = [
    { slot: 1, label: 'mParticle 1', platform: 'dotcom',  key: (settings.k1 || '').trim() },
    { slot: 2, label: 'mParticle 2', platform: 'firetv',  key: (settings.k2 || '').trim() },
    { slot: 3, label: 'mParticle 3', platform: 'samsung', key: (settings.k3 || '').trim() }
  ];
  var expectedApp = APPS.filter(function (a) { return a.platform === platform; })[0];
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var short = function (k) { return k ? (k.length > 14 ? k.slice(0, 8) + '…' + k.slice(-4) : k) : '(none)'; };
  var time = function (d) { return d.toTimeString().slice(0, 8); };

  function appForKey(key) {
    for (var i = 0; i < APPS.length; i++) if (APPS[i].key && APPS[i].key === key) return APPS[i];
    return null;
  }
  function tagFor(app) {
    return app ? '<span class="tag ' + app.platform + '">' + esc(app.label) + ' · ' + app.platform + '</span>'
               : '<span class="tag none">unlabelled key</span>';
  }

  /* ---------- header ---------- */
  $('pills').innerHTML = S.PLATFORMS.map(function (p) {
    return '<a class="pill ' + p + (p === platform ? ' active' : '') + '" href="?platform=' + p + '">' + p + '</a>';
  }).join('');
  $('platformLabel').innerHTML = '<span class="tag ' + platform + '">' + platform + '</span>';
  $('env').textContent = S.notConfigured ? 'Not configured' :
    ('Environment: ' + (settings.devMode !== false ? 'Development' : 'Production') + ' · expected Braze app: ' + expectedApp.label);

  /* ---------- setup form ---------- */
  ['mpKey', 'planId', 'planVersion', 'k1', 'k2', 'k3', 'customerId', 'email'].forEach(function (id) {
    if (settings[id]) $(id).value = settings[id];
  });
  $('devMode').checked = settings.devMode !== false;
  if (S.notConfigured) { $('setupDetails').open = true; $('setupCard').classList.add('setup-needed'); }

  function collect() {
    var s = {};
    ['mpKey', 'planId', 'planVersion', 'k1', 'k2', 'k3', 'customerId', 'email'].forEach(function (id) { s[id] = $(id).value.trim(); });
    s.devMode = $('devMode').checked;
    s.platform = platform;
    return s;
  }
  function save(s) { localStorage.setItem('sandbox_settings', JSON.stringify(s)); }
  $('saveBtn').onclick = function () { save(collect()); location.reload(); };
  $('linkBtn').onclick = function () {
    var s = collect(); delete s.customerId; delete s.email;
    var b64 = btoa(unescape(encodeURIComponent(JSON.stringify(s))));
    var link = location.origin + location.pathname + '?platform=' + platform + '#cfg=' + encodeURIComponent(b64);
    navigator.clipboard.writeText(link).then(function () { $('linkBtn').textContent = 'Copied ✓'; },
      function () { prompt('Copy this link:', link); });
  };

  /* ---------- actions ---------- */
  var actionIds = ['loginBtn', 'logoutBtn', 'evContent', 'evPlay', 'evPage', 'uaPlatform', 'newSession'];
  if (S.notConfigured) actionIds.forEach(function (id) { $(id).disabled = true; });

  function mp() { return window.mParticle; }
  function currentUser() { try { return mp().Identity.getCurrentUser(); } catch (e) { return null; } }

  $('loginBtn').onclick = function () {
    var cid = $('customerId').value.trim(), email = $('email').value.trim();
    if (!cid) { alertBox('Enter a Customer ID first.'); return; }
    var s = collect(); save(s); settings = s;
    var ids = { customerid: cid }; if (email) ids.email = email;
    mp().Identity.login({ userIdentities: ids }, function (r) { S.lastIdentity = r; renderStatus(); });
  };
  $('logoutBtn').onclick = function () { mp().Identity.logout({}, function (r) { S.lastIdentity = r; renderStatus(); }); };
  $('evContent').onclick = function () {
    mp().logEvent('Content Viewed', mp().EventType.Navigation, { platform: platform, show: 'Taskmaster', episode: 'S18E01' });
  };
  $('evPlay').onclick = function () {
    mp().logEvent('Video Play Started', mp().EventType.Media || mp().EventType.Other, { platform: platform, show: 'Gogglebox' });
  };
  $('evPage').onclick = function () { mp().logPageView('Home', { platform: platform }); };
  $('uaPlatform').onclick = function () {
    var u = currentUser(); if (!u) { alertBox('No current user yet. Wait for the SDK to load.'); return; }
    u.setUserAttribute('platform', platform);
    u.setUserAttribute('last_platform_used', platform);
  };
  $('newSession').onclick = function () { mp().startNewSession(); };
  $('resetDevice').onclick = function () {
    Object.keys(localStorage).forEach(function (k) { if (k !== 'sandbox_settings') localStorage.removeItem(k); });
    document.cookie.split(';').forEach(function (c) {
      var n = c.split('=')[0].trim();
      if (n) document.cookie = n + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    });
    try { sessionStorage.clear(); } catch (e) {}
    location.reload();
  };
  function alertBox(msg) { var v = $('verdict'); v.className = 'verdict warn'; v.innerHTML = '<b>Heads up</b>' + esc(msg); }

  /* ---------- payload parsing ---------- */
  var BRAZE_EVENT_NAMES = { ce: 'custom event', ss: 'session start', se: 'session end', p: 'purchase', i: 'IAM impression', ic: 'IAM click', lr: 'location', pc: 'push click', cci: 'card impression', ccc: 'card click' };

  function parseJSON(t) { try { return JSON.parse(t); } catch (e) { return null; } }

  function brazeSummary(entry) {
    var body = parseJSON(entry.body);
    if (!body) {
      try { var p = new URLSearchParams(entry.body); if (p.get('api_key')) body = { api_key: p.get('api_key') }; } catch (e) {}
    }
    var out = { apiKey: body && body.api_key, events: [], attrs: [], userId: null, deviceId: body && body.device_id };
    if (body && Array.isArray(body.events)) {
      body.events.forEach(function (ev) {
        var label = ev.name === 'ce' && ev.data ? ('"' + ev.data.n + '"' + (ev.data.p && ev.data.p.platform ? ' {platform: ' + ev.data.p.platform + '}' : ''))
                  : (BRAZE_EVENT_NAMES[ev.name] || ev.name);
        out.events.push(label);
        if (ev.user_id) out.userId = ev.user_id;
      });
    }
    if (body && Array.isArray(body.attributes)) {
      body.attributes.forEach(function (a) {
        if (a.user_id) out.userId = a.user_id;
        Object.keys(a).forEach(function (k) {
          if (k === 'user_id') return;
          if (k === 'custom' && a.custom) Object.keys(a.custom).forEach(function (ck) { out.attrs.push(ck + '=' + JSON.stringify(a.custom[ck])); });
          else out.attrs.push(k + '=' + JSON.stringify(a[k]));
        });
      });
    }
    if (body && body.user_id) out.userId = body.user_id;
    var path = entry.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    out.path = path;
    return out;
  }

  function mpSummary(entry) {
    var body = parseJSON(entry.body);
    var parts = [];
    if (entry.kind === 'mp-identity') {
      var m = entry.url.match(/\/v\d\/(?:\d+\/)?(\w+)/); parts.push('identity ' + (m ? m[1] : ''));
      if (body && body.known_identities) parts.push(Object.keys(body.known_identities).filter(function (k) { return k !== 'device_application_stamp'; }).map(function (k) { return k + '=' + body.known_identities[k]; }).join(', '));
    } else if (entry.kind === 'mp-events' && body) {
      (body.events || []).forEach(function (ev) {
        var d = ev.data || {};
        var name = d.event_name || d.screen_name || ev.event_type;
        var plat = d.custom_attributes && d.custom_attributes.platform;
        parts.push(name + (plat ? ' {platform: ' + plat + '}' : ''));
      });
      if (body.user_attributes && body.user_attributes.platform) parts.push('user.platform=' + body.user_attributes.platform);
    } else {
      parts.push(entry.kind);
    }
    return parts.join(' · ');
  }

  /* ---------- wire log + buckets ---------- */
  var buckets = {}; // apiKey -> {requests, events:[]}
  APPS.forEach(function (a) { if (a.key) buckets[a.key] = { app: a, requests: 0, events: [] }; });

  function addRow(entry) {
    var dest, what, extra = '';
    if (entry.kind === 'braze') {
      var b = brazeSummary(entry);
      entry._braze = b;
      var app = appForKey(b.apiKey);
      dest = '<span class="k-braze">Braze</span> ' + tagFor(app) + '<br><code class="muted">' + esc(short(b.apiKey)) + ' · ' + esc(b.path) + '</code>';
      what = (b.events.length ? b.events.map(esc).join('<br>') : '<span class="muted">(no events)</span>') +
             (b.attrs.length ? '<br><span class="muted">attrs: ' + esc(b.attrs.join(', ')) + '</span>' : '') +
             (b.userId ? '<br><span class="muted">external_id: ' + esc(b.userId) + '</span>' : '');
      if (b.apiKey) {
        if (!buckets[b.apiKey]) buckets[b.apiKey] = { app: app, requests: 0, events: [] };
        buckets[b.apiKey].requests++;
        buckets[b.apiKey].events = buckets[b.apiKey].events.concat(b.events);
      }
    } else {
      dest = '<span class="k-mp">mParticle</span><br><code class="muted">' + esc(entry.url.replace(/^https?:\/\//, '').split('?')[0]) + '</code>';
      what = esc(mpSummary(entry));
    }
    var tr = document.createElement('tr');
    tr.className = 'wire'; tr.id = 'w' + entry.id;
    tr.innerHTML = '<td>' + entry.id + '</td><td>' + time(entry.t) + '</td><td>' + dest + '</td><td>' + what + '</td><td class="st">' + esc(entry.status == null ? '…' : entry.status) + '</td>';
    tr.onclick = function () {
      var next = tr.nextSibling;
      if (next && next.className === 'detail') { next.remove(); return; }
      var d = document.createElement('tr'); d.className = 'detail';
      var pretty = function (t) { var j = parseJSON(t); return j ? JSON.stringify(j, null, 2) : (t || ''); };
      d.innerHTML = '<td colspan="5"><b>' + esc(entry.method + ' ' + entry.url) + '</b><br><br><b>Request body</b><pre>' + esc(pretty(entry.body)) +
        '</pre><br><b>Response</b><pre>' + esc(pretty(entry.response)) + '</pre></td>';
      tr.parentNode.insertBefore(d, tr.nextSibling);
    };
    var tbody = $('wire');
    tbody.insertBefore(tr, tbody.firstChild);
    renderBuckets(); renderVerdict();
  }

  function renderBuckets() {
    var keys = Object.keys(buckets);
    var html = APPS.map(function (a) {
      var b = a.key ? buckets[a.key] : null;
      var cls = 'bucket ' + a.platform + (a === expectedApp ? ' expected' : '') + (b && b.requests ? ' hit' : '');
      return '<div class="' + cls + '"><h3>' + esc(a.label) + '</h3><div class="sub">Braze app for <b>' + a.platform + '</b>' +
        (a === expectedApp ? ' · <i>should receive this browser\'s data</i>' : '') + '</div>' +
        (a.key ? '<div class="count">' + (b ? b.events.length : 0) + '</div><div class="sub">events in ' + (b ? b.requests : 0) + ' requests · key ' + esc(short(a.key)) + '</div>' +
          (b && b.events.length ? '<ul>' + b.events.slice(-8).map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>' : '')
          : '<div class="sub" style="margin-top:10px">No API key entered in Setup</div>') + '</div>';
    }).join('');
    var unknown = keys.filter(function (k) { return !appForKey(k); });
    var uEvents = 0; unknown.forEach(function (k) { uEvents += buckets[k].events.length; });
    html += '<div class="bucket unknown' + (unknown.length ? ' hit' : '') + '"><h3>Other Braze keys</h3><div class="sub">keys not entered in Setup</div><div class="count">' + uEvents + '</div>' +
      (unknown.length ? '<ul>' + unknown.map(function (k) { return '<li><code>' + esc(short(k)) + '</code>: ' + buckets[k].events.length + ' events</li>'; }).join('') + '</ul>' : '') + '</div>';
    $('buckets').innerHTML = html;
  }

  function renderVerdict() {
    var v = $('verdict');
    if (S.notConfigured) {
      v.className = 'verdict warn';
      v.innerHTML = '<b>Setup needed</b>Open <i>Setup</i> on the left, paste your mParticle Web input key and the three Braze app keys, then Save &amp; reload.';
      return;
    }
    var hitKeys = Object.keys(buckets).filter(function (k) { return buckets[k].requests > 0; });
    if (!hitKeys.length) {
      var kits = S.kitInfo;
      v.className = 'verdict';
      v.innerHTML = '<b>No Braze traffic from this browser yet</b>' + (kits && kits.configured === 0
        ? 'mParticle sent this browser <b>no Braze kit</b>. Check that a Braze connection exists on this Web input and is active for the ' + (settings.devMode !== false ? 'Development' : 'Production') + ' environment.'
        : 'Log in, then send an event. The Braze kit batches requests, so allow a few seconds.');
      return;
    }
    var expectedHit = expectedApp.key && hitKeys.indexOf(expectedApp.key) > -1;
    var others = hitKeys.filter(function (k) { return k !== expectedApp.key; });
    var namesOf = function (ks) { return ks.map(function (k) { var a = appForKey(k); return a ? a.label + ' (' + a.platform + ')' : 'unlabelled key ' + short(k); }).join(', '); };
    if (expectedHit && !others.length) {
      v.className = 'verdict good';
      v.innerHTML = '<b>✓ Separated correctly</b>Everything this <b>' + platform + '</b> browser sent reached ' + esc(expectedApp.label) + ' only.';
    } else if (!expectedHit && others.length === 1) {
      v.className = 'verdict bad';
      v.innerHTML = '<b>✗ Collapsed into one app</b>This <b>' + platform + '</b> browser\'s data went to <b>' + esc(namesOf(others)) +
        '</b>, not ' + esc(expectedApp.label) + '. In Braze, "Apps Used", app-level reporting and app-targeted IAMs/Content Cards will treat this ' + platform + ' user as a ' + esc(namesOf(others)) + ' user. The only way to tell platforms apart is the <code>platform</code> property or attribute.';
    } else {
      v.className = 'verdict bad';
      v.innerHTML = '<b>✗ Data from one platform reached ' + hitKeys.length + ' Braze apps</b>This <b>' + platform + '</b> browser sent data to: ' + esc(namesOf(hitKeys)) + '.';
    }
  }

  window.__wiretap.forEach(addRow);
  document.addEventListener('wiretap', function (e) { addRow(e.detail); });
  document.addEventListener('wiretap-update', function (e) {
    var row = $('w' + e.detail.id); if (row) row.querySelector('.st').textContent = e.detail.status;
  });

  /* ---------- SDK log ---------- */
  function renderSdkLog() {
    $('sdklog').innerHTML = S.sdkLog.slice(-250).reverse().map(function (l) {
      return '<div class="' + l.level + '">' + time(l.t) + ' ' + esc(l.msg) + '</div>';
    }).join('');
  }
  document.addEventListener('sdklog', function () { clearTimeout(renderSdkLog._t); renderSdkLog._t = setTimeout(renderSdkLog, 150); });

  /* ---------- status + kit discovery ---------- */
  function isBraze(k) {
    var n = String((k && (k.name || k.Name)) || '').toLowerCase();
    return n.indexOf('appboy') > -1 || n.indexOf('braze') > -1 || (k && (k.moduleId === 28 || k.id === 28));
  }
  function filterText(k) {
    var bits = [];
    var ua = k.filteringUserAttributeValue, ea = k.filteringEventAttributeValue;
    if (ua && (ua.userAttributeName || ua.value)) bits.push('user attribute rule: ' + (ua.includeOnMatch === false ? 'do NOT forward' : 'only forward') + ' when hash(' + (ua.userAttributeName || '?') + ') = ' + (ua.userAttributeValue || ua.value || '?'));
    if (ea && (ea.eventAttributeName || ea.value)) bits.push('event attribute rule present');
    if (k.filteringConsentRuleValues && k.filteringConsentRuleValues.values && k.filteringConsentRuleValues.values.length) bits.push('consent rule present');
    return bits.length ? bits.join('; ') : 'no forwarding rules';
  }

  function discoverKits() {
    var info = { configured: null, active: null, list: [] };
    try {
      var cfg = (mp().config && mp().config.kitConfigs) || (mp().getInstance && mp().getInstance()._Store && mp().getInstance()._Store.SDKConfig && mp().getInstance()._Store.SDKConfig.kitConfigs) || null;
      if (Array.isArray(cfg)) {
        var braze = cfg.filter(isBraze);
        info.configured = braze.length;
        info.list = braze.map(function (k) {
          var s = k.settings || {};
          return { key: s.apiKey, cluster: s.cluster || s.dataCenterLocation, idType: s.userIdentificationType, conn: k.connectionId || k.id || '', rules: filterText(k), raw: k };
        });
      }
    } catch (e) {}
    try {
      var inst = mp().getInstance ? mp().getInstance() : mp();
      var active = inst._getActiveForwarders ? inst._getActiveForwarders() : null;
      if (Array.isArray(active)) info.active = active.filter(isBraze).length;
    } catch (e) {}
    S.kitInfo = info;
    var html;
    if (info.configured == null) {
      html = '<span class="muted">Could not read the kit list from this SDK version. Check the wire log for the Braze API key(s) in use.</span>';
    } else if (!info.configured) {
      html = '<b>0 Braze connections</b> on this input for this environment.';
    } else {
      html = '<div style="margin-bottom:8px"><b>' + info.configured + '</b> Braze connection(s) configured on this Web input' +
        (info.active != null ? ' · <b>' + info.active + '</b> active for the current user' : '') +
        (info.configured > 1 ? ' · <span style="color:var(--bad)">this page has only <b>one</b> Braze Web SDK, so every kit calls <code>initialize()</code> on the same object</span>' : '') + '</div>' +
        '<table><thead><tr><th>Braze app</th><th>API key</th><th>Cluster</th><th>external_id from</th><th>Forwarding rules</th></tr></thead><tbody>' +
        info.list.map(function (k) {
          return '<tr><td>' + tagFor(appForKey(k.key)) + '</td><td><code>' + esc(short(k.key)) + '</code></td><td><code>' + esc(k.cluster || '') + '</code></td><td>' + esc(k.idType || '') + '</td><td>' + esc(k.rules) + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
    $('kits').innerHTML = html;
    renderVerdict();
  }

  function renderStatus() {
    var rows = [];
    var loaded = !!(mp() && mp().getVersion && typeof mp().getVersion === 'function' && mp().Identity && mp().Identity.getCurrentUser);
    var ver = '…'; try { ver = mp().getVersion(); } catch (e) {}
    rows.push(['Platform', '<span class="tag ' + platform + '">' + platform + '</span>']);
    rows.push(['mParticle SDK', S.notConfigured ? 'not configured' : (loaded ? 'loaded · v' + esc(ver) : 'loading…')]);
    var u = currentUser();
    if (u) {
      rows.push(['MPID', '<code>' + esc(u.getMPID()) + '</code>']);
      var ids = {}; try { ids = u.getUserIdentities().userIdentities || {}; } catch (e) {}
      rows.push(['Customer ID', ids.customerid ? '<code>' + esc(ids.customerid) + '</code>' : '<span class="muted">anonymous</span>']);
      var attrs = {}; try { attrs = u.getAllUserAttributes() || {}; } catch (e) {}
      rows.push(['User attrs', Object.keys(attrs).length ? '<code>' + esc(JSON.stringify(attrs)) + '</code>' : '<span class="muted">none</span>']);
    }
    var bz = window.braze || window.appboy;
    if (bz) {
      try { rows.push(['Braze device', '<code>' + esc(bz.getDeviceId ? bz.getDeviceId() : '?') + '</code>']); } catch (e) {}
      try { var bu = bz.getUser && bz.getUser(); if (bu && bu.getUserId) { var uid = bu.getUserId(); rows.push(['Braze user', uid ? '<code>' + esc(uid) + '</code>' : '<span class="muted">anonymous</span>']); } } catch (e) {}
    }
    $('status').innerHTML = rows.map(function (r) { return '<div>' + r[0] + '</div><div>' + r[1] + '</div>'; }).join('');
  }

  renderBuckets(); renderVerdict(); renderStatus();
  if (!S.notConfigured) {
    mp().ready(function () { renderStatus(); setTimeout(discoverKits, 300); setTimeout(discoverKits, 2500); });
    document.addEventListener('identity', renderStatus);
    setInterval(renderStatus, 3000);
  } else {
    $('kits').textContent = 'Not configured yet.';
  }
})();
