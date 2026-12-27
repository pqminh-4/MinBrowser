use url::Url;

/// Known cross-site marketing and tracking query parameters to strip cleanly.
const TRACKING_PARAMS: &[&str] = &[
    // UTM campaign parameters
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "utm_cid",
    "utm_reader",
    "utm_referrer",
    "utm_name",
    "utm_social",
    "utm_social-type",
    // Meta / Facebook / Instagram
    "fbclid",
    "fb_action_ids",
    "fb_action_types",
    "fb_source",
    "igshid",
    "igsh",
    // Google / YouTube / Ads
    "gclid",
    "gclsrc",
    "dclid",
    "gbraid",
    "wbraid",
    "gad_source",
    "_ga",
    "_gl",
    "si",
    // Microsoft / TikTok / X / Mailchimp / HubSpot / Shopee / VN e-commerce
    "msclkid",
    "ttclid",
    "twclid",
    "mc_cid",
    "mc_eid",
    "hsctatracking",
    "_hsenc",
    "_hsmi",
    "__hstc",
    "__hssc",
    "__hsfp",
    "oly_anon_id",
    "oly_enc_id",
    "vero_id",
    "yclid",
    "wickedid",
    "spm",
    "scm",
    "ref_src",
    "ref_url",
    "s_kwcid",
];

fn is_tracking_param(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    if lower.starts_with("utm_") {
        return true;
    }
    TRACKING_PARAMS.iter().any(|&p| p == lower)
}

/// Strips tracking query parameters from an HTTP/HTTPS URL.
/// Returns `Some(cleaned_url)` only if at least one parameter was removed, else `None`.
pub fn strip_tracking_params(raw_url: &str) -> Option<String> {
    if !raw_url.contains('?') {
        return None;
    }

    let mut parsed = Url::parse(raw_url).ok()?;
    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "https" {
        return None;
    }

    // Do not strip "si" on sites where it might not be a YouTube/Spotify share tracker
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    let allow_si_strip = host.ends_with("youtube.com")
        || host == "youtu.be"
        || host.ends_with("spotify.com");

    let mut removed = false;
    let kept: Vec<(String, String)> = parsed
        .query_pairs()
        .filter_map(|(k, v)| {
            let key_lower = k.to_ascii_lowercase();
            let should_drop = if key_lower == "si" {
                allow_si_strip
            } else {
                is_tracking_param(&key_lower)
            };
            if should_drop {
                removed = true;
                None
            } else {
                Some((k.into_owned(), v.into_owned()))
            }
        })
        .collect();

    if !removed {
        return None;
    }

    if kept.is_empty() {
        parsed.set_query(None);
    } else {
        let mut pairs = parsed.query_pairs_mut();
        pairs.clear();
        for (k, v) in kept {
            pairs.append_pair(&k, &v);
        }
    }

    Some(parsed.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_utm_and_fbclid_preserving_real_params() {
        let cleaned = strip_tracking_params(
            "https://vnexpress.net/article?id=42&utm_source=facebook&fbclid=IwAR123&page=2",
        );
        assert_eq!(
            cleaned.as_deref(),
            Some("https://vnexpress.net/article?id=42&page=2")
        );
    }

    #[test]
    fn removes_question_mark_when_all_params_are_trackers() {
        let cleaned = strip_tracking_params("https://example.com/news?utm_medium=social&gclid=abc");
        assert_eq!(cleaned.as_deref(), Some("https://example.com/news"));
    }

    #[test]
    fn returns_none_for_clean_urls() {
        assert_eq!(strip_tracking_params("https://github.com/solidjs/solid"), None);
        assert_eq!(
            strip_tracking_params("https://example.com/search?q=minbrowser&si=keep_me"),
            None
        );
    }

    #[test]
    fn strips_si_on_youtube_share_links() {
        let cleaned = strip_tracking_params("https://youtu.be/dQw4w9WgXcQ?si=abcdef123&t=42");
        assert_eq!(
            cleaned.as_deref(),
            Some("https://youtu.be/dQw4w9WgXcQ?t=42")
        );
    }
}
