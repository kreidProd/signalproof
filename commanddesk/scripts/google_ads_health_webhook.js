/**
 * Google Ads Script: Event-driven Health Webhook -> CommandDesk
 * Schedule: Hourly or Daily in Google Ads Scripts.
 * Posts current keyword QS/CTR + RSA Ad Strength to /api/webhooks/ads-health-change.
 */
var WEBHOOK_URL = 'https://ops.rebootmedia.us/api/webhooks/ads-health-change';
var CLIENT_KEY = 'sns-roofing';

function main() {
  var cid = AdsApp.currentAccount().getCustomerId().replace(/-/g, '');
  var keywords = [];
  var kwIter = AdsApp.search(
    "SELECT ad_group_criterion.keyword.text, " +
    "ad_group_criterion.quality_info.quality_score, " +
    "metrics.ctr " +
    "FROM keyword_view " +
    "WHERE segments.date DURING LAST_14_DAYS " +
    "AND campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED' " +
    "AND ad_group_criterion.status = 'ENABLED'"
  );
  while (kwIter.hasNext()) {
    var r = kwIter.next();
    var qs = r.adGroupCriterion.qualityInfo ? r.adGroupCriterion.qualityInfo.qualityScore : null;
    keywords.push({
      keyword: r.adGroupCriterion.keyword.text,
      qs: qs ? Number(qs) : null,
      ctr_pct: Number((r.metrics.ctr || 0) * 100),
      days_since_edit: 14
    });
  }

  var ads = [];
  var adIter = AdsApp.search(
    "SELECT ad_group.name, ad_group_ad.ad_strength " +
    "FROM ad_group_ad " +
    "WHERE campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED' " +
    "AND ad_group_ad.status = 'ENABLED'"
  );
  while (adIter.hasNext()) {
    var a = adIter.next();
    ads.push({
      ad_group: a.adGroup.name,
      strength: a.adGroupAd.adStrength || 'UNSPECIFIED'
    });
  }

  var payload = {
    client_key: CLIENT_KEY,
    cid: cid,
    previous_keywords: [],
    previous_ads: [],
    current_keywords: keywords,
    current_ads: ads
  };

  var resp = UrlFetchApp.fetch(WEBHOOK_URL, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  Logger.log('HTTP ' + resp.getResponseCode() + ': ' + resp.getContentText());
}
