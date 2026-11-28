// Phase 8.4 — what each lab test measures, with adult reference ranges.
// A panel (CBC, LIPID) has several parameters; a single test has one; a
// test without parameters (UA) is reported as text. A value below
// ref_low → LOW, above ref_high → HIGH (null = no limit on that side).
// Frozen with migration 1794900000000: later changes go in new migrations.

// [test code, name az, name ru]
export const LAB_TEST_NAMES: [string, string, string][] = [
  ['CBC', 'Ümumi qan analizi', 'Общий анализ крови'],
  ['HGB', 'Hemoqlobin', 'Гемоглобин'],
  ['GLU', 'Acqarına qan şəkəri', 'Глюкоза крови натощак'],
  [
    'HBA1C',
    'Qlikolizə olunmuş hemoqlobin (HbA1c)',
    'Гликированный гемоглобин (HbA1c)',
  ],
  ['LIPID', 'Lipid profili', 'Липидный профиль'],
  ['CREA', 'Kreatinin', 'Креатинин'],
  ['ALT', 'Alaninaminotransferaza (ALT)', 'Аланинаминотрансфераза (АЛТ)'],
  ['TSH', 'Tireotrop hormon (TSH)', 'Тиреотропный гормон (ТТГ)'],
  ['CRP', 'C-reaktiv zülal (CRP)', 'С-реактивный белок (СРБ)'],
  ['UA', 'Ümumi sidik analizi', 'Общий анализ мочи'],
];

// [test, parameter code, name en, name az, name ru, unit, low, high, decimals]
export type LabParameterSeed = [
  string,
  string,
  string,
  string,
  string,
  string,
  number | null,
  number | null,
  number,
];

// prettier-ignore
export const LAB_PARAMETERS: LabParameterSeed[] = [
  ['CBC', 'WBC', 'White blood cells', 'Leykositlər', 'Лейкоциты', '×10⁹/L', 4.5, 11.0, 1],
  ['CBC', 'RBC', 'Red blood cells', 'Eritrositlər', 'Эритроциты', '×10¹²/L', 4.0, 5.9, 2],
  ['CBC', 'HGB', 'Hemoglobin', 'Hemoqlobin', 'Гемоглобин', 'g/dL', 12.0, 17.5, 1],
  ['CBC', 'HCT', 'Hematocrit', 'Hematokrit', 'Гематокрит', '%', 36, 52, 1],
  ['CBC', 'PLT', 'Platelets', 'Trombositlər', 'Тромбоциты', '×10⁹/L', 150, 400, 0],
  ['HGB', 'HGB', 'Hemoglobin', 'Hemoqlobin', 'Гемоглобин', 'g/dL', 12.0, 17.5, 1],
  ['GLU', 'GLU', 'Glucose', 'Qlükoza', 'Глюкоза', 'mmol/L', 3.9, 5.6, 1],
  ['HBA1C', 'HBA1C', 'HbA1c', 'HbA1c', 'HbA1c', '%', null, 5.6, 1],
  ['LIPID', 'TCHOL', 'Total cholesterol', 'Ümumi xolesterin', 'Общий холестерин', 'mmol/L', null, 5.2, 2],
  ['LIPID', 'LDL', 'LDL cholesterol', 'LDL xolesterin', 'Холестерин ЛПНП', 'mmol/L', null, 3.0, 2],
  ['LIPID', 'HDL', 'HDL cholesterol', 'HDL xolesterin', 'Холестерин ЛПВП', 'mmol/L', 1.0, null, 2],
  ['LIPID', 'TG', 'Triglycerides', 'Triqliseridlər', 'Триглицериды', 'mmol/L', null, 1.7, 2],
  ['CREA', 'CREA', 'Creatinine', 'Kreatinin', 'Креатинин', 'µmol/L', 62, 115, 0],
  ['ALT', 'ALT', 'ALT', 'ALT', 'АЛТ', 'U/L', 7, 56, 0],
  ['TSH', 'TSH', 'TSH', 'TSH', 'ТТГ', 'mIU/L', 0.4, 4.0, 2],
  ['CRP', 'CRP', 'CRP', 'CRP', 'СРБ', 'mg/L', null, 5, 1],
];
