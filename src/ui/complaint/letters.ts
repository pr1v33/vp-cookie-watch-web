/**
 * Complaint letters per Jurisdiction and language. Pure: no browser APIs.
 * French for the EU is France French; French for Québec and Canada is Canadian French.
 * Not legal advice: the letters ask questions and invoke rights, they do not assert a breach.
 */
import type { JurisdictionId } from '../../storage/history';

export type LetterLang = 'fr' | 'en';

export interface LetterInput {
  site: string;
  /** The Refusal Statement: true = refused, false/null = not stated. */
  refused: boolean | null;
  /** Human-readable date of the refusal, when refused. */
  refusedAt?: string;
  name: string;
  email: string;
  /** "Google (tracking cookie, receives data from your browser)", one per company. */
  companies: string[];
  firstSeen: string;
  lastSeen: string;
  today: string;
}

export interface Letter {
  /** "To the attention of …" line, above the subject. */
  recipient: string;
  subject: string;
  paragraphs: string[];
  /** Bullet list inserted after the paragraph at `listAfter`. */
  list: string[];
  listAfter: number;
  closing: string[];
}

export interface FilingGuide {
  authority: string;
  url: string;
  steps: string[];
}

type Template = (i: LetterInput) => Letter;

/** "Between X and Y", or "On X" when all the evidence is from one day. */
const enPeriod = (i: LetterInput) => (i.firstSeen === i.lastSeen ? `On ${i.firstSeen}` : `Between ${i.firstSeen} and ${i.lastSeen}`);
const frPeriod = (i: LetterInput) => (i.firstSeen === i.lastSeen ? `Le ${i.firstSeen}` : `Entre le ${i.firstSeen} et le ${i.lastSeen}`);

const signature = (i: LetterInput) => [i.name || '…', i.email].filter(Boolean);

// --- European Union / France ---------------------------------------------------------------------

const euFr: Template = (i) => ({
  recipient: `À l'attention du délégué à la protection des données (DPO) de ${i.site}`,
  subject: `Objet : traceurs déposés sur ${i.site}${i.refused ? ' malgré mon refus' : ''} – demande d'accès et d'effacement`,
  paragraphs: [
    `Madame, Monsieur,`,
    i.refused
      ? `Le ${i.refusedAt ?? i.firstSeen}, en visitant ${i.site}, j'ai refusé le dépôt de cookies et autres traceurs au moyen de votre bandeau de consentement. ${frPeriod(i)}, mon navigateur a pourtant enregistré l'activité des entreprises suivantes sur votre site (le détail figure en annexe) :`
      : `${frPeriod(i)}, en visitant ${i.site}, mon navigateur a enregistré l'activité des entreprises suivantes sur votre site (le détail figure en annexe) :`,
    `L'article 82 de la loi Informatique et Libertés, qui transpose l'article 5(3) de la directive 2002/58/CE (« ePrivacy »), exige mon consentement préalable avant toute lecture ou écriture d'informations sur mon terminal, sauf pour les traceurs strictement nécessaires au service. Ce consentement doit être libre, spécifique, éclairé et univoque (articles 4(11) et 7 du RGPD), et refuser doit être aussi simple qu'accepter.`,
    `En conséquence, je vous demande :`,
    `1. de m'indiquer la base légale de chacun de ces traitements et, le cas échéant, de cesser ceux qui reposent sur un consentement que je n'ai pas donné ;`,
    `2. en application de l'article 15 du RGPD, de me communiquer les données me concernant collectées par ces traceurs, ainsi que leurs destinataires ;`,
    `3. en application de l'article 17 du RGPD, d'effacer ces données et de demander leur effacement aux destinataires.`,
    `Conformément à l'article 12(3) du RGPD, je vous remercie de me répondre dans un délai d'un mois. À défaut de réponse satisfaisante, je me réserve le droit de saisir la Commission nationale de l'informatique et des libertés (CNIL).`,
  ],
  list: i.companies,
  listAfter: 1,
  closing: [`Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.`, ...signature(i)],
});

