/**
 * Complaint letters per Jurisdiction and language. Pure: no browser APIs.
 * French for the EU is France French; French for Québec and Canada is Canadian French.
 * Not legal advice: the letters ask questions and invoke rights, they do not assert a breach.
 */
import type { JurisdictionId } from '../../storage/history';
import type { BannerChoice } from '../../core/types';

export type LetterLang = 'fr' | 'en';

export type BannerSeen = 'yes' | 'no' | 'unknown';
/** easy: a refuse button next to "accept"; settings-only: refusing needed the settings; none: no way to refuse. */
export type RefuseOption = 'easy' | 'settings-only' | 'none';

/** The Visit Statement: the user's own account of the cookie banner on a Site. */
export interface VisitStatement {
  banner: BannerSeen;
  choice?: BannerChoice;
  refuseOption?: RefuseOption;
  /** When the choice was made, ready to follow the site's name: "On 3 May 2026 at 10:05". */
  choiceAt?: string;
}

export interface LetterInput {
  site: string;
  statement: VisitStatement;
  name: string;
  email: string;
  /** "Google (tracking cookie, data sent to its servers)", one per company. */
  companies: string[];
  /** Companies clearly seen before and after the user's choice. What is too close to tell is in neither. */
  split?: { before: string[]; after: string[] };
  firstSeen: string;
  lastSeen: string;
  today: string;
}

/** A paragraph, or a bulleted list. */
export type Block = string | string[];

export interface Letter {
  /** "To the attention of …" line, above the subject. */
  recipient: string;
  subject: string;
  body: Block[];
  closing: string[];
}

export interface FilingGuide {
  authority: string;
  url: string;
  steps: string[];
}

/** What happened on the Site, from the Visit Statement. */
export type Situation = 'no-banner' | 'refused' | 'ignored' | 'accepted' | 'banner' | 'unknown';

export function situationOf(s: VisitStatement): Situation {
  if (s.banner === 'no') return 'no-banner';
  if (s.banner !== 'yes') return 'unknown';
  if (s.choice === 'refused-all' || s.choice === 'refused-some') return 'refused';
  if (s.choice === 'ignored') return 'ignored';
  if (s.choice === 'accepted') return 'accepted';
  return 'banner';
}

/** Whether the refusal was harder than accepting, per the Visit Statement. */
const hardToRefuse = (s: VisitStatement) => s.banner === 'yes' && (s.refuseOption === 'settings-only' || s.refuseOption === 'none');

// --- Narrative, shared by every Jurisdiction in one language --------------------------------------

interface Narrative {
  period: (i: LetterInput) => string;
  /** The opening sentence(s) describing what the user saw and did, or null when unknown. */
  lead: (i: LetterInput, cookies: string) => string | null;
  refuseOption: Record<'settings-only' | 'none', string>;
  before: string;
  after: Record<'refused' | 'ignored', string>;
  /** Evidence introduction for the whole list. `lead` tells whether a lead sentence came first. */
  all: (i: LetterInput, nevertheless: boolean, lead: boolean) => string;
}

