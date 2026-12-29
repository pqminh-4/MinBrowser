mod scriptlets;
mod url_cleaner;

use std::collections::HashSet;

use adblock::lists::{FilterSet, ParseOptions};
use adblock::request::Request;
use adblock::Engine;
use napi::bindgen_prelude::*;
use napi_derive::napi;

#[napi(object)]
pub struct NetworkCheckOutcome {
    pub matched: bool,
    pub important: bool,
    pub redirect: Option<String>,
    pub rewritten_url: Option<String>,
}

#[napi(object)]
pub struct CosmeticResourcesOutcome {
    pub hide_selectors: Vec<String>,
    pub injected_script: String,
    pub exceptions: Vec<String>,
    pub generichide: bool,
}

#[napi]
pub struct MinAdblockEngine {
    engine: Engine,
}

#[napi]
impl MinAdblockEngine {
    /// Builds a compiled Rust adblock engine from raw EasyList/uBlock/ABPVN rules.
    #[napi(factory)]
    pub fn from_rules(rules: Vec<String>) -> Self {
        let mut filter_set = FilterSet::new(false);
        filter_set.add_filter_list(rules.join("\n"), ParseOptions::default());
        let mut engine = Engine::new_with_filter_set(filter_set);
        engine.use_resources(scriptlets::builtin_resources());
        Self { engine }
    }

    /// Loads a previously serialized FlatBuffers binary snapshot (<30ms cold start).
    #[napi(factory)]
    pub fn from_serialized(data: Buffer) -> Result<Self> {
        let mut engine = Engine::default();
        engine.deserialize(data.as_ref()).map_err(|err| {
            Error::new(
                Status::GenericFailure,
                format!("Failed to deserialize adblock engine snapshot: {:?}", err),
            )
        })?;
        engine.use_resources(scriptlets::builtin_resources());
        Ok(Self { engine })
    }

    /// Serializes the compiled engine into a compact FlatBuffers binary for instant startup.
    #[napi]
    pub fn serialize(&self) -> Buffer {
        Buffer::from(self.engine.serialize())
    }

    /// Evaluates a single network request in sub-millisecond Rust speed.
    #[napi]
    pub fn check_network(
        &self,
        url: String,
        source_url: String,
        request_type: String,
        method: Option<String>,
    ) -> NetworkCheckOutcome {
        let http_method = method.as_deref().unwrap_or("get");
        let req = match Request::new(&url, &source_url, &request_type, http_method) {
            Ok(r) => r,
            Err(_) => {
                return NetworkCheckOutcome {
                    matched: false,
                    important: false,
                    redirect: None,
                    rewritten_url: None,
                };
            }
        };

        let result = self.engine.check_network_request(&req);
        NetworkCheckOutcome {
            matched: result.should_block(),
            important: result.important,
            redirect: result.redirect,
            rewritten_url: result.rewritten_url,
        }
    }

    /// Returns page-specific cosmetic CSS hide selectors & scriptlet code for a URL.
    #[napi]
    pub fn get_cosmetic_resources(&self, url: String) -> CosmeticResourcesOutcome {
        let res = self.engine.url_cosmetic_resources(&url);
        CosmeticResourcesOutcome {
            hide_selectors: res.hide_selectors.into_iter().collect(),
            injected_script: res.injected_script,
            exceptions: res.exceptions.into_iter().collect(),
            generichide: res.generichide,
        }
    }

    /// Returns generic cosmetic selectors matching discovered DOM class names and IDs.
    #[napi]
    pub fn get_hidden_selectors(
        &self,
        classes: Vec<String>,
        ids: Vec<String>,
        exceptions: Vec<String>,
    ) -> Vec<String> {
        let exception_set: HashSet<String> = exceptions.into_iter().collect();
        self.engine
            .hidden_class_id_selectors(&classes, &ids, &exception_set)
    }
}

/// Strips known tracking query parameters (`utm_*`, `fbclid`, `gclid`, etc.) in Rust.
#[napi]
pub fn strip_tracking_url(url: String) -> Option<String> {
    url_cleaner::strip_tracking_params(&url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_ad_scripts_and_allows_first_party_content() {
        let rules = [
            "||doubleclick.net^",
            "||googlesyndication.com^",
            "||admicro.vn^",
            "vnexpress.net##.ads-banner-top",
        ]
        .join("\n");

        let mut filter_set = FilterSet::new(false);
        filter_set.add_filter_list(rules, ParseOptions::default());
        let engine = Engine::new_with_filter_set(filter_set);

        let ad_req = Request::new(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "https://vnexpress.net/",
            "script",
            "get",
        )
        .unwrap();
        assert!(engine.check_network_request(&ad_req).should_block());

        let vn_ad_req = Request::new(
            "https://media1.admicro.vn/core/adm_tracking.js",
            "https://dantri.com.vn/",
            "script",
            "get",
        )
        .unwrap();
        assert!(engine.check_network_request(&vn_ad_req).should_block());

        let clean_req = Request::new(
            "https://vnexpress.net/assets/app.js",
            "https://vnexpress.net/",
            "script",
            "get",
        )
        .unwrap();
        assert!(!engine.check_network_request(&clean_req).should_block());

        let cosmetics = engine.url_cosmetic_resources("https://vnexpress.net/thoi-su");
        assert!(cosmetics.hide_selectors.contains(".ads-banner-top"));
    }

    #[test]
    fn serializes_and_deserializes_flatbuffer_snapshot() {
        let mut filter_set = FilterSet::new(false);
        filter_set.add_filter_list("||tracker.example.com^".to_string(), ParseOptions::default());
        let engine = Engine::new_with_filter_set(filter_set);

        let snapshot = engine.serialize();
        assert!(!snapshot.is_empty());

        let mut restored = Engine::default();
        restored
            .deserialize(&snapshot)
            .expect("deserialize should succeed");

        let req = Request::new(
            "https://tracker.example.com/pixel.gif",
            "https://site.test/",
            "image",
            "get",
        )
        .unwrap();
        assert!(restored.check_network_request(&req).should_block());
    }

    #[test]
    fn injects_builtin_scriptlet_resources() {
        let mut filter_set = FilterSet::new(false);
        filter_set.add_filter_list(
            "example.com##+js(set-constant, adBlocked, true)".to_string(),
            ParseOptions::default(),
        );
        let mut engine = Engine::new_with_filter_set(filter_set);
        engine.use_resources(scriptlets::builtin_resources());

        let cosmetics = engine.url_cosmetic_resources("https://example.com/article");
        assert!(
            !cosmetics.injected_script.is_empty(),
            "scriptlet should be resolved from builtin resources"
        );
        assert!(cosmetics.injected_script.contains("adBlocked"));
    }
}