const euEn: Template = (i) => ({
  recipient: `For the attention of the Data Protection Officer of ${i.site}`,
  subject: `Trackers on ${i.site}${i.refused ? ' despite my refusal' : ''}: access and erasure request`,
  paragraphs: [
    `Dear Sir or Madam,`,
    i.refused
      ? `On ${i.refusedAt ?? i.firstSeen}, while visiting ${i.site}, I refused cookies and other trackers through your consent banner. ${enPeriod(i)}, my browser nevertheless recorded the following companies operating on your site (details in the appendix):`
      : `${enPeriod(i)}, while visiting ${i.site}, my browser recorded the following companies operating on your site (details in the appendix):`,
    `Article 5(3) of Directive 2002/58/EC (ePrivacy), as transposed in national law, requires my prior consent before information is stored on or read from my device, except where strictly necessary for the service I requested. Consent must be freely given, specific, informed and unambiguous (GDPR Articles 4(11) and 7), and refusing must be as easy as accepting.`,
    `I therefore ask you:`,
    `1. to tell me the legal basis for each of these processing operations, and to stop any that rely on consent I did not give;`,
    `2. under GDPR Article 15, to provide the personal data about me collected through these trackers, and its recipients;`,
    `3. under GDPR Article 17, to erase this data and ask its recipients to erase it.`,
    `Under GDPR Article 12(3), please reply within one month. Without a satisfactory reply, I reserve the right to lodge a complaint with the competent data protection authority.`,
  ],
  list: i.companies,
  listAfter: 1,
  closing: [`Yours faithfully,`, ...signature(i)],
});

// --- Québec (Loi 25) ------------------------------------------------------------------------------

const qcFr: Template = (i) => ({
  recipient: `À l'attention de la personne responsable de la protection des renseignements personnels de ${i.site}`,
  subject: `Objet : technologies de suivi sur ${i.site}${i.refused ? ' malgré mon refus' : ''} – demande d'accès`,
  paragraphs: [
    `Madame, Monsieur,`,
    i.refused
      ? `Le ${i.refusedAt ?? i.firstSeen}, en visitant ${i.site}, j'ai refusé les témoins (cookies) et autres technologies de suivi au moyen de votre bandeau de consentement. ${frPeriod(i)}, mon navigateur a pourtant enregistré l'activité des entreprises suivantes sur votre site (le détail figure en annexe) :`
      : `${frPeriod(i)}, en visitant ${i.site}, mon navigateur a enregistré l'activité des entreprises suivantes sur votre site (le détail figure en annexe) :`,
    `L'article 8.1 de la Loi sur la protection des renseignements personnels dans le secteur privé (RLRQ, c. P-39.1) exige que les fonctions permettant de m'identifier, de me localiser ou d'effectuer mon profilage soient désactivées par défaut, et que je sois informé de leur recours. L'article 14 exige que mon consentement soit manifeste, libre, éclairé et donné à des fins spécifiques.`,
    `Par conséquent, je vous demande :`,
    `1. de m'expliquer à quelles fins ces technologies sont utilisées et pourquoi elles étaient actives, et de les désactiver si elles reposent sur un consentement que je n'ai pas donné ;`,
    `2. en vertu de l'article 27 de la Loi, de me communiquer les renseignements personnels me concernant recueillis par ces technologies, ainsi que les tiers à qui ils ont été communiqués ;`,
    `3. de détruire ces renseignements s'ils ont été recueillis sans mon consentement.`,
    `Conformément à l'article 32 de la Loi, je vous remercie de me répondre dans un délai de 30 jours. À défaut de réponse satisfaisante, je me réserve le droit de porter plainte auprès de la Commission d'accès à l'information du Québec.`,
  ],
  list: i.companies,
  listAfter: 1,
  closing: [`En attente de vos nouvelles, veuillez agréer, Madame, Monsieur, mes salutations distinguées.`, ...signature(i)],
});

const qcEn: Template = (i) => ({
  recipient: `For the attention of the person in charge of the protection of personal information of ${i.site}`,
  subject: `Tracking technologies on ${i.site}${i.refused ? ' despite my refusal' : ''}: access request`,
  paragraphs: [
    `Dear Sir or Madam,`,
    i.refused
      ? `On ${i.refusedAt ?? i.firstSeen}, while visiting ${i.site}, I refused cookies and other tracking technologies through your consent banner. ${enPeriod(i)}, my browser nevertheless recorded the following companies operating on your site (details in the appendix):`
      : `${enPeriod(i)}, while visiting ${i.site}, my browser recorded the following companies operating on your site (details in the appendix):`,
    `Section 8.1 of Québec's Act respecting the protection of personal information in the private sector (CQLR, c. P-39.1) requires that functions allowing me to be identified, located or profiled be deactivated by default, and that I be informed of their use. Section 14 requires my consent to be manifest, free, enlightened and given for specific purposes.`,
    `I therefore ask you:`,
    `1. to explain the purposes of these technologies and why they were active, and to deactivate any that rely on consent I did not give;`,
    `2. under section 27 of the Act, to provide the personal information about me collected through these technologies, and the third parties it was communicated to;`,
    `3. to destroy this information if it was collected without my consent.`,
    `Under section 32 of the Act, please reply within 30 days. Without a satisfactory reply, I reserve the right to file a complaint with the Commission d'accès à l'information du Québec.`,
  ],
  list: i.companies,
  listAfter: 1,
  closing: [`Sincerely,`, ...signature(i)],
});

