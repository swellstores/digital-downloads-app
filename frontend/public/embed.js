// Digital Downloads storefront blocks (swell.json storefront.embeds). A storefront that supports Swell app blocks loads
// this file once on pages that hold one of them, and mounts each placed block through its block registry.
//   downloads       Your downloads. On the account overview: every purchase. On an order's account page: that order's
//                   products. On the thank-you page /downloads/order/<checkout id>: that order's files and keys, and
//                   what to say before they're ready or after the page closed. Anywhere else: nothing.
//   find_downloads  For guests: an email field that posts find_downloads, which emails their download links.
// Everything renders into the block's own shadow root, in the theme's colors and fonts (--swell-* properties), and
// reads only from this app, through the storefront's app proxy (context.proxy), with the words in the shopper's
// language (Storefront text). The data holds no file address: each button is a plain form posting the app's action
// to the storefront (/__site/actions/digital_downloads/<action>), which checks the shopper, calls the app and applies
// its answer: the file, a message at the top of the page, or a reload.
(function () {
  'use strict';

  var APP = 'digital_downloads';
  // Shown only when the app can't be reached at all, so it has no Storefront text to say it with
  var FAILED = 'Your downloads can’t be shown right now. Try again in a few minutes.';
  var STATUS = ['consent', 'limit', 'suspended', 'ended', 'expired', 'revoked', 'canceled', 'refunded'];
  var SIZE_UNITS = ['kilobyte', 'megabyte', 'gigabyte'];
  var STATES = ['ready', 'preparing', 'awaiting_payment', 'closed'];

  var R = 'var(--swell-radius,8px)';
  var LINE = '1px solid var(--swell-color-border,#e5e5e5)';
  var TINT = 'color-mix(in srgb,var(--swell-color-text,#1a1a1a) 5%,transparent)';
  var CSS =
    ':host{display:block;container-type:inline-size;color:var(--swell-color-text,#1a1a1a);font-family:var(--swell-font-body,system-ui,sans-serif);line-height:1.5}' +
    '*{box-sizing:border-box}' +
    'h1,h2,h3,h4,p{margin:0}' +
    'ul{margin:0;padding:0;list-style:none}' +
    '.dl{display:block}' +
    '.thanks{max-width:760px;margin:0 auto}' +
    '.title{margin:0 0 12px;font-family:var(--swell-font-heading,inherit);font-size:1.2em;font-weight:600;line-height:1.3}' +
    '.page-title{margin:0 0 12px;font-family:var(--swell-font-heading,inherit);font-size:2.4em;font-weight:600;line-height:1.12;letter-spacing:-.01em;overflow-wrap:anywhere}' +
    '@container (max-width:600px){.page-title{font-size:1.9em}}' +
    '.lead{margin:0 0 24px;font-size:.94em;color:var(--swell-color-muted,#666)}' +
    '.text{margin:0 0 16px;max-width:60ch}' +
    '.list{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}' +
    '.card{min-width:0;padding:18px 20px;border:' + LINE + ';border-radius:' + R + ';background:var(--swell-color-surface,#fff)}' +
    '.head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 16px}' +
    '.name{font-family:inherit;font-size:1em;font-weight:600;line-height:1.4;overflow-wrap:anywhere}' +
    '.variant{font-weight:400;color:var(--swell-color-muted,#666)}' +
    '.status{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:.9em;color:var(--swell-color-muted,#666)}' +
    '.badge{display:inline-block;padding:2px 10px;border:' + LINE + ';border-radius:999px;font-size:.78em;font-weight:600;line-height:1.6;color:var(--swell-color-text,#1a1a1a);white-space:nowrap}' +
    '.how{margin-top:10px;max-width:70ch;font-size:.94em;line-height:1.6;white-space:pre-line;overflow-wrap:anywhere}' +
    '.consent{margin-top:14px;padding:16px 18px;border-radius:calc(' + R + '*.6);background:' + TINT + '}' +
    '.consent-h{margin:0 0 6px;font-family:inherit;font-size:.94em;font-weight:600}' +
    '.consent p{margin:0 0 14px;max-width:70ch;font-size:.94em;line-height:1.6}' +
    '.consent .later{margin:12px 0 0;font-size:.82em;color:var(--swell-color-muted,#666)}' +
    '.files{margin-top:14px;border-top:' + LINE + '}' +
    '.file{display:flex;align-items:center;justify-content:space-between;gap:10px 20px;padding:12px 0}' +
    '.file+.file{border-top:' + LINE + '}' +
    '.file:last-child{padding-bottom:0}' +
    '.file>div:first-child{min-width:0}' +
    '.file-name{display:block;font-size:.94em;font-weight:600;line-height:1.4;overflow-wrap:anywhere}' +
    '.facts{display:block;margin-top:2px;font-size:.82em;line-height:1.5;color:var(--swell-color-muted,#666);font-variant-numeric:tabular-nums}' +
    '.acts{display:flex;flex:none;flex-wrap:wrap;align-items:center;gap:8px}' +
    'form{display:flex;margin:0}' +
    '.btn{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 16px;border:1px solid var(--swell-color-accent,#1a1a1a);border-radius:' + R + ';background:var(--swell-color-accent,#1a1a1a);color:var(--swell-color-on-accent,#fff);font:inherit;font-size:.94em;font-weight:600;line-height:1.2;text-align:center;text-decoration:none;text-transform:var(--swell-button-case,none);letter-spacing:var(--swell-button-tracking,normal);cursor:pointer;white-space:nowrap}' +
    '.btn.secondary{background:transparent;color:var(--swell-color-accent,#1a1a1a)}' +
    '.btn:hover{filter:brightness(1.08)}' +
    '.btn:focus-visible,a:focus-visible,input:focus-visible{outline:2px solid var(--swell-color-accent,#1a1a1a);outline-offset:2px}' +
    '.none{font-size:.94em;font-weight:600}' +
    '.part,.orders{margin-top:14px;padding-top:14px;border-top:' + LINE + '}' +
    '.sub{margin:0 0 8px;font-family:inherit;font-size:.75em;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--swell-color-muted,#666)}' +
    '.keys{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;max-width:560px}' +
    '.key{display:block;padding:10px 12px;border:' + LINE + ';border-radius:calc(' + R + '*.6);background:' + TINT + ';font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.94em;line-height:1.5;letter-spacing:.02em;-webkit-user-select:all;user-select:all;overflow-wrap:anywhere}' +
    '.key.off{color:var(--swell-color-muted,#666);text-decoration:line-through}' +
    '.devices{margin-top:6px}' +
    '.device{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:40px;padding:6px 0;font-size:.94em}' +
    '.device>span{min-width:0;overflow-wrap:anywhere}' +
    '.orders{font-size:.82em;color:var(--swell-color-muted,#666)}' +
    'a{color:inherit;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}' +
    '.link{color:var(--swell-color-text,#1a1a1a);font-weight:600}' +
    '.guests{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin-top:12px}' +
    '.guest{display:flex;align-items:center;justify-content:space-between;gap:10px 20px;padding:14px 20px;border-radius:' + R + ';background:' + TINT + ';font-size:.94em}' +
    '.guest p{min-width:0}' +
    '.more,.note{font-size:.94em;color:var(--swell-color-muted,#666)}' +
    '.more{margin-top:14px}' +
    '.more a{white-space:nowrap}' +
    '.empty{padding:18px;border:1px dashed var(--swell-color-border,#d4d4d4);border-radius:' + R + ';font-size:.94em;color:var(--swell-color-muted,#666)}' +
    '.find{max-width:560px}' +
    '.find .note{margin:0 0 16px}' +
    '.find-form{display:grid;gap:8px}' +
    '.find label{font-size:.94em;font-weight:600}' +
    '.row .btn{min-height:44px}' +
    '.row{display:flex;flex-wrap:wrap;gap:8px}' +
    'input{flex:1 1 220px;min-width:0;min-height:44px;padding:0 12px;border:1px solid var(--swell-color-border,#d4d4d4);border-radius:' + R + ';background:var(--swell-color-background,#fff);color:inherit;font:inherit}' +
    '.sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}' +
    '.sk{height:.9em;border-radius:4px;background:color-mix(in srgb,var(--swell-color-text,#1a1a1a) 9%,transparent);animation:pulse 1.4s ease-in-out infinite}' +
    '.sk+.sk{margin-top:12px}.sk.h{width:9em;height:1.2em;margin-bottom:14px}.sk.big{width:60%;height:2em;margin-bottom:22px}' +
    '.sk.w1{width:35%}.sk.w2{width:70%}.sk.w3{width:50%}' +
    '@keyframes pulse{50%{opacity:.5}}' +
    '@media (prefers-reduced-motion:reduce){.sk{animation:none}}' +
    '@container (max-width:600px){' +
    '.card{padding:16px}' +
    '.file,.guest{flex-direction:column;align-items:stretch}' +
    '.acts form,.guest form,.consent form{flex:1}' +
    '.acts .btn,.guest .btn,.consent .btn{flex:1;white-space:normal}' +
    '.row .btn{flex:1 1 100%}' +
    '}';

  var sheet = null;
  function styles(root) {
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
    }
    root.adoptedStyleSheets = [sheet];
  }

  // A small element builder: h('p', {class: 'x'}, 'text', child). Text is always set as text, never as HTML.
  function h(tag, attrs) {
    var el = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined || c === false || c === '') continue;
      el.append(typeof c === 'string' || typeof c === 'number' ? String(c) : c);
    }
    return el;
  }

  function show(root, node) {
    if (node) root.replaceChildren(node);
    else root.replaceChildren();
  }

  // ---------- words, dates and sizes ----------

  function fill(template, vars) {
    return String(template || '').replace(/\{(\w+)\}/g, function (m, k) {
      return vars && Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m;
    });
  }

  function plural(text, key, count, locale, vars) {
    var form = count === 1 ? 'one' : 'other';
    try {
      form = new Intl.PluralRules(locale).select(count) === 'one' ? 'one' : 'other';
    } catch (e) {}
    return fill(text[key + '_' + form], vars || { count: count });
  }

  function intl(make, locale) {
    try {
      return make(locale);
    } catch (e) {
      return make('en-US');
    }
  }

  // The UTC calendar day, as the dashboard and the emails show it
  function dateText(iso, locale) {
    var at = typeof iso === 'string' ? new Date(iso) : null;
    if (!at || isNaN(at.getTime())) return '';
    return intl(function (tag) {
      return new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeZone: 'UTC' }).format(at);
    }, locale);
  }

  // "46 MB", "2.1 MB", "512 kB"
  function sizeText(bytes, locale) {
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes <= 0) return '';
    var value = Math.max(1, bytes / 1024);
    var unit = 0;
    while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
      value /= 1024;
      unit++;
    }
    return intl(function (tag) {
      return new Intl.NumberFormat(tag, { style: 'unit', unit: SIZE_UNITS[unit], unitDisplay: 'short', maximumFractionDigits: value >= 10 || unit === 0 ? 0 : 1 }).format(value);
    }, locale);
  }

  function localeOf(context) {
    return (context.storefront && context.storefront.locale) || document.documentElement.lang || undefined;
  }

  // ---------- where the block is ----------

  // The page's address without a language prefix (/es/account → /account), and that prefix for the links it makes
  function pageAt() {
    var path = location.pathname.replace(/\/+$/, '') || '/';
    var m = path.match(/^(\/[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?)(\/(?:account|downloads)(?:\/.*)?)$/);
    return m ? { base: m[1], path: m[2] } : { base: '', path: path };
  }

  function decode(part) {
    try {
      return decodeURIComponent(part);
    } catch (e) {
      return part;
    }
  }

  // Which account page this is: the host says (context.page.view, Wave since December 2026), else the address does
  function accountViewOf(context) {
    var page = context.page;
    return page && page.type === 'account' && typeof page.view === 'string' ? page.view : null;
  }

  // The order an account order page shows: its number as the host gives it, else read from the page's address,
  // /account/orders/<number>
  function accountOrderOf(context, at) {
    var page = context.page;
    if (accountViewOf(context) === 'order') return page && typeof page.number === 'string' && page.number ? page.number : null;
    var m = at.path.match(/^\/account\/orders\/([^/]+)$/);
    return m ? decode(m[1]) : null;
  }

  // The thank-you page, the app's page /downloads/order/<checkout id>: its params when the host gives them
  function checkoutOf(context, at) {
    var page = context.page;
    if (page && page.type === 'app' && page.params && typeof page.params.checkout === 'string') return page.params.checkout;
    var m = at.path.match(/^\/downloads\/order\/([a-f0-9]{32})$/);
    return m ? m[1] : null;
  }

  function viewOf(context, at) {
    var checkout = checkoutOf(context, at);
    if (checkout) return { kind: 'thanks', checkout: checkout };
    var accountView = accountViewOf(context);
    if (accountView ? accountView === 'overview' : at.path === '/account') return { kind: 'overview' };
    if (accountView && accountView !== 'order') return null;
    var number = accountOrderOf(context, at);
    return number ? { kind: 'order', number: number } : null;
  }

  // ---------- reading ----------

  function qs(params) {
    var parts = [];
    for (var k in params) if (params[k] !== undefined && params[k] !== null && params[k] !== '') parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
    return parts.length ? '?' + parts.join('&') : '';
  }

  function request(context, path, params, signal) {
    return fetch(context.proxy + path + qs(params), { headers: { accept: 'application/json' }, credentials: 'same-origin', signal: signal }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  // The block's data: what the host read for it on the server (context.data, {status, value}: the thank-you page's
  // primary source, whose answer carries the words as value.text), else the app's own route. Words the host didn't
  // send come from /text.
  function load(context, path, params, signal) {
    var data = context.data;
    if (data && typeof data === 'object' && typeof data.status === 'string') {
      var text = (data.value && typeof data.value === 'object' && data.value.text) || data.text || context.text;
      if (text && typeof text === 'object') return Promise.resolve({ status: data.status, value: data.value, text: text });
      return request(context, '/text', { locale: params.locale }, signal).then(function (words) {
        return { status: data.status, value: data.value, text: words.text };
      });
    }
    return request(context, path, params, signal);
  }

  // ---------- forms ----------

  // A plain form to the storefront's app action route, with the page to come back to
  function action(name, fields, back, button) {
    var form = h('form', { method: 'post', action: '/__site/actions/' + APP + '/' + name }, h('input', { type: 'hidden', name: '_return', value: back }));
    for (var k in fields) form.append(h('input', { type: 'hidden', name: k, value: fields[k] }));
    form.append(button);
    return form;
  }

  // A button whose words a screen reader hears with what it's for: "Download Presets"
  function button(kind, label, named) {
    return h('button', { type: 'submit', class: kind === 'primary' ? 'btn' : 'btn secondary' }, label, named ? h('span', { class: 'sr' }, ' ' + named) : null);
  }

  // ---------- the product cards ----------

  function records(v) {
    return Array.isArray(v)
      ? v.filter(function (x) {
          return !!x && typeof x === 'object';
        })
      : [];
  }

  function filled(v) {
    return typeof v === 'string' && v !== '';
  }

  function numbersOf(orders) {
    var seen = [];
    records(orders).forEach(function (o) {
      if (filled(o.number) && seen.indexOf(o.number) < 0) seen.push(o.number);
    });
    return seen;
  }

  function productsOf(v) {
    return records(v).filter(function (p) {
      return filled(p.name);
    });
  }

  // forms: which actions the buttons post (the thank-you page's name the order by `checkout`), whether devices get
  // Remove and products their order links, and `top`: the cards sit right under the page's h1 (names h2, else h3)
  function cards(products, text, o) {
    var locale = o.locale;
    var word = function (code) {
      return text['status_' + (code && STATUS.indexOf(code) >= 0 ? code : 'other')];
    };
    // a product waiting for the buyer's agreement asks for it once per order: in the first such card
    var asked = {};
    products.forEach(function (p, i) {
      var key = 'o' + (p.consent_order || '');
      if (p.status === 'consent' && !(key in asked)) asked[key] = i;
    });

    var list = h('ul', { class: 'list' });
    products.forEach(function (p, i) {
      var off = p.status && p.status !== 'active' ? p.status : null;
      var consent = off === 'consent';
      var ask = consent && asked['o' + (p.consent_order || '')] === i && !!(o.checkout || p.consent_order);
      var until = off ? '' : dateText(p.date_expires, locale);
      var later = dateText(p.consent_until, locale);
      var files = records(p.files).filter(function (f) {
        return filled(f.name) && filled(f.id) && filled(f.grant_id);
      });
      var keys = consent
        ? []
        : records(p.keys).filter(function (k) {
            return filled(k.key);
          });
      var orders = o.orders ? numbersOf(p.orders) : [];
      var how = typeof p.instructions === 'string' && (files.length || keys.length) ? p.instructions.trim() : '';

      var card = h('li', { class: 'card' });
      var name = h(o.top ? 'h2' : 'h3', { class: 'name' }, p.name, filled(p.variant) ? h('span', { class: 'variant' }, ' · ' + p.variant) : null);
      var status = off
        ? h('p', { class: 'status' }, h('span', { class: 'badge' }, word(off)), off === 'suspended' ? h('a', { class: 'link', href: o.base + '/account/subscriptions' }, text.manage_subscription) : null)
        : until
          ? h('p', { class: 'status' }, fill(text.until, { date: until }))
          : null;
      card.append(h('div', { class: 'head' }, name, status));

      if (ask) {
        var agreeFields = o.checkout ? { checkout: o.checkout } : { order: p.consent_order };
        card.append(
          h(
            'div',
            { class: 'consent' },
            h(o.top ? 'h3' : 'h4', { class: 'consent-h' }, text.consent_title),
            h('p', null, text.consent_text),
            action(o.forms.agree, agreeFields, o.back, button('primary', text.consent_agree, p.consent_order ? fill(text.for_order, { number: p.consent_order }) : null)),
            later ? h('p', { class: 'later' }, fill(text.consent_later, { date: later })) : null,
          ),
        );
      }

      if (how) card.append(h('p', { class: 'how' }, how));

      if (files.length) {
        var fileList = h('ul', { class: 'files' });
        files.forEach(function (f) {
          var active = !f.status || f.status === 'active';
          var facts = [
            filled(f.type) ? f.type : '',
            sizeText(f.size, locale),
            filled(f.version) ? fill(text.version, { version: f.version }) : '',
            active && typeof f.downloads_left === 'number' ? plural(text, 'left', f.downloads_left, locale) : '',
          ]
            .filter(Boolean)
            .join(' · ');
          var fields = { grant: f.grant_id, file: f.id };
          if (o.checkout) fields = { checkout: o.checkout, grant: f.grant_id, file: f.id };
          var acts = null;
          if (active) {
            acts = h(
              'div',
              { class: 'acts' },
              f.viewable === true ? action(o.forms.view, fields, o.back, button('secondary', text.view, f.name)) : null,
              action(o.forms.download, fields, o.back, button('primary', f.kind === 'link' ? text.open : text.download, f.name)),
            );
          } else if (f.status !== 'consent') {
            // Never a disabled button: it says why there is none
            acts = h('span', { class: 'none' }, word(f.status));
          }
          fileList.append(h('li', { class: 'file' }, h('div', null, h('span', { class: 'file-name' }, f.name), facts ? h('span', { class: 'facts' }, facts) : null), acts));
        });
        card.append(fileList);
      }

      if (keys.length) {
        var keyList = h('ul', { class: 'keys' });
        keys.forEach(function (k) {
          var revoked = k.status === 'revoked';
          var used = typeof k.activations_used === 'number' ? k.activations_used : 0;
          var expires = dateText(k.date_expires, locale);
          var facts = revoked
            ? text.key_revoked
            : [typeof k.activation_limit === 'number' ? plural(text, 'key_devices', k.activation_limit, locale, { used: used, count: k.activation_limit }) : '', expires ? fill(text.key_until, { date: expires }) : '']
                .filter(Boolean)
                .join(' · ');
          var devices = revoked
            ? []
            : records(k.devices).filter(function (d) {
                return filled(d.instance_id);
              });
          var item = h('li', null, h('code', { class: revoked ? 'key off' : 'key' }, k.key), facts ? h('span', { class: 'facts' }, facts) : null);
          if (devices.length) {
            var deviceList = h('ul', { class: 'devices' });
            devices.forEach(function (d) {
              var label = filled(d.name) ? d.name : d.instance_id;
              deviceList.append(
                h(
                  'li',
                  { class: 'device' },
                  h('span', null, label),
                  o.devices ? action('remove_device', { key: k.key, device: d.instance_id }, o.back, button('secondary', text.remove_device, label)) : null,
                ),
              );
            });
            item.append(deviceList);
          }
          keyList.append(item);
        });
        card.append(h('div', { class: 'part' }, h(o.top ? 'h3' : 'h4', { class: 'sub' }, plural(text, 'keys', keys.length, locale)), keyList));
      }

      if (orders.length) {
        var line = h('p', { class: 'orders' }, plural(text, 'orders', orders.length, locale) + ' ');
        orders.forEach(function (n, j) {
          if (j) line.append(', ');
          line.append(h('a', { href: o.base + '/account/orders/' + encodeURIComponent(n) }, fill(text.order_number, { number: n })));
        });
        card.append(line);
      }

      list.append(card);
    });
    return list;
  }

  // ---------- Your downloads: the account ----------

  function library(answer, view, o) {
    var text = answer.text;
    var heading = h('h2', { class: 'title' }, o.heading || text.title);
    var frame = function () {
      var box = h('section', { class: 'dl', 'aria-label': o.heading || text.title }, heading);
      for (var i = 0; i < arguments.length; i++) if (arguments[i]) box.append(arguments[i]);
      return box;
    };
    if (answer.status === 'signed_out') {
      return view.kind === 'overview' ? frame(h('p', { class: 'note' }, h('a', { class: 'link', href: o.base + '/account/login?return=' + encodeURIComponent(o.back) }, text.sign_in))) : null;
    }
    if (answer.status !== 'ok') return view.kind === 'overview' ? frame(h('p', { class: 'note' }, text.unavailable)) : null;

    var value = answer.value && typeof answer.value === 'object' ? answer.value : {};
    var number = view.kind === 'order' ? view.number : null;
    var products = productsOf(value.products).filter(function (p) {
      return !number || numbersOf(p.orders).indexOf(number) >= 0;
    });
    var guests = numbersOf(value.guest_orders).filter(function (n) {
      return !number || n === number;
    });
    if (!products.length && !guests.length) return number ? null : frame(h('p', { class: 'empty' }, text.empty));

    var guestList = null;
    if (guests.length) {
      guestList = h('ul', { class: 'guests' });
      guests.forEach(function (n) {
        guestList.append(
          h('li', { class: 'guest' }, h('p', null, fill(text.guest_order, { number: n })), action('resend_email', { order: n }, o.back, button('secondary', text.guest_send, fill(text.for_order, { number: n })))),
        );
      });
    }
    return frame(
      products.length ? cards(products, text, { locale: o.locale, back: o.back, base: o.base, forms: { download: 'download', view: 'view', agree: 'agree' }, devices: true, orders: !number, top: false }) : null,
      guestList,
      value.more === true && !number ? h('p', { class: 'more' }, text.more + ' ', h('a', { class: 'link', href: o.base + '/account/orders' }, text.more_link)) : null,
    );
  }

  // ---------- Your downloads: the thank-you page ----------

  function thanks(answer, view, o) {
    if (answer.status !== 'ok' || !answer.value || typeof answer.value !== 'object') return null;
    var text = answer.text;
    var data = answer.value;
    var state = STATES.indexOf(data.state) >= 0 ? data.state : null;
    var products = state === 'ready' ? productsOf(data.products) : [];
    if (!state || (state === 'ready' && !products.length)) return null;
    var number = data.order && filled(data.order.number) ? data.order.number : '';
    var order = number ? h('p', { class: 'lead' }, fill(text.order, { number: number })) : null;
    var box = h('section', { class: 'dl thanks' });

    if (state === 'ready') {
      // nothing is ready to download until the buyer agrees
      var locked = products.some(function (p) {
        return p.status === 'consent';
      });
      box.append(
        h('h1', { class: 'page-title' }, locked ? text.order_thanks : text.order_ready),
        order || '',
        cards(products, text, { locale: o.locale, back: o.back, base: o.base, checkout: view.checkout, forms: { download: 'order_download', view: 'order_view', agree: 'order_agree' }, devices: false, orders: false, top: true }),
      );
      if (data.more === true) box.append(h('p', { class: 'more' }, text.order_more));
      box.append(h('p', { class: 'more' }, text.order_emailed));
    } else if (state === 'preparing') {
      // "Check again" names the page with a new query, which the browser fetches instead of showing its own copy
      var again = Number(new URLSearchParams(location.search).get('again')) || 0;
      box.append(
        h('div', { role: 'status' }, h('h1', { class: 'page-title' }, text.order_preparing), h('p', { class: 'text' }, text.order_preparing_text)),
        h('a', { class: 'btn', href: location.pathname + '?again=' + (again + 1) }, text.order_check),
      );
    } else {
      box.append(h('h1', { class: 'page-title' }, text.title), order || '', h('p', { class: 'text' }, state === 'closed' ? text.order_closed : text.order_awaiting));
      if (state === 'closed') box.append(h('a', { class: 'btn', href: o.base + '/account/login' }, text.order_sign_in));
    }
    return box;
  }

  // A card-shaped placeholder while the data loads
  function skeleton(big) {
    return h(
      'div',
      { class: big ? 'dl thanks' : 'dl', 'aria-busy': 'true' },
      h('div', { class: big ? 'sk big' : 'sk h', 'aria-hidden': 'true' }),
      h('div', { class: 'card', 'aria-hidden': 'true' }, h('div', { class: 'sk w1' }), h('div', { class: 'sk w2' }), h('div', { class: 'sk w3' })),
    );
  }

  function start(element, context, render) {
    var root = element.shadowRoot || element.attachShadow({ mode: 'open' });
    styles(root);
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var alive = true;
    render(root, controller ? controller.signal : undefined, function () {
      return alive;
    });
    return function () {
      alive = false;
      if (controller) controller.abort();
      root.replaceChildren();
    };
  }

  function mountDownloads(element, context) {
    var at = pageAt();
    var view = viewOf(context, at);
    var props = context.props || {};
    return start(element, context, function (root, signal, alive) {
      if (!view) return show(root, null);
      var locale = localeOf(context);
      var o = { locale: locale, base: at.base, back: location.pathname + location.search, heading: typeof props.heading === 'string' ? props.heading.trim() : '' };
      var params = { locale: locale };
      if (view.kind === 'thanks') params.checkout = view.checkout;
      if (view.kind === 'order') params.order = view.number;
      show(root, skeleton(view.kind === 'thanks'));
      load(context, view.kind === 'thanks' ? '/order' : '/library', params, signal)
        .then(function (answer) {
          if (!alive()) return;
          if (!answer || !answer.text) throw new Error('No answer');
          show(root, view.kind === 'thanks' ? thanks(answer, view, o) : library(answer, view, o));
        })
        .catch(function (err) {
          if (!alive() || (err && err.name === 'AbortError')) return;
          show(root, h('p', { class: 'note' }, FAILED));
        });
    });
  }

  // ---------- Find your downloads ----------

  var fields = 0;

  function mountFind(element, context) {
    var props = context.props || {};
    return start(element, context, function (root, signal, alive) {
      var locale = localeOf(context);
      var heading = typeof props.heading === 'string' ? props.heading.trim() : '';
      show(root, h('div', { class: 'find', 'aria-busy': 'true' }, h('div', { class: 'sk h', 'aria-hidden': 'true' }), h('div', { class: 'sk w2', 'aria-hidden': 'true' }), h('div', { class: 'sk w3', 'aria-hidden': 'true' })));
      var words = context.text && typeof context.text === 'object' ? Promise.resolve({ text: context.text }) : request(context, '/text', { locale: locale }, signal);
      words
        .then(function (answer) {
          if (!alive()) return;
          var text = answer.text;
          var id = 'dd-email-' + ++fields;
          var form = h('form', { method: 'post', action: '/__site/actions/' + APP + '/find_downloads', class: 'find-form' }, h('input', { type: 'hidden', name: '_return', value: location.pathname + location.search }));
          form.append(
            h('label', { for: id }, text.find_email),
            h('div', { class: 'row' }, h('input', { id: id, type: 'email', name: 'email', required: true, autocomplete: 'email', maxlength: 254 }), h('button', { type: 'submit', class: 'btn' }, text.find_button)),
          );
          show(root, h('section', { class: 'find', 'aria-label': heading || text.find_title }, h('h2', { class: 'title' }, heading || text.find_title), h('p', { class: 'note' }, text.find_text), form));
        })
        .catch(function (err) {
          if (!alive() || (err && err.name === 'AbortError')) return;
          show(root, null);
        });
    });
  }

  (window.SwellAppBlocks = window.SwellAppBlocks || []).push({
    app: APP,
    blocks: {
      downloads: { mount: mountDownloads },
      find_downloads: { mount: mountFind },
    },
  });
})();
