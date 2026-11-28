import { fold, keywordGroups, startsWord } from './allergy-groups';

// DOC 6.4 — the prescription allergy check (pure, no I/O).
// Every line is compared with each DRUG allergy of the patient:
// - NAME: the drug's name, local name or a brand contains the allergen or
//   the other way round ("Benzylpenicillin" ↔ "Penicillin",
//   "Amoxicillin + clavulanic acid" ↔ "Amoxicillin", "Nurofen" ↔ Ibuprofen).
// - GROUP: the drug and the allergy share an allergy group (an amoxicillin
//   allergy warns on ampicillin; "sulfa" warns on co-trimoxazole and
//   gliclazide). A line typed by hand gets the groups of the catalogue drug
//   its text names ("Amoxil 250" → PENICILLIN).

export interface CatalogueDrug {
  id: string;
  name: string;
  nameAz: string | null;
  nameRu: string | null;
  brandNames: string[];
  allergyGroups: string[];
}

export interface CheckedLine {
  medicationName: string;
  // the catalogue drug, null = typed by hand
  drug: CatalogueDrug | null;
}

export interface PatientAllergy {
  allergen: string;
  category: string;
  severity: string;
  reaction: string | null;
}

export interface AllergyMatch {
  medication: string;
  allergen: string;
  severity: string;
  reaction: string | null;
  reason: 'NAME' | 'GROUP';
  group: string | null;
}

// Shorter names match too much ("ACC", "MIG")
const MIN_LENGTH = 4;

// Every name of a drug, folded; a combination also by its parts
function termsOf(names: (string | null)[]): string[] {
  const terms = new Set<string>();
  for (const name of names) {
    if (!name) continue;
    for (const part of [name, ...name.split('+')]) {
      const t = fold(part);
      if (t.length >= MIN_LENGTH) terms.add(t);
    }
  }
  return [...terms];
}

const drugTerms = (d: CatalogueDrug) =>
  termsOf([d.name, d.nameAz, d.nameRu, ...d.brandNames]);

// Catalogue drugs a free text names (a word of it starts with a drug name)
function drugsNamedIn(
  text: string,
  catalogue: CatalogueDrug[],
): CatalogueDrug[] {
  return catalogue.filter((d) => drugTerms(d).some((t) => startsWord(text, t)));
}

export function checkAllergies(
  lines: CheckedLine[],
  allergies: PatientAllergy[],
  catalogue: CatalogueDrug[],
): AllergyMatch[] {
  const drugAllergies = allergies
    .filter((a) => a.category === 'DRUG')
    .map((a) => {
      const folded = fold(a.allergen);
      const groups = new Set<string>([
        ...keywordGroups(folded),
        ...drugsNamedIn(folded, catalogue).flatMap((d) => d.allergyGroups),
      ]);
      return { allergy: a, folded, groups };
    });
  if (drugAllergies.length === 0) return [];

  const checked = lines.map((line) => {
    const named = line.drug
      ? [line.drug]
      : drugsNamedIn(fold(line.medicationName), catalogue);
    return {
      line,
      terms: line.drug ? drugTerms(line.drug) : termsOf([line.medicationName]),
      groups: [...new Set(named.flatMap((d) => d.allergyGroups))],
    };
  });

  const matches: AllergyMatch[] = [];
  for (const { allergy, folded, groups } of drugAllergies) {
    for (const { line, terms, groups: lineGroups } of checked) {
      const byName =
        folded.length >= MIN_LENGTH &&
        terms.some((t) => t.includes(folded) || folded.includes(t));
      const group = lineGroups.find((g) => groups.has(g)) ?? null;
      if (!byName && !group) continue;
      matches.push({
        medication: line.medicationName,
        allergen: allergy.allergen,
        severity: allergy.severity,
        reaction: allergy.reaction,
        reason: byName ? 'NAME' : 'GROUP',
        group: byName ? null : group,
      });
    }
  }
  return matches;
}