const en: Narrative = {
  period: (i) => (i.firstSeen === i.lastSeen ? `On ${i.firstSeen}` : `Between ${i.firstSeen} and ${i.lastSeen}`),
  lead: (i, cookies) => {
    const when = i.statement.choiceAt ?? en.period(i);
    switch (situationOf(i.statement)) {
      case 'no-banner':
        return `${en.period(i)}, while visiting ${i.site}, I was shown no cookie banner, notice or setting that let me choose whether to be tracked.`;
      case 'refused':
        return i.statement.choice === 'refused-some'
          ? `${when}, while visiting ${i.site}, I refused all non-essential ${cookies} by customizing my choices in your consent banner.`
          : `${when}, while visiting ${i.site}, I refused all ${cookies} through your consent banner.`;
      case 'ignored':
        return `${when}, while visiting ${i.site}, your consent banner was displayed; I closed or ignored it without accepting anything.`;
      case 'accepted':
        return `${when}, while visiting ${i.site}, I accepted ${cookies} through your consent banner. I am now withdrawing that consent.`;
      case 'banner':
        return `${en.period(i)}, while visiting ${i.site}, your consent banner was displayed.`;
      default:
        return null;
    }
  },
  refuseOption: {
    'settings-only': 'The banner offered to accept everything in one click, but no equally simple way to refuse: refusing required going through the settings.',
    none: 'The banner offered no way to refuse.',
  },
  before: 'Before I had made any choice, my browser recorded the following companies operating on your site (details in the appendix):',
  after: {
    refused: 'After my refusal, my browser nevertheless recorded the following companies:',
    ignored: 'After I closed the banner without consenting, my browser recorded the following companies:',
  },
  all: (i, nevertheless, lead) =>
    lead
      ? `${nevertheless ? 'My browser nevertheless' : 'My browser'} recorded the following companies operating on your site (details in the appendix):`
      : `${en.period(i)}, while visiting ${i.site}, my browser recorded the following companies operating on your site (details in the appendix):`,
};

const fr: Narrative = {
  period: (i) => (i.firstSeen === i.lastSeen ? `Le ${i.firstSeen}` : `Entre le ${i.firstSeen} et le ${i.lastSeen}`),
  lead: (i, cookies) => {
    const when = i.statement.choiceAt ?? fr.period(i);
    switch (situationOf(i.statement)) {
      case 'no-banner':
        return `${fr.period(i)}, en visitant ${i.site}, aucun bandeau, avis ni paramètre ne m'a permis de choisir si je voulais être suivi.`;
      case 'refused':
        return i.statement.choice === 'refused-some'
          ? `${when}, en visitant ${i.site}, j'ai refusé tous les ${cookies} non nécessaires en personnalisant mes choix dans votre bandeau de consentement.`
          : `${when}, en visitant ${i.site}, j'ai refusé tous les ${cookies} au moyen de votre bandeau de consentement.`;
      case 'ignored':
        return `${when}, en visitant ${i.site}, votre bandeau de consentement s'est affiché ; je l'ai fermé ou ignoré sans rien accepter.`;
      case 'accepted':
        return `${when}, en visitant ${i.site}, j'ai accepté les ${cookies} au moyen de votre bandeau de consentement. Je retire aujourd'hui ce consentement.`;
      case 'banner':
        return `${fr.period(i)}, en visitant ${i.site}, votre bandeau de consentement s'est affiché.`;
      default:
        return null;
    }
  },
  refuseOption: {
    'settings-only': "Ce bandeau permettait de tout accepter en un clic, mais n'offrait aucun moyen aussi simple de refuser : il fallait passer par les paramètres.",
    none: "Ce bandeau n'offrait aucun moyen de refuser.",
  },
  before: "Avant même que je fasse un choix, mon navigateur a enregistré l'activité des entreprises suivantes sur votre site (le détail figure en annexe) :",
  after: {
    refused: "Après mon refus, mon navigateur a pourtant enregistré l'activité des entreprises suivantes :",
    ignored: "Après la fermeture du bandeau sans consentement de ma part, mon navigateur a enregistré l'activité des entreprises suivantes :",
  },
  all: (i, nevertheless, lead) =>
    lead
      ? `Mon navigateur a ${nevertheless ? 'pourtant ' : ''}enregistré l'activité des entreprises suivantes sur votre site (le détail figure en annexe) :`
      : `${fr.period(i)}, en visitant ${i.site}, mon navigateur a enregistré l'activité des entreprises suivantes sur votre site (le détail figure en annexe) :`,
};

// --- Law, per Jurisdiction and language -----------------------------------------------------------

