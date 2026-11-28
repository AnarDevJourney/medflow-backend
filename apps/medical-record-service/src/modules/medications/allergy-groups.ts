// Allergy groups: drugs that cross-react. A catalogue drug lists its groups
// (medications.allergy_groups); an allergy names a group either by a drug
// of it ("Amoxicillin", "Augmentin" → PENICILLIN) or by the group itself,
// in any language ("penicillin", "penisilin", "пенициллин"). Keywords are
// folded (see fold) and match the start of a word in the allergy.

export const ALLERGY_GROUPS = [
  'PENICILLIN',
  'CEPHALOSPORIN',
  'MACROLIDE',
  'FLUOROQUINOLONE',
  'TETRACYCLINE',
  'SULFONAMIDE',
  'AMINOGLYCOSIDE',
  'NITROIMIDAZOLE',
  'NITROFURAN',
  'LINCOSAMIDE',
  'AZOLE_ANTIFUNGAL',
  'NSAID',
  'PYRAZOLONE',
  'OPIOID',
  'ACE_INHIBITOR',
  'STATIN',
  'HEPARIN',
  'IODINE',
  'AROMATIC_ANTICONVULSANT',
  'AMIDE_ANESTHETIC',
] as const;

export type AllergyGroup = (typeof ALLERGY_GROUPS)[number];

// [keyword, groups] — one keyword may name several groups ("beta-lactam")
const KEYWORDS: [string, AllergyGroup[]][] = [
  ...words(
    ['PENICILLIN'],
    'penicillin',
    'penisilin',
    'penitsillin',
    'пенициллин',
  ),
  ...words(['CEPHALOSPORIN'], 'cephalosporin', 'sefalosporin', 'цефалоспорин'),
  ...words(
    ['PENICILLIN', 'CEPHALOSPORIN'],
    'beta lactam',
    'betalactam',
    'beta laktam',
    'betalaktam',
    'бета лактам',
    'беталактам',
  ),
  ...words(['MACROLIDE'], 'macrolide', 'makrolid', 'макролид'),
  ...words(
    ['FLUOROQUINOLONE'],
    'fluoroquinolone',
    'quinolone',
    'ftorxinolon',
    'florxinolon',
    'xinolon',
    'kinolon',
    'фторхинолон',
    'хинолон',
  ),
  ...words(['TETRACYCLINE'], 'tetracycline', 'tetrasiklin', 'тетрациклин'),
  ...words(
    ['SULFONAMIDE'],
    'sulfonamide',
    'sulfonamid',
    'sulfanilamid',
    'sulfa',
    'sulpha',
    'сульфаниламид',
    'сульфонамид',
    'сульфа',
  ),
  ...words(
    ['AMINOGLYCOSIDE'],
    'aminoglycoside',
    'aminoqlikozid',
    'aminoglikozid',
    'аминогликозид',
  ),
  ...words(['NITROIMIDAZOLE'], 'nitroimidazol', 'нитроимидазол'),
  ...words(['NITROFURAN'], 'nitrofuran', 'нитрофуран'),
  ...words(['LINCOSAMIDE'], 'lincosamide', 'linkozamid', 'линкозамид'),
  ...words(['AZOLE_ANTIFUNGAL'], 'azole', 'azol', 'азол'),
  ...words(
    ['NSAID'],
    'nsaid',
    'non steroidal',
    'nonsteroidal',
    'qeyri steroid',
    'qsiep',
    'нпвс',
    'нпвп',
    'нестероидн',
    'salicylate',
    'salisilat',
    'салицилат',
  ),
  ...words(['PYRAZOLONE'], 'pyrazolone', 'pirazolon', 'пиразолон'),
  ...words(
    ['OPIOID'],
    'opioid',
    'opiate',
    'opiat',
    'опиоид',
    'опиат',
    // not in the catalogue, but a common allergy
    'codeine',
    'kodein',
    'кодеин',
  ),
  ...words(['ACE_INHIBITOR'], 'ace inhibitor', 'akf inhibitor', 'akf', 'апф'),
  ...words(['STATIN'], 'statin', 'статин'),
  ...words(['HEPARIN'], 'heparin', 'гепарин'),
  ...words(['IODINE'], 'iodine', 'iod', 'yod', 'йод'),
  ...words(
    ['AROMATIC_ANTICONVULSANT'],
    'aromatic anticonvulsant',
    'aromatik antikonvulsant',
    'ароматическ',
  ),
  ...words(
    ['AMIDE_ANESTHETIC'],
    'local anesthetic',
    'local anaesthetic',
    'yerli anestetik',
    'местный анестетик',
    'местные анестетики',
    'местных анестетик',
  ),
];

function words(
  groups: AllergyGroup[],
  ...keywords: string[]
): [string, AllergyGroup[]][] {
  return keywords.map((k) => [fold(k), groups]);
}

// Lower-case, Azerbaijani letters folded (ə → e …), punctuation → spaces.
// Same letters as the database's icd10_fold.
export function fold(value: string): string {
  return value
    .replace(/[İI]/g, 'i')
    .replace(/Ə/g, 'e')
    .toLowerCase()
    .replace(/[əıöüşçğё]/g, (c) => FOLD[c] ?? c)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
const FOLD: Record<string, string> = {
  ə: 'e',
  ı: 'i',
  ö: 'o',
  ü: 'u',
  ş: 's',
  ç: 'c',
  ğ: 'g',
  ё: 'е',
};

// "word" starts a word in "text" (both folded)
export const startsWord = (text: string, word: string): boolean =>
  ` ${text}`.includes(` ${word}`);

// The groups an allergy names by keyword
export function keywordGroups(allergen: string): AllergyGroup[] {
  return KEYWORDS.filter(([k]) => startsWord(allergen, k)).flatMap(
    ([, g]) => g,
  );
}