// --- Canada (PIPEDA) -----------------------------------------------------------------------------

const caEn: Template = (i) => ({
  recipient: `For the attention of the Privacy Officer of ${i.site}`,
  subject: `Tracking on ${i.site}${i.refused ? ' despite my refusal' : ''}: access request under PIPEDA`,
  paragraphs: [
    `Dear Sir or Madam,`,
    i.refused
      ? `On ${i.refusedAt ?? i.firstSeen}, while visiting ${i.site}, I refused cookies and other trackers through your consent banner. ${enPeriod(i)}, my browser nevertheless recorded the following companies operating on your site (details in the appendix):`
      : `${enPeriod(i)}, while visiting ${i.site}, my browser recorded the following companies operating on your site (details in the appendix):`,
    `Under the Personal Information Protection and Electronic Documents Act (PIPEDA), Schedule 1, Principle 4.3, my knowledge and consent are required to collect, use or disclose my personal information, and section 6.1 requires that I understand what I am consenting to. Sharing my browsing activity with advertising and analytics companies after I refused does not meet that standard.`,
    `I therefore ask you:`,
    `1. to explain the purposes of this tracking and to stop any that relies on consent I did not give;`,
    `2. under Principle 4.9, to provide the personal information about me collected through these trackers, and the organizations it was disclosed to;`,
    `3. to delete this information if it was collected without my consent.`,
    `Under section 8(3) of PIPEDA, please reply within 30 days. Without a satisfactory reply, I reserve the right to file a complaint with the Office of the Privacy Commissioner of Canada.`,
  ],
  list: i.companies,
  listAfter: 1,
  closing: [`Sincerely,`, ...signature(i)],
});

const caFr: Template = (i) => ({
  recipient: `À l'attention de la personne responsable de la protection de la vie privée de ${i.site}`,
  subject: `Objet : pistage sur ${i.site}${i.refused ? ' malgré mon refus' : ''} – demande d'accès en vertu de la LPRPDE`,
  paragraphs: [
    `Madame, Monsieur,`,
    i.refused
      ? `Le ${i.refusedAt ?? i.firstSeen}, en visitant ${i.site}, j'ai refusé les témoins (cookies) et autres traceurs au moyen de votre bandeau de consentement. ${frPeriod(i)}, mon navigateur a pourtant enregistré l'activité des entreprises suivantes sur votre site (le détail figure en annexe) :`
      : `${frPeriod(i)}, en visitant ${i.site}, mon navigateur a enregistré l'activité des entreprises suivantes sur votre site (le détail figure en annexe) :`,
    `Selon la Loi sur la protection des renseignements personnels et les documents électroniques (LPRPDE), annexe 1, principe 4.3, toute collecte, utilisation ou communication de mes renseignements personnels exige que j'en sois informé et que j'y consente; l'article 6.1 exige en outre que je comprenne ce à quoi je consens. Communiquer ma navigation à des entreprises de publicité et d'analyse après mon refus ne respecte pas cette exigence.`,
    `Par conséquent, je vous demande :`,
    `1. de m'expliquer les fins de ce pistage et de cesser celui qui repose sur un consentement que je n'ai pas donné;`,
    `2. en vertu du principe 4.9, de me communiquer les renseignements personnels me concernant recueillis par ces traceurs, ainsi que les organisations à qui ils ont été communiqués;`,
    `3. de supprimer ces renseignements s'ils ont été recueillis sans mon consentement.`,
    `Conformément au paragraphe 8(3) de la LPRPDE, je vous remercie de me répondre dans un délai de 30 jours. À défaut de réponse satisfaisante, je me réserve le droit de porter plainte auprès du Commissariat à la protection de la vie privée du Canada.`,
  ],
  list: i.companies,
  listAfter: 1,
  closing: [`En attente de vos nouvelles, veuillez agréer, Madame, Monsieur, mes salutations distinguées.`, ...signature(i)],
});

