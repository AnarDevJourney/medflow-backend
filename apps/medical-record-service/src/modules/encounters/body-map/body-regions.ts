// The body map's regions (3D phase). Our own codes are stored; each maps to
// a SNOMED CT body structure concept so the data can be exchanged in a
// standard form later. The SNOMED ids are never shown in the UI.
// NOTE: verify the SNOMED ids against the official browser before any
// clinical exchange — they are reference data, not used for logic.

export const BodySide = {
  LEFT: 'LEFT',
  RIGHT: 'RIGHT',
  MIDLINE: 'MIDLINE',
} as const;
export type BodySide = (typeof BodySide)[keyof typeof BodySide];

export const BodySurface = {
  ANTERIOR: 'ANTERIOR',
  POSTERIOR: 'POSTERIOR',
} as const;
export type BodySurface = (typeof BodySurface)[keyof typeof BodySurface];

interface RegionInfo {
  // limbs and paired parts always have a side; trunk / head may be midline
  paired: boolean;
  snomed: string;
}

export const BODY_REGIONS = {
  HEAD: { paired: false, snomed: '69536005' },
  FACE: { paired: false, snomed: '89545001' },
  NECK: { paired: false, snomed: '45048000' },
  CHEST: { paired: false, snomed: '51185008' },
  UPPER_BACK: { paired: false, snomed: '123961009' },
  ABDOMEN: { paired: false, snomed: '113345001' },
  LOWER_BACK: { paired: false, snomed: '37822005' },
  PELVIS: { paired: false, snomed: '12921003' },
  GROIN: { paired: true, snomed: '26893007' },
  BUTTOCK: { paired: true, snomed: '46862004' },
  SHOULDER: { paired: true, snomed: '16982005' },
  UPPER_ARM: { paired: true, snomed: '40983000' },
  ELBOW: { paired: true, snomed: '127949000' },
  FOREARM: { paired: true, snomed: '14975008' },
  WRIST: { paired: true, snomed: '74670003' },
  HAND: { paired: true, snomed: '85562004' },
  HIP: { paired: true, snomed: '29836001' },
  THIGH: { paired: true, snomed: '68367000' },
  KNEE: { paired: true, snomed: '72696002' },
  LOWER_LEG: { paired: true, snomed: '30021000' },
  ANKLE: { paired: true, snomed: '344001' },
  FOOT: { paired: true, snomed: '56459004' },
} as const satisfies Record<string, RegionInfo>;

export type BodyRegion = keyof typeof BODY_REGIONS;
export const BODY_REGION_CODES = Object.keys(BODY_REGIONS) as BodyRegion[];

export const FindingType = {
  PAIN: 'PAIN',
  WOUND: 'WOUND',
  FRACTURE: 'FRACTURE',
  RASH: 'RASH',
  SWELLING: 'SWELLING',
  BRUISE: 'BRUISE',
  BURN: 'BURN',
  NUMBNESS: 'NUMBNESS',
} as const;
export type FindingType = (typeof FindingType)[keyof typeof FindingType];

export const FindingSeverity = {
  MILD: 'MILD',
  MODERATE: 'MODERATE',
  SEVERE: 'SEVERE',
} as const;
export type FindingSeverity =
  (typeof FindingSeverity)[keyof typeof FindingSeverity];

// at most this many marks in one visit
export const MAX_FINDINGS_PER_VISIT = 50;
