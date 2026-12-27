# Observe everything; never detect the user's banner choice

The extension does not try to detect whether the user clicked "Reject all". Cookie banners come in thousands of variants and consent APIs are written by the very sites we are checking, so detection would be unreliable and trust the wrong party. Instead we always show what a Site does, worded neutrally ("4 companies are tracking you"), and the user supplies a Visit Statement (banner shown or not, what they chose, when), in the popup right after choosing or when building a Complaint Kit.

## Consequences

- A Site where the user accepted cookies shows the same red Verdict as one where they refused; wording must never say "violation".
- Consent Claims are reported as facts ("this site tells Google you consented"), not accusations.
