use adblock::resources::{MimeType, PermissionMask, Resource, ResourceType};

const BASE64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    let mut i = 0;
    while i < input.len() {
        let b0 = input[i];
        let b1 = if i + 1 < input.len() { input[i + 1] } else { 0 };
        let b2 = if i + 2 < input.len() { input[i + 2] } else { 0 };

        out.push(BASE64_TABLE[(b0 >> 2) as usize] as char);
        out.push(BASE64_TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if i + 1 < input.len() {
            out.push(BASE64_TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if i + 2 < input.len() {
            out.push(BASE64_TABLE[(b2 & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        i += 3;
    }
    out
}

fn js_resource(name: &str, aliases: &[&str], source: &str) -> Resource {
    Resource {
        name: name.to_string(),
        aliases: aliases.iter().map(|s| (*s).to_string()).collect(),
        kind: ResourceType::Mime(MimeType::ApplicationJavascript),
        content: encode_base64(source.as_bytes()),
        dependencies: vec![],
        permission: PermissionMask::default(),
    }
}

/// Core uBlock Origin-compatible scriptlet resources loaded into `adblock::Engine`
/// so `##+js(...)` rules from uBlock Filters / Quick Fixes / ABPVN execute cleanly.
pub fn builtin_resources() -> Vec<Resource> {
    vec![
        js_resource(
            "noop.js",
            &["noopjs", "noop.js"],
            "(function(){})();",
        ),
        Resource {
            name: "noop.css".to_string(),
            aliases: vec!["noopcss".to_string()],
            kind: ResourceType::Mime(MimeType::TextCss),
            content: encode_base64(b""),
            dependencies: vec![],
            permission: PermissionMask::default(),
        },
        js_resource(
            "set-constant.js",
            &["set.js", "set-constant"],
            r#"(function() {
  const chain = '{{1}}';
  let cValue = '{{2}}';
  if (chain === '' || chain === '{{1}}') return;
  let val;
  if (cValue === 'undefined') val = undefined;
  else if (cValue === 'false') val = false;
  else if (cValue === 'true') val = true;
  else if (cValue === 'null') val = null;
  else if (cValue === 'emptyArr') val = [];
  else if (cValue === 'emptyObj') val = {};
  else if (cValue === 'noopFunc') val = function(){};
  else if (cValue === 'trueFunc') val = function(){ return true; };
  else if (cValue === 'falseFunc') val = function(){ return false; };
  else if (/^-?\d+$/.test(cValue)) val = parseInt(cValue, 10);
  else val = cValue;
  const parts = chain.split('.');
  let owner = window;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!owner || typeof owner !== 'object') return;
    owner = owner[parts[i]];
  }
  const prop = parts[parts.length - 1];
  try {
    Object.defineProperty(owner, prop, {
      configurable: true,
      get: function() { return val; },
      set: function() {}
    });
  } catch (_) {}
})();"#,
        ),
        js_resource(
            "abort-on-property-read.js",
            &["aopr.js", "abort-on-property-read"],
            r#"(function() {
  const chain = '{{1}}';
  if (chain === '' || chain === '{{1}}') return;
  const magic = 'min_abort_' + Math.random().toString(36).slice(2);
  const abort = function() { throw new ReferenceError(magic); };
  const parts = chain.split('.');
  let owner = window;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!owner || typeof owner !== 'object') return;
    owner = owner[parts[i]];
  }
  const prop = parts[parts.length - 1];
  try {
    Object.defineProperty(owner, prop, { configurable: true, get: abort, set: function() {} });
  } catch (_) {}
})();"#,
        ),
        js_resource(
            "abort-current-inline-script.js",
            &["acis.js", "abort-current-inline-script"],
            r#"(function() {
  const target = '{{1}}';
  const needle = '{{2}}';
  if (target === '' || target === '{{1}}') return;
  const re = needle && needle !== '{{2}}' ? new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : null;
  const parts = target.split('.');
  let owner = window;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!owner || typeof owner !== 'object') return;
    owner = owner[parts[i]];
  }
  const prop = parts[parts.length - 1];
  const origDesc = Object.getOwnPropertyDescriptor(owner, prop);
  let curVal = origDesc && 'value' in origDesc ? origDesc.value : owner[prop];
  try {
    Object.defineProperty(owner, prop, {
      configurable: true,
      get: function() {
        const cs = document.currentScript;
        if (cs && (!re || re.test(cs.textContent || ''))) {
          throw new ReferenceError('min_acis_abort');
        }
        return curVal;
      },
      set: function(v) { curVal = v; }
    });
  } catch (_) {}
})();"#,
        ),
        js_resource(
            "json-prune.js",
            &["json-prune"],
            r#"(function() {
  const rawPaths = '{{1}}';
  if (!rawPaths || rawPaths === '{{1}}') return;
  const paths = rawPaths.split(/\s+/).filter(Boolean).map(p => p.split('.'));
  const origParse = JSON.parse;
  const prune = function(obj, path, idx) {
    if (!obj || typeof obj !== 'object') return;
    if (idx === path.length - 1) { delete obj[path[idx]]; return; }
    const key = path[idx];
    if (key === '[]' && Array.isArray(obj)) {
      for (const item of obj) prune(item, path, idx + 1);
    } else if (key in obj) {
      prune(obj[key], path, idx + 1);
    }
  };
  JSON.parse = function(...args) {
    const out = origParse.apply(this, args);
    try { for (const p of paths) prune(out, p, 0); } catch (_) {}
    return out;
  };
})();"#,
        ),
        js_resource(
            "nowebrtc.js",
            &["nowebrtc"],
            r#"(function() {
  const noop = function() { throw new Error('WebRTC blocked by MinBrowser Shield'); };
  try {
    window.RTCPeerConnection = noop;
    window.webkitRTCPeerConnection = noop;
  } catch (_) {}
})();"#,
        ),
    ]
}
