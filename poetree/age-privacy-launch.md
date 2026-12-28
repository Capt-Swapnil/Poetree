# All-ages launch decisions

Status: planned audience is all ages, including children under 13. This is a private development preview. Child accounts, guardian consent and age-specific privacy defaults are not implemented. The draft policies are not a compliance certification or launch approval.

The operator's legal identity, country, address and monitored privacy/appeals contact are undecided. Final legal notices, retention schedules, jurisdiction rules and guardian processes depend on those decisions. Leave these fields explicitly unfinished rather than inventing an operator or promising rights workflows that do not exist.

Before public child registration:

1. Identify the operator and obtain a jurisdiction-specific review of child privacy and online-safety obligations. Being 13 or older is not a worldwide consent rule.
2. Design a neutral age screen before collecting an ineligible child's email or account data. Decide which age information is necessary, how long it is held, and how eligibility changes as the member grows older.
3. Select and implement a verifiable guardian-consent method, direct guardian notices, auditable consent versions, withdrawal, guardian access/correction/deletion requests, and handling of suspected underage accounts. An ordinary email link or checkbox must not be labelled verified guardian identity.
4. Implement child-specific privacy: country/profile discovery restricted by default, unsolicited direct messages and invitations disabled, private images disabled, no targeted advertising or profiling, and a supervised contact model. These defaults differ from the current general preview's public country and open messaging; update the APIs and interface together.
5. Establish staffed safeguarding, urgent reporting and escalation, appeals, appropriate-content handling, moderator access protection and training. Account bans alone do not prevent re-registration or replace child-safety procedures.
6. Finalize a data inventory, processor/subprocessor list, storage regions and transfers, legal bases, retention and backup deletion schedules, security contact, and request response procedures. Add authenticated data export. Review the purpose and retention of moderation evidence and restriction audit records.
7. Turn the privacy/community/terms drafts into reviewed, dated notices and collect versioned acknowledgements and valid consent where required. Do not collect agreement to placeholder documents as if they were final terms.
8. Run independent security/privacy and child-safety acceptance checks before changing the preview audience.

Reference materials checked on 2026-12-28:

- [FTC COPPA frequently asked questions](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions): applicable services collecting personal information from children under 13 require appropriate notices and verifiable parental consent, with exceptions and scope that need legal assessment.
- [FTC guidance for parents](https://consumer.ftc.gov/articles/protecting-your-childs-privacy-online): parental choices, access and deletion rights.
- [Government of India child-data safeguards overview](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2354304&lang=1&reg=48): illustrates why a single global 13+ rule is insufficient; operator/jurisdiction review must consider applicable commencement and requirements.

Engineering should implement the approved requirements after the operator and consent approach are decided. Until then, preserve private preview access and do not promote unrestricted all-ages availability.