interface Law {
  recipient: (site: string) => string;
  /** Subject: `${topic} ${site}${suffix}${sep}${request}`. */
  topic: string;
  sep: string;
  request: string;
  withdrawal: string;
  suffix: Partial<Record<Situation, string>>;
  cookies: string;
  /** The law paragraph, then a sentence for the situation and one for a banner that made refusing hard. */
  law: string;
  extra: Partial<Record<Situation, string>>;
  hardToRefuse: string;
  intro: string;
  asks: [string, string, string];
  withdrawAsk: string;
  deadline: string;
  closing: string;
}

const EN_SUFFIX = { refused: ' despite my refusal', 'no-banner': ' without any choice offered', ignored: ' without my consent' };
const FR_SUFFIX = { refused: ' malgré mon refus', 'no-banner': ' sans possibilité de choix', ignored: ' sans mon consentement' };

const LAWS: Record<JurisdictionId, Record<LetterLang, Law>> = {
  'eu-gdpr': {
    fr: {
      recipient: (site) => `À l'attention du délégué à la protection des données (DPO) de ${site}`,
      topic: 'Objet : traceurs déposés sur',
      sep: ' – ',
      request: "demande d'accès et d'effacement",
      withdrawal: 'retrait de mon consentement, ',
      suffix: FR_SUFFIX,
      cookies: 'cookies et autres traceurs',
      law: "L'article 82 de la loi Informatique et Libertés, qui transpose l'article 5(3) de la directive 2002/58/CE (« ePrivacy »), exige mon consentement préalable avant toute lecture ou écriture d'informations sur mon terminal, sauf pour les traceurs strictement nécessaires au service. Ce consentement doit être libre, spécifique, éclairé et univoque (articles 4(11) et 7 du RGPD), et refuser doit être aussi simple qu'accepter.",
      extra: {
        ignored: "Fermer ou ignorer un bandeau ne vaut pas consentement : le silence ou l'inactivité ne peuvent constituer un consentement (considérant 32 du RGPD).",
        accepted: "L'article 7(3) du RGPD me permet de retirer mon consentement à tout moment, aussi simplement que je l'ai donné.",
      },
      hardToRefuse: "Un bandeau qui ne permet pas de refuser aussi simplement que d'accepter ne respecte pas cette exigence (voir la recommandation « cookies et autres traceurs » de la CNIL du 17 septembre 2020).",
      intro: 'En conséquence, je vous demande :',
      asks: [
        "1. de m'indiquer la base légale de chacun de ces traitements et, le cas échéant, de cesser ceux qui reposent sur un consentement que je n'ai pas donné ;",
        "2. en application de l'article 15 du RGPD, de me communiquer les données me concernant collectées par ces traceurs, ainsi que leurs destinataires ;",
        "3. en application de l'article 17 du RGPD, d'effacer ces données et de demander leur effacement aux destinataires.",
      ],
      withdrawAsk: '1. de prendre acte du retrait de mon consentement et de cesser ces traitements ;',
      deadline: "Conformément à l'article 12(3) du RGPD, je vous remercie de me répondre dans un délai d'un mois. À défaut de réponse satisfaisante, je me réserve le droit de saisir la Commission nationale de l'informatique et des libertés (CNIL).",
      closing: "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
    },
    en: {
      recipient: (site) => `For the attention of the Data Protection Officer of ${site}`,
      topic: 'Trackers on',
      sep: ': ',
      request: 'access and erasure request',
      withdrawal: 'withdrawal of consent, ',
      suffix: EN_SUFFIX,
      cookies: 'cookies and other trackers',
      law: 'Article 5(3) of Directive 2002/58/EC (ePrivacy), as transposed in national law, requires my prior consent before information is stored on or read from my device, except where strictly necessary for the service I requested. Consent must be freely given, specific, informed and unambiguous (GDPR Articles 4(11) and 7), and refusing must be as easy as accepting.',
      extra: {
        ignored: 'Closing or ignoring a banner is not consent: silence or inactivity does not constitute consent (GDPR Recital 32).',
        accepted: 'Under GDPR Article 7(3), I may withdraw my consent at any time, as easily as I gave it.',
      },
      hardToRefuse: 'A banner that does not let me refuse as simply as I can accept does not meet this requirement (see the EDPB Cookie Banner Taskforce report of January 2023).',
      intro: 'I therefore ask you:',
      asks: [
        '1. to tell me the legal basis for each of these processing operations, and to stop any that rely on consent I did not give;',
        '2. under GDPR Article 15, to provide the personal data about me collected through these trackers, and its recipients;',
        '3. under GDPR Article 17, to erase this data and ask its recipients to erase it.',
      ],
      withdrawAsk: '1. to take note that I withdraw my consent, and to stop these processing operations;',
      deadline: 'Under GDPR Article 12(3), please reply within one month. Without a satisfactory reply, I reserve the right to lodge a complaint with the competent data protection authority.',
      closing: 'Yours faithfully,',
    },
  },
  'qc-loi25': {
    fr: {
      recipient: (site) => `À l'attention de la personne responsable de la protection des renseignements personnels de ${site}`,
      topic: 'Objet : technologies de suivi sur',
      sep: ' – ',
      request: "demande d'accès",
      withdrawal: 'retrait de mon consentement et ',
      suffix: FR_SUFFIX,
      cookies: 'témoins (cookies) et autres technologies de suivi',
      law: "L'article 8.1 de la Loi sur la protection des renseignements personnels dans le secteur privé (RLRQ, c. P-39.1) exige que je sois informé au préalable du recours à une technologie permettant de m'identifier, de me localiser ou d'effectuer mon profilage, ainsi que des moyens offerts pour activer ces fonctions, qui doivent donc être désactivées par défaut. L'article 14 exige que mon consentement soit manifeste, libre, éclairé et donné à des fins spécifiques.",
      extra: {
        'no-banner': "Or aucune information ni aucun moyen d'activer ou de refuser ces fonctions ne m'a été présenté.",
        ignored: 'Fermer un bandeau sans rien accepter ne constitue pas un consentement manifeste.',
      },
      hardToRefuse: "Un consentement n'est pas libre lorsque refuser est plus difficile qu'accepter.",
      intro: 'Par conséquent, je vous demande :',
      asks: [
        "1. de m'expliquer à quelles fins ces technologies sont utilisées et pourquoi elles étaient actives, et de les désactiver si elles reposent sur un consentement que je n'ai pas donné ;",
        "2. en vertu de l'article 27 de la Loi, de me communiquer les renseignements personnels me concernant recueillis par ces technologies, ainsi que les tiers à qui ils ont été communiqués ;",
        '3. de détruire ces renseignements s’ils ont été recueillis sans mon consentement.',
      ],
      withdrawAsk: '1. de prendre acte du retrait de mon consentement et de désactiver ces technologies ;',
      deadline: "Conformément à l'article 32 de la Loi, je vous remercie de me répondre dans un délai de 30 jours. À défaut de réponse satisfaisante, je me réserve le droit de porter plainte auprès de la Commission d'accès à l'information du Québec.",
      closing: 'En attente de vos nouvelles, veuillez agréer, Madame, Monsieur, mes salutations distinguées.',
    },
    en: {
      recipient: (site) => `For the attention of the person in charge of the protection of personal information of ${site}`,
      topic: 'Tracking technologies on',
      sep: ': ',
      request: 'access request',
      withdrawal: 'withdrawal of consent and ',
      suffix: EN_SUFFIX,
      cookies: 'cookies and other tracking technologies',
      law: "Section 8.1 of Québec's Act respecting the protection of personal information in the private sector (CQLR, c. P-39.1) requires that I be informed beforehand of the use of any technology allowing me to be identified, located or profiled, and of the means offered to activate those functions, which must therefore be deactivated by default. Section 14 requires my consent to be manifest, free, enlightened and given for specific purposes.",
      extra: {
        'no-banner': 'Yet no information, and no means to activate or refuse these functions, was presented to me.',
        ignored: 'Closing a banner without accepting anything is not manifest consent.',
      },
      hardToRefuse: 'Consent is not free when refusing is harder than accepting.',
      intro: 'I therefore ask you:',
      asks: [
        '1. to explain the purposes of these technologies and why they were active, and to deactivate any that rely on consent I did not give;',
        '2. under section 27 of the Act, to provide the personal information about me collected through these technologies, and the third parties it was communicated to;',
        '3. to destroy this information if it was collected without my consent.',
      ],
      withdrawAsk: '1. to take note that I withdraw my consent, and to deactivate these technologies;',
      deadline: "Under section 32 of the Act, please reply within 30 days. Without a satisfactory reply, I reserve the right to file a complaint with the Commission d'accès à l'information du Québec.",
      closing: 'Sincerely,',
    },
  },
  'ca-pipeda': {
    fr: {
      recipient: (site) => `À l'attention de la personne responsable de la protection de la vie privée de ${site}`,
      topic: 'Objet : pistage sur',
      sep: ' – ',
      request: "demande d'accès en vertu de la LPRPDE",
      withdrawal: 'retrait de mon consentement et ',
      suffix: FR_SUFFIX,
      cookies: 'témoins (cookies) et autres traceurs',
      law: "Selon la Loi sur la protection des renseignements personnels et les documents électroniques (LPRPDE), annexe 1, principe 4.3, toute collecte, utilisation ou communication de mes renseignements personnels exige que j'en sois informé et que j'y consente; l'article 6.1 exige en outre que je comprenne ce à quoi je consens.",
      extra: {
        refused: "Communiquer ma navigation à des entreprises de publicité et d'analyse après mon refus ne respecte pas cette exigence.",
        'no-banner': "Les lignes directrices du Commissariat sur la publicité comportementale en ligne n'admettent un consentement implicite (option de retrait) que si la personne en est clairement informée dès son arrivée et peut facilement refuser; je n'ai eu ni l'un ni l'autre.",
        ignored: "Fermer un bandeau sans rien accepter ne constitue pas un consentement valable.",
        accepted: 'Le principe 4.3.8 me permet de retirer mon consentement en tout temps.',
        unknown: "Communiquer ma navigation à des entreprises de publicité et d'analyse exige ce consentement.",
        banner: "Communiquer ma navigation à des entreprises de publicité et d'analyse exige ce consentement.",
      },
      hardToRefuse: "Les Lignes directrices pour l'obtention d'un consentement valable du Commissariat demandent d'offrir à la personne une option claire de dire « oui » ou « non ».",
      intro: 'Par conséquent, je vous demande :',
      asks: [
        "1. de m'expliquer les fins de ce pistage et de cesser celui qui repose sur un consentement que je n'ai pas donné;",
        "2. en vertu du principe 4.9, de me communiquer les renseignements personnels me concernant recueillis par ces traceurs, ainsi que les organisations à qui ils ont été communiqués;",
        '3. de supprimer ces renseignements s’ils ont été recueillis sans mon consentement.',
      ],
      withdrawAsk: '1. de prendre acte du retrait de mon consentement et de cesser ce pistage;',
      deadline: 'Conformément au paragraphe 8(3) de la LPRPDE, je vous remercie de me répondre dans un délai de 30 jours. À défaut de réponse satisfaisante, je me réserve le droit de porter plainte auprès du Commissariat à la protection de la vie privée du Canada.',
      closing: 'En attente de vos nouvelles, veuillez agréer, Madame, Monsieur, mes salutations distinguées.',
    },
    en: {
      recipient: (site) => `For the attention of the Privacy Officer of ${site}`,
      topic: 'Tracking on',
      sep: ': ',
      request: 'access request under PIPEDA',
      withdrawal: 'withdrawal of consent and ',
      suffix: EN_SUFFIX,
      cookies: 'cookies and other trackers',
      law: 'Under the Personal Information Protection and Electronic Documents Act (PIPEDA), Schedule 1, Principle 4.3, my knowledge and consent are required to collect, use or disclose my personal information, and section 6.1 requires that I understand what I am consenting to.',
      extra: {
        refused: 'Sharing my browsing activity with advertising and analytics companies after I refused does not meet that standard.',
        'no-banner': "The Office of the Privacy Commissioner's guidelines on online behavioural advertising accept opt-out consent only if individuals are clearly informed when they arrive and can easily decline; I was given neither.",
        ignored: 'Closing a banner without accepting anything does not give meaningful consent.',
        accepted: 'Principle 4.3.8 allows me to withdraw my consent at any time.',
        unknown: 'Sharing my browsing activity with advertising and analytics companies requires that consent.',
        banner: 'Sharing my browsing activity with advertising and analytics companies requires that consent.',
      },
      hardToRefuse: "The Office of the Privacy Commissioner's Guidelines for obtaining meaningful consent call for giving individuals clear options to say yes or no.",
      intro: 'I therefore ask you:',
      asks: [
        '1. to explain the purposes of this tracking and to stop any that relies on consent I did not give;',
        '2. under Principle 4.9, to provide the personal information about me collected through these trackers, and the organizations it was disclosed to;',
        '3. to delete this information if it was collected without my consent.',
      ],
      withdrawAsk: '1. to take note that I withdraw my consent, and to stop this tracking;',
      deadline: 'Under section 8(3) of PIPEDA, please reply within 30 days. Without a satisfactory reply, I reserve the right to file a complaint with the Office of the Privacy Commissioner of Canada.',
      closing: 'Sincerely,',
    },
  },
};

