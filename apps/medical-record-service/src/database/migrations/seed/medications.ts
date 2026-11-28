// Phase 8.3 — the starting medication catalogue: commonly prescribed drugs
// in Azerbaijan, by international non-proprietary name (INN), with local
// names, well-known brands (the search finds "Augmentin" too), a therapeutic
// class (shown in the UI) and allergy groups (drugs that cross-react: an
// allergy to amoxicillin warns on every PENICILLIN). Defaults fill the
// prescription line when a doctor picks the drug — they can change them.
// Frozen with migration 1794800000000: later changes go in new migrations.

export type MedicationForm =
  | 'TABLET'
  | 'CAPSULE'
  | 'SYRUP'
  | 'SUSPENSION'
  | 'SOLUTION'
  | 'POWDER'
  | 'INJECTION'
  | 'DROPS'
  | 'EYE_DROPS'
  | 'NASAL_SPRAY'
  | 'INHALER'
  | 'NEBULIZER'
  | 'CREAM'
  | 'OINTMENT'
  | 'GEL'
  | 'SUPPOSITORY';

export const MEDICATION_FORMS: MedicationForm[] = [
  'TABLET',
  'CAPSULE',
  'SYRUP',
  'SUSPENSION',
  'SOLUTION',
  'POWDER',
  'INJECTION',
  'DROPS',
  'EYE_DROPS',
  'NASAL_SPRAY',
  'INHALER',
  'NEBULIZER',
  'CREAM',
  'OINTMENT',
  'GEL',
  'SUPPOSITORY',
];

type Route = 'ORAL' | 'IV' | 'IM' | 'SC' | 'TOPICAL' | 'INHALATION' | 'OTHER';

// [name (INN), az, ru, brands, class, allergy groups, form, dosage, route,
//  times a day (null = as needed / once), days (null = as needed)]
export type MedicationSeed = [
  string,
  string,
  string,
  string[],
  string,
  string[],
  MedicationForm,
  string | null,
  Route,
  number | null,
  number | null,
];

const PEN = ['PENICILLIN'];
const CEPH = ['CEPHALOSPORIN'];
const MAC = ['MACROLIDE'];
const FQ = ['FLUOROQUINOLONE'];
const NSAID = ['NSAID'];
const ACE = ['ACE_INHIBITOR'];
const SULFA = ['SULFONAMIDE'];

