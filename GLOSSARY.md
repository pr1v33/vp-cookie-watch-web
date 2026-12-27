# Cookie Watch

Shows people which companies track them on each website, whatever they answered on the cookie banner, so they can see when a refusal was not respected and complain about it.

## Observation

**Site**:
The registrable domain the user is visiting (e.g. `lemonde.fr`); the unit of complaints.
_Avoid_: page, website, origin

**Visit**:
One continuous stay on a Site in one tab, from its first page opening until the tab leaves the Site or closes. Reloads and moving between pages of the Site stay in the same Visit; coming back later, or opening the Site in another tab, is a new one.
_Avoid_: session, page view, page load

**Partly Observed Visit**:
A Visit that Cookie Watch did not watch from its start. It can show that tracking happened, never that it did not. Reloading the page starts a new Visit.
_Avoid_: incomplete visit, unwatched page

**Tracking Company**:
An organization (e.g. Google, Meta) whose services observe the user on a Site.
_Avoid_: tracker, vendor, third party

**Finding**:
One observed piece of evidence that a Tracking Company is, or may be, observing the user on a Site, with the time it was observed.
_Avoid_: event, hit, violation

**Stored Cookie**:
An identifier cookie found in the browser, with nothing showing when it was last used. It could identify the user, but is never evidence of tracking after their choice.
_Avoid_: existing cookie, leftover cookie

**Written Cookie**:
An identifier cookie the browser reported as created or rewritten at a known time. It does not show who wrote it.
_Avoid_: set cookie, new cookie

**Sent Cookie**:
An identifier cookie carried by a request to a Tracking Company at a known time.
_Avoid_: shared cookie

**Attempted Cookie**:
An identifier cookie a Tracking Company asked the browser to store, without confirmation that the browser kept it.
_Avoid_: blocked cookie

**Unattributed Activity**:
Contact with a Tracking Company that cannot be tied to a Site with certainty. It is never a Finding, and only shows that the picture may be incomplete.
_Avoid_: uncertain finding, possible tracking

**Consent Claim**:
What a Site tells a Tracking Company about the user's consent (e.g. "advertising storage granted").
_Avoid_: consent state, consent signal

**Cookieless Ping**:
A request a Site sends to a Tracking Company while its own Consent Claim says the user did not consent.

**Fingerprinting**:
Reading device characteristics to recognize the user without cookies.

**History**:
The Visits with Findings or a choice noted by the user, and the cookies not tied to a Visit, that Cookie Watch keeps on the user's computer for a limited time. A Site missing from it is not proof that the Site did not track the user.
_Avoid_: log, browsing history

## Judgement

**Verdict**:
The traffic light for a Site (green, orange or red), derived from its Findings.
_Avoid_: score, rating

## Complaining

**Visit Statement**:
The user's own account of the cookie banner on a Site: whether one was shown, what they chose, whether refusing was as easy as accepting, and the Choice Window. It decides which Findings can be called before or after the choice.
_Avoid_: refusal statement, consent statement

**Choice Window**:
The period in which the user says they made their choice, as precisely as they can give it. A Finding is before or after the choice only if it was seen clearly outside this window.
_Avoid_: choice time, refusal time

**Jurisdiction**:
The legal framework a complaint is made under (EU GDPR, Québec Loi 25, Canada PIPEDA).

**Complaint Kit**:
The letter and evidence report for one or more Sites under one Jurisdiction.
_Avoid_: report, complaint