const NARRATIVES: Record<LetterLang, Narrative> = { en, fr };

export function buildLetter(jurisdiction: JurisdictionId, lang: LetterLang, i: LetterInput): Letter {
  const law = LAWS[jurisdiction][lang];
  const n = NARRATIVES[lang];
  const situation = situationOf(i.statement);
  const accepted = situation === 'accepted';
  const body: Block[] = [lang === 'fr' ? 'Madame, Monsieur,' : 'Dear Sir or Madam,'];

  const lead = n.lead(i, law.cookies);
  const opening = [lead, hardToRefuse(i.statement) && n.refuseOption[i.statement.refuseOption as 'settings-only' | 'none']].filter(Boolean).join(' ');
  if (opening) body.push(opening);

  // The letter claims an order only for what was clearly seen on one side of the choice.
  const { before = [], after = [] } = i.split ?? {};
  const refusal = situation === 'refused' || situation === 'ignored' ? situation : null;
  const afterRefusal = refusal !== null && after.length > 0;
  if ((refusal || accepted) && before.length) body.push(n.before, before);
  if (refusal && afterRefusal) body.push(n.after[refusal], after);
  // Tracking before an acceptance is evidence too, but the withdrawal concerns everything recorded.
  if (accepted || !refusal || (!before.length && !afterRefusal)) body.push(n.all(i, situation === 'no-banner', !!lead), i.companies);

  // "After I refused" is only said when something was clearly seen after the refusal.
  const claimed: Situation = situation === 'refused' && !afterRefusal ? 'banner' : situation;
  body.push([law.law, law.extra[claimed], hardToRefuse(i.statement) && law.hardToRefuse].filter(Boolean).join(' '));
  body.push(law.intro, accepted ? law.withdrawAsk : law.asks[0], law.asks[1], law.asks[2], law.deadline);

  return {
    recipient: law.recipient(i.site),
    subject: `${law.topic} ${i.site}${law.suffix[claimed] ?? ''}${law.sep}${accepted ? law.withdrawal : ''}${law.request}`,
    body,
    closing: [law.closing, ...[i.name || '…', i.email].filter(Boolean)],
  };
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