// prettier-ignore
export const MEDICATIONS: MedicationSeed[] = [
  // Antibiotics
  ['Amoxicillin', 'Amoksisillin', 'Амоксициллин', ['Flemoxin Solutab', 'Ospamox', 'Amoxil'], 'ANTIBIOTIC', PEN, 'CAPSULE', '500 mg', 'ORAL', 3, 7],
  ['Amoxicillin + clavulanic acid', 'Amoksisillin + klavulan turşusu', 'Амоксициллин + клавулановая кислота', ['Augmentin', 'Amoksiklav', 'Flemoklav Solutab'], 'ANTIBIOTIC', PEN, 'TABLET', '875/125 mg', 'ORAL', 2, 7],
  ['Ampicillin', 'Ampisillin', 'Ампициллин', [], 'ANTIBIOTIC', PEN, 'INJECTION', '1 g', 'IM', 4, 7],
  ['Benzathine benzylpenicillin', 'Benzatin benzilpenisillin', 'Бензатина бензилпенициллин', ['Bicillin', 'Extencillin', 'Retarpen'], 'ANTIBIOTIC', PEN, 'INJECTION', '2.4 mln IU', 'IM', null, 1],
  ['Phenoxymethylpenicillin', 'Fenoksimetilpenisillin', 'Феноксиметилпенициллин', ['Ospen'], 'ANTIBIOTIC', PEN, 'TABLET', '500 mg', 'ORAL', 3, 10],
  ['Cefuroxime', 'Sefuroksim', 'Цефуроксим', ['Zinnat', 'Aksef'], 'ANTIBIOTIC', CEPH, 'TABLET', '500 mg', 'ORAL', 2, 7],
  ['Ceftriaxone', 'Seftriakson', 'Цефтриаксон', ['Rocephin', 'Lendacin'], 'ANTIBIOTIC', CEPH, 'INJECTION', '1 g', 'IM', 1, 7],
  ['Cefixime', 'Sefiksim', 'Цефиксим', ['Suprax'], 'ANTIBIOTIC', CEPH, 'CAPSULE', '400 mg', 'ORAL', 1, 7],
  ['Cefazolin', 'Sefazolin', 'Цефазолин', [], 'ANTIBIOTIC', CEPH, 'INJECTION', '1 g', 'IM', 3, 7],
  ['Cefalexin', 'Sefaleksin', 'Цефалексин', [], 'ANTIBIOTIC', CEPH, 'CAPSULE', '500 mg', 'ORAL', 4, 7],
  ['Cefotaxime', 'Sefotaksim', 'Цефотаксим', ['Claforan'], 'ANTIBIOTIC', CEPH, 'INJECTION', '1 g', 'IM', 2, 7],
  ['Azithromycin', 'Azitromisin', 'Азитромицин', ['Sumamed', 'Azitrox', 'Zithromax'], 'ANTIBIOTIC', MAC, 'TABLET', '500 mg', 'ORAL', 1, 3],
  ['Clarithromycin', 'Klaritromisin', 'Кларитромицин', ['Klacid', 'Fromilid'], 'ANTIBIOTIC', MAC, 'TABLET', '500 mg', 'ORAL', 2, 7],
  ['Erythromycin', 'Eritromisin', 'Эритромицин', [], 'ANTIBIOTIC', MAC, 'TABLET', '500 mg', 'ORAL', 4, 7],
  ['Ciprofloxacin', 'Siprofloksasin', 'Ципрофлоксацин', ['Ciprobay', 'Tsifran', 'Ciprinol'], 'ANTIBIOTIC', FQ, 'TABLET', '500 mg', 'ORAL', 2, 7],
  ['Levofloxacin', 'Levofloksasin', 'Левофлоксацин', ['Tavanic', 'Glevo'], 'ANTIBIOTIC', FQ, 'TABLET', '500 mg', 'ORAL', 1, 7],
  ['Moxifloxacin', 'Moksifloksasin', 'Моксифлоксацин', ['Avelox'], 'ANTIBIOTIC', FQ, 'TABLET', '400 mg', 'ORAL', 1, 7],
  ['Ofloxacin', 'Ofloksasin', 'Офлоксацин', ['Zanocin'], 'ANTIBIOTIC', FQ, 'TABLET', '200 mg', 'ORAL', 2, 7],
  ['Ofloxacin', 'Ofloksasin', 'Офлоксацин', ['Floxal'], 'ANTIBIOTIC', FQ, 'EYE_DROPS', '0.3%', 'TOPICAL', 4, 7],
  ['Doxycycline', 'Doksisiklin', 'Доксициклин', ['Unidox Solutab', 'Vibramycin'], 'ANTIBIOTIC', ['TETRACYCLINE'], 'CAPSULE', '100 mg', 'ORAL', 2, 7],
  ['Sulfamethoxazole + trimethoprim', 'Sulfametoksazol + trimetoprim', 'Сульфаметоксазол + триметоприм', ['Biseptol', 'Bactrim'], 'ANTIBIOTIC', SULFA, 'TABLET', '960 mg', 'ORAL', 2, 7],
  ['Gentamicin', 'Gentamisin', 'Гентамицин', [], 'ANTIBIOTIC', ['AMINOGLYCOSIDE'], 'INJECTION', '80 mg', 'IM', 2, 7],
  ['Amikacin', 'Amikasin', 'Амикацин', [], 'ANTIBIOTIC', ['AMINOGLYCOSIDE'], 'INJECTION', '500 mg', 'IM', 2, 7],
  ['Tobramycin', 'Tobramisin', 'Тобрамицин', ['Tobrex'], 'ANTIBIOTIC', ['AMINOGLYCOSIDE'], 'EYE_DROPS', '0.3%', 'TOPICAL', 4, 7],
  ['Metronidazole', 'Metronidazol', 'Метронидазол', ['Trichopolum', 'Flagyl', 'Metrogyl'], 'ANTIBIOTIC', ['NITROIMIDAZOLE'], 'TABLET', '500 mg', 'ORAL', 3, 7],
  ['Nitrofurantoin', 'Nitrofurantoin', 'Нитрофурантоин', ['Furadonin'], 'ANTIBIOTIC', ['NITROFURAN'], 'TABLET', '100 mg', 'ORAL', 2, 5],
  ['Furazidin', 'Furazidin', 'Фуразидин', ['Furagin', 'Furamag'], 'ANTIBIOTIC', ['NITROFURAN'], 'CAPSULE', '100 mg', 'ORAL', 3, 7],
  ['Nifuroxazide', 'Nifuroksazid', 'Нифуроксазид', ['Enterofuryl', 'Ercefuryl'], 'ANTIBIOTIC', ['NITROFURAN'], 'CAPSULE', '200 mg', 'ORAL', 4, 5],
  ['Clindamycin', 'Klindamisin', 'Клиндамицин', ['Dalacin C'], 'ANTIBIOTIC', ['LINCOSAMIDE'], 'CAPSULE', '300 mg', 'ORAL', 3, 7],
  ['Fosfomycin', 'Fosfomisin', 'Фосфомицин', ['Monural'], 'ANTIBIOTIC', [], 'POWDER', '3 g', 'ORAL', 1, 1],
  ['Rifaximin', 'Rifaksimin', 'Рифаксимин', ['Alfa Normix'], 'ANTIBIOTIC', [], 'TABLET', '200 mg', 'ORAL', 3, 7],
  ['Mupirocin', 'Mupirosin', 'Мупироцин', ['Bactroban'], 'ANTIBIOTIC', [], 'OINTMENT', '2%', 'TOPICAL', 3, 7],
  ['Fusidic acid', 'Fusid turşusu', 'Фузидовая кислота', ['Fucidin'], 'ANTIBIOTIC', [], 'CREAM', '2%', 'TOPICAL', 3, 7],

  // Antifungal, antiviral, anthelmintic
  ['Fluconazole', 'Flukonazol', 'Флуконазол', ['Diflucan', 'Flucostat'], 'ANTIFUNGAL', ['AZOLE_ANTIFUNGAL'], 'CAPSULE', '150 mg', 'ORAL', 1, 1],
  ['Clotrimazole', 'Klotrimazol', 'Клотримазол', ['Candid', 'Canesten'], 'ANTIFUNGAL', ['AZOLE_ANTIFUNGAL'], 'CREAM', '1%', 'TOPICAL', 2, 14],
  ['Nystatin', 'Nistatin', 'Нистатин', [], 'ANTIFUNGAL', [], 'TABLET', '500 000 IU', 'ORAL', 4, 10],
  ['Terbinafine', 'Terbinafin', 'Тербинафин', ['Lamisil', 'Exifin'], 'ANTIFUNGAL', [], 'TABLET', '250 mg', 'ORAL', 1, 14],
  ['Acyclovir', 'Asiklovir', 'Ацикловир', ['Zovirax', 'Virolex'], 'ANTIVIRAL', [], 'TABLET', '400 mg', 'ORAL', 3, 7],
  ['Valacyclovir', 'Valasiklovir', 'Валацикловир', ['Valtrex'], 'ANTIVIRAL', [], 'TABLET', '500 mg', 'ORAL', 2, 5],
  ['Oseltamivir', 'Oseltamivir', 'Осельтамивир', ['Tamiflu'], 'ANTIVIRAL', [], 'CAPSULE', '75 mg', 'ORAL', 2, 5],
  ['Albendazole', 'Albendazol', 'Альбендазол', ['Nemozol', 'Vormil'], 'ANTHELMINTIC', [], 'TABLET', '400 mg', 'ORAL', 1, 1],
  ['Mebendazole', 'Mebendazol', 'Мебендазол', ['Vermox'], 'ANTHELMINTIC', [], 'TABLET', '100 mg', 'ORAL', 2, 3],

  // Pain and fever
  ['Paracetamol', 'Parasetamol', 'Парацетамол', ['Panadol', 'Efferalgan', 'Calpol'], 'ANALGESIC', [], 'TABLET', '500 mg', 'ORAL', 3, 3],
  ['Paracetamol', 'Parasetamol', 'Парацетамол', ['Panadol Baby', 'Calpol'], 'ANALGESIC', [], 'SUSPENSION', '120 mg/5 ml', 'ORAL', 3, 3],
  ['Ibuprofen', 'İbuprofen', 'Ибупрофен', ['Nurofen', 'MIG', 'Brufen'], 'NSAID', NSAID, 'TABLET', '400 mg', 'ORAL', 3, 5],
  ['Ibuprofen', 'İbuprofen', 'Ибупрофен', ['Nurofen for Children'], 'NSAID', NSAID, 'SUSPENSION', '100 mg/5 ml', 'ORAL', 3, 3],
  ['Diclofenac', 'Diklofenak', 'Диклофенак', ['Voltaren', 'Ortofen', 'Naklofen'], 'NSAID', NSAID, 'TABLET', '50 mg', 'ORAL', 3, 5],
  ['Diclofenac', 'Diklofenak', 'Диклофенак', ['Voltaren', 'Naklofen'], 'NSAID', NSAID, 'INJECTION', '75 mg', 'IM', 1, 3],
  ['Diclofenac', 'Diklofenak', 'Диклофенак', ['Voltaren Emulgel'], 'NSAID', NSAID, 'GEL', '1%', 'TOPICAL', 3, 7],
  ['Ketorolac', 'Ketorolak', 'Кеторолак', ['Ketanov', 'Ketorol'], 'NSAID', NSAID, 'TABLET', '10 mg', 'ORAL', 3, 5],
  ['Ketorolac', 'Ketorolak', 'Кеторолак', ['Ketanov', 'Ketorol'], 'NSAID', NSAID, 'INJECTION', '30 mg', 'IM', 2, 2],
  ['Meloxicam', 'Meloksikam', 'Мелоксикам', ['Movalis', 'Melbek'], 'NSAID', NSAID, 'TABLET', '15 mg', 'ORAL', 1, 7],
  ['Nimesulide', 'Nimesulid', 'Нимесулид', ['Nimesil', 'Nise'], 'NSAID', NSAID, 'POWDER', '100 mg', 'ORAL', 2, 5],
  ['Naproxen', 'Naproksen', 'Напроксен', ['Nalgesin'], 'NSAID', NSAID, 'TABLET', '500 mg', 'ORAL', 2, 5],
  ['Ketoprofen', 'Ketoprofen', 'Кетопрофен', ['Ketonal', 'Flamax'], 'NSAID', NSAID, 'CAPSULE', '50 mg', 'ORAL', 3, 5],
  ['Dexketoprofen', 'Deksketoprofen', 'Декскетопрофен', ['Dexalgin'], 'NSAID', NSAID, 'TABLET', '25 mg', 'ORAL', 3, 3],
  // Celecoxib carries a sulfonamide group — its label forbids it in sulfonamide allergy
  ['Celecoxib', 'Selekoksib', 'Целекоксиб', ['Celebrex'], 'NSAID', ['NSAID', 'SULFONAMIDE'], 'CAPSULE', '200 mg', 'ORAL', 1, 7],
  ['Acetylsalicylic acid', 'Asetilsalisil turşusu', 'Ацетилсалициловая кислота', ['Aspirin', 'Aspirin Cardio', 'Cardiomagnyl', 'ThromboASS'], 'ANTIPLATELET', NSAID, 'TABLET', '100 mg', 'ORAL', 1, 30],
  ['Metamizole sodium', 'Metamizol natrium', 'Метамизол натрия', ['Analgin', 'Baralgin'], 'ANALGESIC', ['PYRAZOLONE'], 'TABLET', '500 mg', 'ORAL', 3, 3],
  ['Metamizole sodium', 'Metamizol natrium', 'Метамизол натрия', ['Analgin', 'Baralgin'], 'ANALGESIC', ['PYRAZOLONE'], 'INJECTION', '1 g', 'IM', 2, 3],
  ['Tramadol', 'Tramadol', 'Трамадол', ['Tramal'], 'OPIOID', ['OPIOID'], 'CAPSULE', '50 mg', 'ORAL', 3, 5],
  ['Morphine', 'Morfin', 'Морфин', [], 'OPIOID', ['OPIOID'], 'INJECTION', '10 mg', 'SC', 4, 3],

  // Heart and vessels
  ['Enalapril', 'Enalapril', 'Эналаприл', ['Enap', 'Renitec', 'Berlipril'], 'ACE_INHIBITOR', ACE, 'TABLET', '10 mg', 'ORAL', 2, 30],
  ['Lisinopril', 'Lizinopril', 'Лизиноприл', ['Diroton', 'Lisinoton'], 'ACE_INHIBITOR', ACE, 'TABLET', '10 mg', 'ORAL', 1, 30],
  ['Perindopril', 'Perindopril', 'Периндоприл', ['Prestarium', 'Perineva'], 'ACE_INHIBITOR', ACE, 'TABLET', '5 mg', 'ORAL', 1, 30],
  ['Ramipril', 'Ramipril', 'Рамиприл', ['Tritace', 'Amprilan'], 'ACE_INHIBITOR', ACE, 'TABLET', '5 mg', 'ORAL', 1, 30],
  ['Captopril', 'Kaptopril', 'Каптоприл', ['Capoten'], 'ACE_INHIBITOR', ACE, 'TABLET', '25 mg', 'ORAL', 2, 30],
  ['Losartan', 'Lozartan', 'Лозартан', ['Lorista', 'Cozaar', 'Lozap'], 'ARB', [], 'TABLET', '50 mg', 'ORAL', 1, 30],
  ['Valsartan', 'Valsartan', 'Валсартан', ['Diovan', 'Valz'], 'ARB', [], 'TABLET', '80 mg', 'ORAL', 1, 30],
  ['Candesartan', 'Kandesartan', 'Кандесартан', ['Atacand'], 'ARB', [], 'TABLET', '8 mg', 'ORAL', 1, 30],
  ['Telmisartan', 'Telmisartan', 'Телмисартан', ['Micardis'], 'ARB', [], 'TABLET', '40 mg', 'ORAL', 1, 30],
  ['Bisoprolol', 'Bisoprolol', 'Бисопролол', ['Concor', 'Bisogamma'], 'BETA_BLOCKER', [], 'TABLET', '5 mg', 'ORAL', 1, 30],
  ['Metoprolol', 'Metoprolol', 'Метопролол', ['Egilok', 'Betaloc ZOK'], 'BETA_BLOCKER', [], 'TABLET', '50 mg', 'ORAL', 2, 30],
  ['Nebivolol', 'Nebivolol', 'Небиволол', ['Nebilet'], 'BETA_BLOCKER', [], 'TABLET', '5 mg', 'ORAL', 1, 30],
  ['Carvedilol', 'Karvedilol', 'Карведилол', ['Dilatrend', 'Coriol'], 'BETA_BLOCKER', [], 'TABLET', '6.25 mg', 'ORAL', 2, 30],
  ['Propranolol', 'Propranolol', 'Пропранолол', ['Anaprilin', 'Obsidan'], 'BETA_BLOCKER', [], 'TABLET', '40 mg', 'ORAL', 2, 30],
  ['Amlodipine', 'Amlodipin', 'Амлодипин', ['Norvasc', 'Normodipin', 'Tenox'], 'CALCIUM_CHANNEL_BLOCKER', [], 'TABLET', '5 mg', 'ORAL', 1, 30],
  ['Nifedipine', 'Nifedipin', 'Нифедипин', ['Corinfar', 'Cordaflex'], 'CALCIUM_CHANNEL_BLOCKER', [], 'TABLET', '20 mg', 'ORAL', 2, 30],
  ['Verapamil', 'Verapamil', 'Верапамил', ['Isoptin'], 'CALCIUM_CHANNEL_BLOCKER', [], 'TABLET', '80 mg', 'ORAL', 3, 30],
  ['Hydrochlorothiazide', 'Hidroxlortiazid', 'Гидрохлоротиазид', ['Hypothiazid'], 'DIURETIC', [], 'TABLET', '25 mg', 'ORAL', 1, 30],
  ['Indapamide', 'İndapamid', 'Индапамид', ['Arifon retard', 'Ravel SR'], 'DIURETIC', [], 'TABLET', '1.5 mg', 'ORAL', 1, 30],
  ['Furosemide', 'Furosemid', 'Фуросемид', ['Lasix'], 'DIURETIC', [], 'TABLET', '40 mg', 'ORAL', 1, 7],
  ['Torasemide', 'Torasemid', 'Торасемид', ['Diuver', 'Trigrim'], 'DIURETIC', [], 'TABLET', '10 mg', 'ORAL', 1, 30],
  ['Spironolactone', 'Spironolakton', 'Спиронолактон', ['Veroshpiron', 'Aldactone'], 'DIURETIC', [], 'TABLET', '25 mg', 'ORAL', 1, 30],
  ['Moxonidine', 'Moksonidin', 'Моксонидин', ['Physiotens'], 'ANTIHYPERTENSIVE', [], 'TABLET', '0.4 mg', 'ORAL', 1, 30],
  ['Atorvastatin', 'Atorvastatin', 'Аторвастатин', ['Lipitor', 'Atoris', 'Torvacard'], 'STATIN', ['STATIN'], 'TABLET', '20 mg', 'ORAL', 1, 30],
  ['Rosuvastatin', 'Rozuvastatin', 'Розувастатин', ['Crestor', 'Mertenil', 'Roxera'], 'STATIN', ['STATIN'], 'TABLET', '10 mg', 'ORAL', 1, 30],
  ['Simvastatin', 'Simvastatin', 'Симвастатин', ['Zocor', 'Vasilip'], 'STATIN', ['STATIN'], 'TABLET', '20 mg', 'ORAL', 1, 30],
  ['Clopidogrel', 'Klopidoqrel', 'Клопидогрел', ['Plavix', 'Zilt'], 'ANTIPLATELET', [], 'TABLET', '75 mg', 'ORAL', 1, 30],
  ['Warfarin', 'Varfarin', 'Варфарин', [], 'ANTICOAGULANT', [], 'TABLET', '2.5 mg', 'ORAL', 1, 30],
  ['Rivaroxaban', 'Rivaroksaban', 'Ривароксабан', ['Xarelto'], 'ANTICOAGULANT', [], 'TABLET', '20 mg', 'ORAL', 1, 30],
  ['Apixaban', 'Apiksaban', 'Апиксабан', ['Eliquis'], 'ANTICOAGULANT', [], 'TABLET', '5 mg', 'ORAL', 2, 30],
  ['Enoxaparin', 'Enoksaparin', 'Эноксапарин', ['Clexane'], 'ANTICOAGULANT', ['HEPARIN'], 'INJECTION', '40 mg', 'SC', 1, 10],
  ['Heparin', 'Heparin', 'Гепарин', [], 'ANTICOAGULANT', ['HEPARIN'], 'INJECTION', '5000 IU', 'SC', 2, 7],
  ['Nitroglycerin', 'Nitroqliserin', 'Нитроглицерин', ['Nitromint'], 'ANTIANGINAL', [], 'TABLET', '0.5 mg', 'ORAL', null, null],
  ['Isosorbide mononitrate', 'İzosorbid mononitrat', 'Изосорбида мононитрат', ['Monocinque', 'Efox long'], 'ANTIANGINAL', [], 'TABLET', '40 mg', 'ORAL', 1, 30],
  ['Trimetazidine', 'Trimetazidin', 'Триметазидин', ['Preductal MR'], 'ANTIANGINAL', [], 'TABLET', '35 mg', 'ORAL', 2, 30],
  ['Amiodarone', 'Amiodaron', 'Амиодарон', ['Cordarone'], 'ANTIARRHYTHMIC', ['IODINE'], 'TABLET', '200 mg', 'ORAL', 1, 30],
  ['Digoxin', 'Diqoksin', 'Дигоксин', [], 'ANTIARRHYTHMIC', [], 'TABLET', '0.25 mg', 'ORAL', 1, 30],

  // Diabetes and thyroid (sulfonylureas: the labels forbid them in sulfonamide allergy)
  ['Metformin', 'Metformin', 'Метформин', ['Glucophage', 'Siofor'], 'ANTIDIABETIC', [], 'TABLET', '850 mg', 'ORAL', 2, 30],
  ['Gliclazide', 'Qliklazid', 'Гликлазид', ['Diabeton MR'], 'ANTIDIABETIC', SULFA, 'TABLET', '60 mg', 'ORAL', 1, 30],
  ['Glimepiride', 'Qlimepirid', 'Глимепирид', ['Amaryl'], 'ANTIDIABETIC', SULFA, 'TABLET', '2 mg', 'ORAL', 1, 30],
  ['Sitagliptin', 'Sitaqliptin', 'Ситаглиптин', ['Januvia'], 'ANTIDIABETIC', [], 'TABLET', '100 mg', 'ORAL', 1, 30],
  ['Empagliflozin', 'Empaqliflozin', 'Эмпаглифлозин', ['Jardiance'], 'ANTIDIABETIC', [], 'TABLET', '10 mg', 'ORAL', 1, 30],
  ['Insulin glargine', 'İnsulin qlarqin', 'Инсулин гларгин', ['Lantus', 'Toujeo'], 'INSULIN', [], 'INJECTION', '10 IU', 'SC', 1, 30],
  ['Insulin aspart', 'İnsulin aspart', 'Инсулин аспарт', ['NovoRapid'], 'INSULIN', [], 'INJECTION', '4 IU', 'SC', 3, 30],
  ['Levothyroxine', 'Levotiroksin', 'Левотироксин', ['L-Thyroxin', 'Euthyrox'], 'THYROID', [], 'TABLET', '50 mcg', 'ORAL', 1, 30],
  ['Thiamazole', 'Tiamazol', 'Тиамазол', ['Tyrosol', 'Mercazolil'], 'THYROID', [], 'TABLET', '10 mg', 'ORAL', 1, 30],

  // Stomach and bowel
  ['Omeprazole', 'Omeprazol', 'Омепразол', ['Omez', 'Losec', 'Ultop'], 'PPI', [], 'CAPSULE', '20 mg', 'ORAL', 1, 14],
  ['Pantoprazole', 'Pantoprazol', 'Пантопразол', ['Controloc', 'Nolpaza'], 'PPI', [], 'TABLET', '40 mg', 'ORAL', 1, 14],
  ['Esomeprazole', 'Esomeprazol', 'Эзомепразол', ['Nexium', 'Emanera'], 'PPI', [], 'TABLET', '40 mg', 'ORAL', 1, 14],
  ['Lansoprazole', 'Lansoprazol', 'Лансопразол', ['Lanzap'], 'PPI', [], 'CAPSULE', '30 mg', 'ORAL', 1, 14],
  ['Rabeprazole', 'Rabeprazol', 'Рабепразол', ['Pariet'], 'PPI', [], 'TABLET', '20 mg', 'ORAL', 1, 14],
  ['Famotidine', 'Famotidin', 'Фамотидин', ['Quamatel'], 'H2_BLOCKER', [], 'TABLET', '20 mg', 'ORAL', 2, 14],
  ['Aluminium hydroxide + magnesium hydroxide', 'Alüminium hidroksid + maqnezium hidroksid', 'Алюминия гидроксид + магния гидроксид', ['Almagel', 'Maalox'], 'ANTACID', [], 'SUSPENSION', '15 ml', 'ORAL', 3, 14],
  ['Sodium alginate + sodium bicarbonate + calcium carbonate', 'Natrium alginat + natrium bikarbonat + kalsium karbonat', 'Натрия альгинат + натрия гидрокарбонат + кальция карбонат', ['Gaviscon'], 'ANTACID', [], 'SUSPENSION', '10 ml', 'ORAL', 3, 14],
  ['Domperidone', 'Domperidon', 'Домперидон', ['Motilium', 'Motilak'], 'ANTIEMETIC', [], 'TABLET', '10 mg', 'ORAL', 3, 7],
  ['Metoclopramide', 'Metoklopramid', 'Метоклопрамид', ['Cerucal'], 'ANTIEMETIC', [], 'TABLET', '10 mg', 'ORAL', 3, 5],
  ['Metoclopramide', 'Metoklopramid', 'Метоклопрамид', ['Cerucal'], 'ANTIEMETIC', [], 'INJECTION', '10 mg', 'IM', 2, 3],
  ['Ondansetron', 'Ondansetron', 'Ондансетрон', ['Zofran', 'Latran'], 'ANTIEMETIC', [], 'TABLET', '8 mg', 'ORAL', 2, 3],
  ['Drotaverine', 'Drotaverin', 'Дротаверин', ['No-Spa', 'Spasmol'], 'ANTISPASMODIC', [], 'TABLET', '40 mg', 'ORAL', 3, 5],
  ['Drotaverine', 'Drotaverin', 'Дротаверин', ['No-Spa'], 'ANTISPASMODIC', [], 'INJECTION', '40 mg', 'IM', 2, 3],
  ['Hyoscine butylbromide', 'Hiossin butilbromid', 'Гиосцина бутилбромид', ['Buscopan'], 'ANTISPASMODIC', [], 'TABLET', '10 mg', 'ORAL', 3, 5],
  ['Mebeverine', 'Mebeverin', 'Мебеверин', ['Duspatalin'], 'ANTISPASMODIC', [], 'CAPSULE', '200 mg', 'ORAL', 2, 30],
  ['Trimebutine', 'Trimebutin', 'Тримебутин', ['Trimedat'], 'ANTISPASMODIC', [], 'TABLET', '200 mg', 'ORAL', 3, 30],
  ['Lactulose', 'Laktuloza', 'Лактулоза', ['Duphalac', 'Normase'], 'LAXATIVE', [], 'SYRUP', '15 ml', 'ORAL', 1, 14],
  ['Bisacodyl', 'Bisakodil', 'Бисакодил', ['Dulcolax'], 'LAXATIVE', [], 'TABLET', '5 mg', 'ORAL', 1, 3],
  ['Macrogol', 'Makroqol', 'Макрогол', ['Forlax', 'Fortrans'], 'LAXATIVE', [], 'POWDER', '10 g', 'ORAL', 1, 7],
  ['Loperamide', 'Loperamid', 'Лоперамид', ['Imodium'], 'ANTIDIARRHEAL', [], 'CAPSULE', '2 mg', 'ORAL', null, 2],
  ['Diosmectite', 'Diosmektit', 'Диосмектит', ['Smecta', 'Neosmectin'], 'ANTIDIARRHEAL', [], 'POWDER', '3 g', 'ORAL', 3, 3],
  ['Oral rehydration salts', 'Oral rehidratasiya duzları', 'Соли для пероральной регидратации', ['Regidron'], 'ANTIDIARRHEAL', [], 'POWDER', '18.9 g', 'ORAL', null, 3],
  ['Pancreatin', 'Pankreatin', 'Панкреатин', ['Creon', 'Mezim forte', 'Pangrol'], 'DIGESTIVE', [], 'CAPSULE', '25 000 IU', 'ORAL', 3, 14],
  ['Simethicone', 'Simetikon', 'Симетикон', ['Espumisan'], 'DIGESTIVE', [], 'CAPSULE', '40 mg', 'ORAL', 3, 7],
  ['Ursodeoxycholic acid', 'Ursodezoksixol turşusu', 'Урсодезоксихолевая кислота', ['Ursofalk', 'Ursosan'], 'DIGESTIVE', [], 'CAPSULE', '250 mg', 'ORAL', 2, 30],
  ['Saccharomyces boulardii', 'Saccharomyces boulardii', 'Сахаромицеты буларди', ['Enterol'], 'PROBIOTIC', [], 'CAPSULE', '250 mg', 'ORAL', 2, 7],

  // Allergy, airways
  ['Cetirizine', 'Setirizin', 'Цетиризин', ['Zyrtec', 'Zodak', 'Cetrin'], 'ANTIHISTAMINE', [], 'TABLET', '10 mg', 'ORAL', 1, 10],
  ['Levocetirizine', 'Levosetirizin', 'Левоцетиризин', ['Xyzal', 'Suprastinex'], 'ANTIHISTAMINE', [], 'TABLET', '5 mg', 'ORAL', 1, 10],
  ['Loratadine', 'Loratadin', 'Лоратадин', ['Claritin', 'Lorano'], 'ANTIHISTAMINE', [], 'TABLET', '10 mg', 'ORAL', 1, 10],
  ['Desloratadine', 'Desloratadin', 'Дезлоратадин', ['Aerius', 'Erius'], 'ANTIHISTAMINE', [], 'TABLET', '5 mg', 'ORAL', 1, 10],
  ['Fexofenadine', 'Feksofenadin', 'Фексофенадин', ['Telfast', 'Allegra'], 'ANTIHISTAMINE', [], 'TABLET', '180 mg', 'ORAL', 1, 10],
  ['Chloropyramine', 'Xloropiramin', 'Хлоропирамин', ['Suprastin'], 'ANTIHISTAMINE', [], 'TABLET', '25 mg', 'ORAL', 3, 7],
  ['Chloropyramine', 'Xloropiramin', 'Хлоропирамин', ['Suprastin'], 'ANTIHISTAMINE', [], 'INJECTION', '20 mg', 'IM', 1, 3],
  ['Clemastine', 'Klemastin', 'Клемастин', ['Tavegil'], 'ANTIHISTAMINE', [], 'TABLET', '1 mg', 'ORAL', 2, 7],
  ['Prednisolone', 'Prednizolon', 'Преднизолон', [], 'CORTICOSTEROID', [], 'TABLET', '5 mg', 'ORAL', 1, 7],
  ['Prednisolone', 'Prednizolon', 'Преднизолон', [], 'CORTICOSTEROID', [], 'INJECTION', '30 mg', 'IV', 1, 3],
  ['Methylprednisolone', 'Metilprednizolon', 'Метилпреднизолон', ['Medrol', 'Solu-Medrol'], 'CORTICOSTEROID', [], 'TABLET', '4 mg', 'ORAL', 1, 7],
  ['Dexamethasone', 'Deksametazon', 'Дексаметазон', [], 'CORTICOSTEROID', [], 'INJECTION', '4 mg', 'IM', 1, 3],
  ['Hydrocortisone', 'Hidrokortizon', 'Гидрокортизон', [], 'CORTICOSTEROID', [], 'OINTMENT', '1%', 'TOPICAL', 2, 7],
  ['Mometasone', 'Mometazon', 'Мометазон', ['Nasonex'], 'CORTICOSTEROID', [], 'NASAL_SPRAY', '100 mcg', 'TOPICAL', 1, 30],
  ['Mometasone', 'Mometazon', 'Мометазон', ['Elocom'], 'CORTICOSTEROID', [], 'CREAM', '0.1%', 'TOPICAL', 1, 7],
  ['Budesonide', 'Budesonid', 'Будесонид', ['Pulmicort', 'Benacort'], 'CORTICOSTEROID', [], 'NEBULIZER', '0.5 mg', 'INHALATION', 2, 7],
  ['Fluticasone + salmeterol', 'Flutikazon + salmeterol', 'Флутиказон + салметерол', ['Seretide'], 'ANTIASTHMATIC', [], 'INHALER', '25/250 mcg', 'INHALATION', 2, 30],
  ['Budesonide + formoterol', 'Budesonid + formoterol', 'Будесонид + формотерол', ['Symbicort'], 'ANTIASTHMATIC', [], 'INHALER', '160/4.5 mcg', 'INHALATION', 2, 30],
  ['Montelukast', 'Montelukast', 'Монтелукаст', ['Singulair', 'Montelar'], 'ANTIASTHMATIC', [], 'TABLET', '10 mg', 'ORAL', 1, 30],
  ['Salbutamol', 'Salbutamol', 'Сальбутамол', ['Ventolin'], 'BRONCHODILATOR', [], 'INHALER', '100 mcg', 'INHALATION', null, null],
  ['Ipratropium bromide + fenoterol', 'İpratropium bromid + fenoterol', 'Ипратропия бромид + фенотерол', ['Berodual'], 'BRONCHODILATOR', [], 'NEBULIZER', '1 ml', 'INHALATION', 3, 7],
  ['Ambroxol', 'Ambroksol', 'Амброксол', ['Lazolvan', 'Ambrobene', 'Flavamed'], 'MUCOLYTIC', [], 'TABLET', '30 mg', 'ORAL', 3, 7],
  ['Ambroxol', 'Ambroksol', 'Амброксол', ['Lazolvan', 'Ambrobene'], 'MUCOLYTIC', [], 'SYRUP', '15 mg/5 ml', 'ORAL', 3, 7],
  ['Acetylcysteine', 'Asetilsistein', 'Ацетилцистеин', ['ACC', 'Fluimucil'], 'MUCOLYTIC', [], 'TABLET', '600 mg', 'ORAL', 1, 7],
  ['Carbocisteine', 'Karbosistein', 'Карбоцистеин', ['Fluditec'], 'MUCOLYTIC', [], 'SYRUP', '750 mg', 'ORAL', 3, 7],
  ['Bromhexine', 'Bromheksin', 'Бромгексин', ['Bisolvon'], 'MUCOLYTIC', [], 'TABLET', '8 mg', 'ORAL', 3, 7],
  ['Butamirate', 'Butamirat', 'Бутамират', ['Sinecod'], 'ANTITUSSIVE', [], 'SYRUP', '15 ml', 'ORAL', 3, 5],
  ['Xylometazoline', 'Ksilometazolin', 'Ксилометазолин', ['Otrivin', 'Galazolin', 'Xylo-Mepha'], 'DECONGESTANT', [], 'NASAL_SPRAY', '0.1%', 'TOPICAL', 3, 5],
  ['Oxymetazoline', 'Oksimetazolin', 'Оксиметазолин', ['Nazivin', 'Afrin'], 'DECONGESTANT', [], 'NASAL_SPRAY', '0.05%', 'TOPICAL', 2, 5],

  // Nervous system
  ['Diazepam', 'Diazepam', 'Диазепам', ['Relanium', 'Sibazon', 'Valium'], 'BENZODIAZEPINE', [], 'TABLET', '5 mg', 'ORAL', 2, 7],
  ['Alprazolam', 'Alprazolam', 'Алпразолам', ['Xanax'], 'BENZODIAZEPINE', [], 'TABLET', '0.25 mg', 'ORAL', 2, 14],
  ['Sertraline', 'Sertralin', 'Сертралин', ['Zoloft', 'Stimuloton'], 'ANTIDEPRESSANT', [], 'TABLET', '50 mg', 'ORAL', 1, 30],
  ['Escitalopram', 'Essitalopram', 'Эсциталопрам', ['Cipralex', 'Lexapro'], 'ANTIDEPRESSANT', [], 'TABLET', '10 mg', 'ORAL', 1, 30],
  ['Fluoxetine', 'Fluoksetin', 'Флуоксетин', ['Prozac'], 'ANTIDEPRESSANT', [], 'CAPSULE', '20 mg', 'ORAL', 1, 30],
  ['Amitriptyline', 'Amitriptilin', 'Амитриптилин', [], 'ANTIDEPRESSANT', [], 'TABLET', '25 mg', 'ORAL', 1, 30],
  ['Carbamazepine', 'Karbamazepin', 'Карбамазепин', ['Finlepsin', 'Tegretol'], 'ANTICONVULSANT', ['AROMATIC_ANTICONVULSANT'], 'TABLET', '200 mg', 'ORAL', 2, 30],
  ['Lamotrigine', 'Lamotrigin', 'Ламотриджин', ['Lamictal'], 'ANTICONVULSANT', ['AROMATIC_ANTICONVULSANT'], 'TABLET', '25 mg', 'ORAL', 1, 30],
  ['Valproic acid', 'Valproy turşusu', 'Вальпроевая кислота', ['Depakine', 'Convulex'], 'ANTICONVULSANT', [], 'TABLET', '500 mg', 'ORAL', 2, 30],
  ['Gabapentin', 'Qabapentin', 'Габапентин', ['Neurontin', 'Tebantin'], 'ANTICONVULSANT', [], 'CAPSULE', '300 mg', 'ORAL', 3, 30],
  ['Pregabalin', 'Pregabalin', 'Прегабалин', ['Lyrica'], 'ANTICONVULSANT', [], 'CAPSULE', '75 mg', 'ORAL', 2, 30],
  ['Tolperisone', 'Tolperizon', 'Толперизон', ['Mydocalm'], 'MUSCLE_RELAXANT', [], 'TABLET', '150 mg', 'ORAL', 3, 14],
  ['Tizanidine', 'Tizanidin', 'Тизанидин', ['Sirdalud'], 'MUSCLE_RELAXANT', [], 'TABLET', '2 mg', 'ORAL', 3, 7],
  ['Betahistine', 'Betahistin', 'Бетагистин', ['Betaserc', 'Vestibo'], 'OTHER', [], 'TABLET', '24 mg', 'ORAL', 2, 30],
  ['Sumatriptan', 'Sumatriptan', 'Суматриптан', ['Imigran', 'Amigrenin'], 'OTHER', [], 'TABLET', '50 mg', 'ORAL', null, null],

  // Vitamins and minerals
  ['Colecalciferol', 'Xolekalsiferol', 'Колекальциферол', ['Aquadetrim', 'Vigantol'], 'VITAMIN', [], 'DROPS', '2000 IU', 'ORAL', 1, 30],
  ['Folic acid', 'Fol turşusu', 'Фолиевая кислота', [], 'VITAMIN', [], 'TABLET', '1 mg', 'ORAL', 1, 30],
  ['Cyanocobalamin', 'Sianokobalamin', 'Цианокобаламин', [], 'VITAMIN', [], 'INJECTION', '500 mcg', 'IM', 1, 10],
  ['Thiamine + pyridoxine + cyanocobalamin', 'Tiamin + piridoksin + sianokobalamin', 'Тиамин + пиридоксин + цианокобаламин', ['Milgamma', 'Neurobion', 'Neuromultivit'], 'VITAMIN', [], 'INJECTION', '2 ml', 'IM', 1, 10],
  ['Ferrous sulfate', 'Dəmir sulfat', 'Железа сульфат', ['Sorbifer Durules', 'Tardyferon'], 'MINERAL', [], 'TABLET', '100 mg', 'ORAL', 2, 30],
  ['Iron(III) hydroxide polymaltose', 'Dəmir (III) hidroksid polimaltozat', 'Железа (III) гидроксид полимальтозат', ['Maltofer', 'Ferrum Lek'], 'MINERAL', [], 'TABLET', '100 mg', 'ORAL', 1, 30],
  ['Calcium carbonate + colecalciferol', 'Kalsium karbonat + xolekalsiferol', 'Кальция карбонат + колекальциферол', ['Calcium-D3 Nycomed'], 'MINERAL', [], 'TABLET', '500 mg/400 IU', 'ORAL', 2, 30],
  ['Magnesium lactate + pyridoxine', 'Maqnezium laktat + piridoksin', 'Магния лактат + пиридоксин', ['Magne B6'], 'MINERAL', [], 'TABLET', '470 mg/5 mg', 'ORAL', 2, 30],
  ['Potassium and magnesium aspartate', 'Kalium və maqnezium aspartat', 'Калия и магния аспарагинат', ['Panangin', 'Asparkam'], 'MINERAL', [], 'TABLET', '158/140 mg', 'ORAL', 3, 30],

  // Other
  ['Lidocaine', 'Lidokain', 'Лидокаин', [], 'LOCAL_ANESTHETIC', ['AMIDE_ANESTHETIC'], 'INJECTION', '2%', 'OTHER', null, 1],
  ['Povidone-iodine', 'Povidon-yod', 'Повидон-йод', ['Betadine'], 'ANTISEPTIC', ['IODINE'], 'SOLUTION', '10%', 'TOPICAL', 2, 7],
  ['Tamsulosin', 'Tamsulozin', 'Тамсулозин', ['Omnic'], 'UROLOGICAL', [], 'CAPSULE', '0.4 mg', 'ORAL', 1, 30],
  ['Allopurinol', 'Allopurinol', 'Аллопуринол', ['Zyloric', 'Milurit'], 'ANTIGOUT', [], 'TABLET', '100 mg', 'ORAL', 1, 30],
  ['Colchicine', 'Kolxisin', 'Колхицин', [], 'ANTIGOUT', [], 'TABLET', '0.5 mg', 'ORAL', 2, 7],
  ['Tranexamic acid', 'Traneksam turşusu', 'Транексамовая кислота', ['Tranexam', 'Cyklokapron'], 'HEMOSTATIC', [], 'TABLET', '500 mg', 'ORAL', 3, 5],
  ['Sodium chloride', 'Natrium xlorid', 'Натрия хлорид', [], 'IV_FLUID', [], 'SOLUTION', '0.9% 500 ml', 'IV', 1, 3],
];