const TEMPLATES: Record<JurisdictionId, Record<LetterLang, Template>> = {
  'eu-gdpr': { fr: euFr, en: euEn },
  'qc-loi25': { fr: qcFr, en: qcEn },
  'ca-pipeda': { fr: caFr, en: caEn },
};

export function buildLetter(jurisdiction: JurisdictionId, lang: LetterLang, input: LetterInput): Letter {
  return TEMPLATES[jurisdiction][lang](input);
}

/** BCP 47 tag for dates and the document language: France French for the EU, Canadian French otherwise. */
export function letterLocale(jurisdiction: JurisdictionId, lang: LetterLang): string {
  if (lang === 'en') return jurisdiction === 'eu-gdpr' ? 'en-GB' : 'en-CA';
  return jurisdiction === 'eu-gdpr' ? 'fr-FR' : 'fr-CA';
}

const GUIDES: Record<JurisdictionId, Record<LetterLang, FilingGuide>> = {
  'eu-gdpr': {
    fr: {
      authority: 'CNIL (France) ou l’autorité de protection des données de votre pays',
      url: 'https://www.cnil.fr/fr/plaintes',
      steps: [
        'Trouvez l’adresse du délégué à la protection des données (DPO) dans la politique de confidentialité du site, puis envoyez-lui la lettre avec l’annexe et le fichier JSON.',
        'Conservez une copie de votre envoi et la date.',
        'Sans réponse satisfaisante après un mois, déposez une plainte en ligne auprès de la CNIL en joignant la lettre, l’annexe et la réponse éventuelle. Hors de France, adressez-vous à l’autorité de votre pays (liste sur edpb.europa.eu).',
      ],
    },
    en: {
      authority: 'Your national data protection authority (CNIL in France)',
      url: 'https://www.edpb.europa.eu/about-edpb/about-edpb/members_en',
      steps: [
        'Find the Data Protection Officer’s address in the site’s privacy policy and send them the letter, the appendix and the JSON file.',
        'Keep a copy of what you sent and the date.',
        'Without a satisfactory reply after one month, file a complaint with your national data protection authority, attaching the letter, the appendix and any reply.',
      ],
    },
  },
  'qc-loi25': {
    fr: {
      authority: 'Commission d’accès à l’information du Québec (CAI)',
      url: 'https://www.cai.gouv.qc.ca/',
      steps: [
        'Trouvez les coordonnées de la personne responsable de la protection des renseignements personnels (elles doivent être publiées sur le site), puis envoyez-lui la lettre avec l’annexe et le fichier JSON.',
        'Conservez une copie de votre envoi et la date.',
        'Sans réponse satisfaisante après 30 jours, déposez une plainte auprès de la CAI en joignant la lettre, l’annexe et la réponse reçue, s’il y a lieu.',
      ],
    },
    en: {
      authority: 'Commission d’accès à l’information du Québec (CAI)',
      url: 'https://www.cai.gouv.qc.ca/',
      steps: [
        'Find the contact details of the person in charge of the protection of personal information (the site must publish them) and send them the letter, the appendix and the JSON file.',
        'Keep a copy of what you sent and the date.',
        'Without a satisfactory reply after 30 days, file a complaint with the CAI, attaching the letter, the appendix and any reply.',
      ],
    },
  },
  'ca-pipeda': {
    fr: {
      authority: 'Commissariat à la protection de la vie privée du Canada',
      url: 'https://www.priv.gc.ca/fr/signaler-un-probleme/',
      steps: [
        'Trouvez les coordonnées du responsable de la protection de la vie privée dans la politique de confidentialité du site, puis envoyez-lui la lettre avec l’annexe et le fichier JSON.',
        'Conservez une copie de votre envoi et la date.',
        'Sans réponse satisfaisante après 30 jours, déposez une plainte auprès du Commissariat en joignant la lettre, l’annexe et la réponse reçue, s’il y a lieu.',
      ],
    },
    en: {
      authority: 'Office of the Privacy Commissioner of Canada',
      url: 'https://www.priv.gc.ca/en/report-a-concern/',
      steps: [
        'Find the privacy officer’s contact details in the site’s privacy policy and send them the letter, the appendix and the JSON file.',
        'Keep a copy of what you sent and the date.',
        'Without a satisfactory reply after 30 days, file a complaint with the Office of the Privacy Commissioner, attaching the letter, the appendix and any reply.',
      ],
    },
  },
};

export function filingGuide(jurisdiction: JurisdictionId, lang: LetterLang): FilingGuide {
  return GUIDES[jurisdiction][lang];
}
