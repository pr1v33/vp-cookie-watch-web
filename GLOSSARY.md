# Cookie Watch

Shows people which companies track them on each website, whatever they answered on the cookie banner, so they can see when a refusal was not respected and complain about it.

## Observation

**Site**:
The registrable domain the user is visiting (e.g. `lemonde.fr`); the unit of history and of complaints.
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
One observed piece of evidence that a Tracking Company is observing the user on a Site, with the time it was observed.
_Avoid_: event, hit, violation

**Consent Claim**:
What a Site tells a Tracking Company about the user's consent (e.g. "advertising storage granted").
_Avoid_: consent state, consent signal

**Cookieless Ping**:
A request a Site sends to a Tracking Company while its own Consent Claim says the user did not consent.

**Fingerprinting**:
Reading device characteristics to recognize the user without cookies.

## Judgement

**Verdict**:
The traffic light for a Site (green, orange or red), derived from its Findings.
_Avoid_: score, rating

## Complaining

**Visit Statement**:
The user's own account of the cookie banner on a Site: whether one was shown, what they chose, whether refusing was as easy as accepting, and when they chose. Splits the Findings into before and after the choice.
_Avoid_: refusal statement, consent statement

**Jurisdiction**:
The legal framework a complaint is made under (EU GDPR, Québec Loi 25, Canada PIPEDA).

**Complaint Kit**:
The letter and evidence report for one or more Sites under one Jurisdiction.
_Avoid_: report, complaint
