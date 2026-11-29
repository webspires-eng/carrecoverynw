// Submission to Google's Indexing API is off, on purpose.
//
// Google: "The Indexing API can only be used to crawl pages with either
// JobPosting or BroadcastEvent embedded in a VideoObject."
// https://developers.google.com/search/apis/indexing-api/v3/using-api
// This site has neither, so there is no API client, credential loading or
// on/off setting here. Google finds these pages through links and
// /sitemap.xml. Past submissions stay in the indexing_submissions collection.

export const INDEXING_OFF_MESSAGE =
    'Submission to Google is off. Google only allows its Indexing API for job posting and livestream pages, so nothing was sent. The sitemap and normal links are used instead.';

/** Result fields shared by every endpoint that used to submit URLs. */
export function indexingOffResult() {
    return {
        submissionDisabled: true,
        submitted: 0,
        failed: 0,
        message: INDEXING_OFF_MESSAGE,
    };
}
