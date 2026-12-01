"""Deterministic catalog of 65+ ad-tech, CAPI, retargeting, affiliate, and replay trackers."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class TrackerSignature:
    signature: str
    vendor: str
    category: str  # ad_pixel | analytics | session_replay | tag_manager


TRACKER_SIGNATURES: tuple[TrackerSignature, ...] = (
    # --- Ad Pixels, CAPI, Retargeting, & Affiliates (42) ---
    TrackerSignature("connect.facebook.net", "Meta Pixel", "ad_pixel"),
    TrackerSignature("facebook.com/tr", "Meta Pixel", "ad_pixel"),
    TrackerSignature("graph.facebook.com", "Meta CAPI", "ad_pixel"),
    TrackerSignature("capig.", "Meta CAPI Gateway", "ad_pixel"),
    TrackerSignature("googleadservices.com", "Google Ads", "ad_pixel"),
    TrackerSignature("doubleclick.net", "Google DoubleClick", "ad_pixel"),
    TrackerSignature("googlesyndication.com", "Google AdSense/Ads", "ad_pixel"),
    TrackerSignature("google.com/pagead", "Google Ads", "ad_pixel"),
    TrackerSignature("analytics.tiktok.com", "TikTok Pixel", "ad_pixel"),
    TrackerSignature("business-api.tiktok.com", "TikTok Events API", "ad_pixel"),
    TrackerSignature("sc-static.net", "Snapchat Pixel", "ad_pixel"),
    TrackerSignature("tr.snapchat.com", "Snapchat Pixel", "ad_pixel"),
    TrackerSignature("s.pinimg.com", "Pinterest Tag", "ad_pixel"),
    TrackerSignature("ct.pinterest.com", "Pinterest Tag", "ad_pixel"),
    TrackerSignature("static.ads-twitter.com", "X/Twitter Pixel", "ad_pixel"),
    TrackerSignature("analytics.twitter.com", "X/Twitter Pixel", "ad_pixel"),
    TrackerSignature("t.co/i/adsct", "X/Twitter Ads", "ad_pixel"),
    TrackerSignature("snap.licdn.com", "LinkedIn Insight Tag", "ad_pixel"),
    TrackerSignature("px.ads.linkedin.com", "LinkedIn Insight Tag", "ad_pixel"),
    TrackerSignature("redditstatic.com/ads", "Reddit Pixel", "ad_pixel"),
    TrackerSignature("alb.reddit.com", "Reddit Pixel", "ad_pixel"),
    TrackerSignature("bat.bing.com", "Microsoft Advertising UET", "ad_pixel"),
    TrackerSignature("static.criteo.net", "Criteo", "ad_pixel"),
    TrackerSignature("dis.criteo.com", "Criteo", "ad_pixel"),
    TrackerSignature("s.adroll.com", "AdRoll", "ad_pixel"),
    TrackerSignature("d.adroll.com", "AdRoll", "ad_pixel"),
    TrackerSignature("cdn.taboola.com", "Taboola", "ad_pixel"),
    TrackerSignature("trc.taboola.com", "Taboola", "ad_pixel"),
    TrackerSignature("widgets.outbrain.com", "Outbrain", "ad_pixel"),
    TrackerSignature("tr.outbrain.com", "Outbrain", "ad_pixel"),
    TrackerSignature("js.adsrvr.org", "The Trade Desk", "ad_pixel"),
    TrackerSignature("insight.adsrvr.org", "The Trade Desk", "ad_pixel"),
    TrackerSignature("s.amazon-adsystem.com", "Amazon Ads", "ad_pixel"),
    TrackerSignature("aax.amazon-adsystem.com", "Amazon Ads", "ad_pixel"),
    TrackerSignature("static.klaviyo.com", "Klaviyo", "ad_pixel"),
    TrackerSignature("a.klaviyo.com", "Klaviyo", "ad_pixel"),
    TrackerSignature("cdn.attn.tv", "Attentive", "ad_pixel"),
    TrackerSignature("events.attentivemobile.com", "Attentive", "ad_pixel"),
    TrackerSignature("sdk.postscript.io", "Postscript", "ad_pixel"),
    TrackerSignature("a.quora.com", "Quora Pixel", "ad_pixel"),
    TrackerSignature("flask.nextdoor.com", "Nextdoor Pixel", "ad_pixel"),
    TrackerSignature("pixel.byspotify.com", "Spotify Ad Analytics", "ad_pixel"),
    TrackerSignature("static.shareasale.com", "ShareASale Affiliate", "ad_pixel"),
    TrackerSignature("shareasale.com/sale", "ShareASale Affiliate", "ad_pixel"),
    TrackerSignature("emjcd.com", "CJ Affiliate", "ad_pixel"),
    TrackerSignature("cj.dotomi.com", "CJ Affiliate", "ad_pixel"),
    TrackerSignature("click.linksynergy.com", "Rakuten Advertising", "ad_pixel"),
    TrackerSignature("rmtag.com", "Rakuten Advertising", "ad_pixel"),
    TrackerSignature("impactcdn.com", "Impact Affiliate", "ad_pixel"),
    TrackerSignature("d.impactradius-event.com", "Impact Affiliate", "ad_pixel"),
    TrackerSignature("awin1.com", "Awin Affiliate", "ad_pixel"),
    TrackerSignature("dwin1.com", "Awin Affiliate", "ad_pixel"),
    TrackerSignature("api.triplewhale.com", "Triple Whale", "ad_pixel"),
    TrackerSignature("pixel.triplewhale.com", "Triple Whale", "ad_pixel"),
    TrackerSignature("j.northbeam.io", "Northbeam", "ad_pixel"),
    TrackerSignature("t.northbeam.io", "Northbeam", "ad_pixel"),
    TrackerSignature("shopify-gtm-suite.getelevar.com", "Elevar", "ad_pixel"),
    # --- Analytics (16) ---
    TrackerSignature("google-analytics.com", "Google Analytics", "analytics"),
    TrackerSignature("analytics.google.com", "Google Analytics 4", "analytics"),
    TrackerSignature("cdn.segment.com", "Segment", "analytics"),
    TrackerSignature("api.segment.io", "Segment", "analytics"),
    TrackerSignature("cdn.mxpnl.com", "Mixpanel", "analytics"),
    TrackerSignature("api-js.mixpanel.com", "Mixpanel", "analytics"),
    TrackerSignature("cdn.amplitude.com", "Amplitude", "analytics"),
    TrackerSignature("api2.amplitude.com", "Amplitude", "analytics"),
    TrackerSignature("cdn.heapanalytics.com", "Heap", "analytics"),
    TrackerSignature("app.posthog.com", "PostHog", "analytics"),
    TrackerSignature("us.i.posthog.com", "PostHog", "analytics"),
    TrackerSignature("plausible.io", "Plausible", "analytics"),
    TrackerSignature("omtrdc.net", "Adobe Analytics", "analytics"),
    TrackerSignature("cdn.rudderlabs.com", "RudderStack", "analytics"),
    TrackerSignature("cdn.pendo.io", "Pendo", "analytics"),
    TrackerSignature("scripts.kissmetrics.io", "Kissmetrics", "analytics"),
    # --- Session Replay (10) ---
    TrackerSignature("static.hotjar.com", "Hotjar", "session_replay"),
    TrackerSignature("script.hotjar.com", "Hotjar", "session_replay"),
    TrackerSignature("clarity.ms", "Microsoft Clarity", "session_replay"),
    TrackerSignature("fullstory.com", "FullStory", "session_replay"),
    TrackerSignature("cdn.logrocket.io", "LogRocket", "session_replay"),
    TrackerSignature("r.logrocket.io", "LogRocket", "session_replay"),
    TrackerSignature("luckyorange.com", "Lucky Orange", "session_replay"),
    TrackerSignature("cdn.mouseflow.com", "Mouseflow", "session_replay"),
    TrackerSignature("script.crazyegg.com", "Crazy Egg", "session_replay"),
    TrackerSignature("t.contentsquare.net", "Contentsquare", "session_replay"),
    # --- Tag Managers (6) ---
    TrackerSignature("googletagmanager.com/gtm.js", "Google Tag Manager", "tag_manager"),
    TrackerSignature("googletagmanager.com/gtag/js", "Google Tag Manager (gtag)", "tag_manager"),
    TrackerSignature("tags.tiqcdn.com", "Tealium iQ", "tag_manager"),
    TrackerSignature("assets.adobedtm.com", "Adobe Launch", "tag_manager"),
    TrackerSignature("nexus.ensighten.com", "Ensighten", "tag_manager"),
    TrackerSignature("stape.io", "Stape Server GTM", "tag_manager"),
)


def classify_tracker(url: str) -> dict[str, str] | None:
    """Classify a request URL into tracker vendor and category, or None if unmatched."""
    lower_url = url.lower()
    for sig in TRACKER_SIGNATURES:
        if sig.signature in lower_url:
            return {
                "vendor": sig.vendor,
                "category": sig.category,
                "signature": sig.signature,
                "url": url,
            }
    return None


def classify_requests(urls: list[str]) -> list[dict[str, str]]:
    """Classify a list of request URLs into deduplicated tracker hit records."""
    hits: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for url in urls:
        hit = classify_tracker(url)
        if hit is not None:
            key = (hit["vendor"], hit["url"])
            if key not in seen:
                seen.add(key)
                hits.append(hit)
    return hits
