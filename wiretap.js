/*
 * wiretap.js — loads BEFORE the mParticle snippet.
 * Wraps fetch, XMLHttpRequest and sendBeacon so every request the page makes to
 * mParticle or Braze is copied into window.__wiretap (and announced via a DOM event).
 * Nothing is blocked or modified: requests go out exactly as they would anyway.
 */
(function () {
  'use strict';
  var log = (window.__wiretap = window.__wiretap || []);

  function classify(url) {
    if (!url) return null;
    var u = String(url);
    if (/identity\.mparticle\.com/i.test(u)) return 'mp-identity';
    if (/mparticle\.com\/v\d\/JS\/[^/]+\/events/i.test(u)) return 'mp-events';
    if (/mparticle\.com/i.test(u) && /config/i.test(u)) return 'mp-config';
    if (/mparticle\.com/i.test(u)) return 'mp-other';
    if (/braze\.(com|eu)|appboy\.(com|eu)/i.test(u)) return 'braze';
    return null;
  }

  function bodyToText(body) {
    if (body == null) return '';
    if (typeof body === 'string') return body;
    try {
      if (body instanceof URLSearchParams) return body.toString();
      if (body instanceof Blob) return '[blob]';
      if (body instanceof FormData) {
        var o = {};
        body.forEach(function (v, k) { o[k] = v; });
        return JSON.stringify(o);
      }
      if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
        return new TextDecoder().decode(body);
      }
    } catch (e) {}
    return String(body);
  }

  function record(kind, transport, method, url, body) {
    var entry = {
      id: log.length + 1,
      t: new Date(),
      kind: kind,
      transport: transport,
      method: (method || 'GET').toUpperCase(),
      url: String(url),
      body: bodyToText(body),
      status: null,
      response: null
    };
    log.push(entry);
    try { document.dispatchEvent(new CustomEvent('wiretap', { detail: entry })); } catch (e) {}
    return entry;
  }

  function update(entry, status, responseText) {
    entry.status = status;
    if (responseText && responseText.length < 200000) entry.response = responseText;
    try { document.dispatchEvent(new CustomEvent('wiretap-update', { detail: entry })); } catch (e) {}
  }

  // fetch
  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url);
      var kind = classify(url);
      if (!kind) return origFetch.apply(this, arguments);
      var entry = record(kind, 'fetch', (init && init.method) || (input && input.method), url, init && init.body);
      return origFetch.apply(this, arguments).then(function (res) {
        try {
          res.clone().text().then(function (txt) { update(entry, res.status, txt); }, function () { update(entry, res.status); });
        } catch (e) { update(entry, res.status); }
        return res;
      }, function (err) { update(entry, 'network error'); throw err; });
    };
  }

  // XMLHttpRequest
  var XO = XMLHttpRequest.prototype.open;
  var XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__wt = { method: method, url: url, kind: classify(url) };
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    var meta = this.__wt;
    if (meta && meta.kind) {
      var entry = record(meta.kind, 'xhr', meta.method, meta.url, body);
      var xhr = this;
      xhr.addEventListener('loadend', function () {
        var txt = null;
        try { if (!xhr.responseType || xhr.responseType === 'text') txt = xhr.responseText; } catch (e) {}
        update(entry, xhr.status, txt);
      });
    }
    return XS.apply(this, arguments);
  };

  // sendBeacon
  if (navigator.sendBeacon) {
    var SB = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {
      var kind = classify(url);
      if (kind) update(record(kind, 'beacon', 'POST', url, data), 'beacon');
      return SB(url, data);
    };
  }
})();
