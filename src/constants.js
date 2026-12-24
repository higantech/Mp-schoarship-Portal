// Verified public data for Hon. Dr. Abdul Kabiru Tiah Mahama, Walewale Constituency
// (West Mamprusi Municipal Assembly, North East Region, Ghana), and MP Scholarship Fund.

const ELECTORAL_AREAS = [
  'Walewale Central',
  'Nalerigu-Tudaa / Walewale North',
  'Wungu',
  'Nasia',
  'Gbimsi',
  'Janga',
  'Kparigu',
  'Wulugu',
  'Kpasenkpe',
  'Duu',
  'Tinguri',
  'Naabo Fong',
  'Bugya Pala',
  'Soo',
  'Katigri',
  'Tantala',
  'Gambaranfong',
  'Limanfong',
  'Nanori',
  'Za-Ari',
  'Zambuligu',
  'Kukua',
  'Loagri',
  'Yama',
  'Arigu',
  'Guabuliga',
  'Boayini',
  'Nayorku',
  'Logri',
  'Nabari',
  'Kunkua',
];

const INSTITUTIONS = [
  { name: 'University of Ghana (UG), Legon', short: 'UG Legon', city: 'Accra', distanceKm: 632, travelHours: 11.5 },
  { name: 'Kwame Nkrumah University of Science & Technology (KNUST)', short: 'KNUST', city: 'Kumasi', distanceKm: 468, travelHours: 8.5 },
  { name: 'University of Cape Coast (UCC)', short: 'UCC', city: 'Cape Coast', distanceKm: 718, travelHours: 13 },
  { name: 'University for Development Studies (UDS)', short: 'UDS', city: 'Tamale / Nyankpala', distanceKm: 108, travelHours: 2 },
  { name: 'University of Education, Winneba (UEW)', short: 'UEW', city: 'Winneba', distanceKm: 675, travelHours: 12 },
  { name: 'University of Health and Allied Sciences (UHAS)', short: 'UHAS', city: 'Ho', distanceKm: 615, travelHours: 11 },
  { name: 'University of Professional Studies, Accra (UPSA)', short: 'UPSA', city: 'Accra', distanceKm: 628, travelHours: 11 },
  { name: 'University of Energy and Natural Resources (UENR)', short: 'UENR', city: 'Sunyani', distanceKm: 432, travelHours: 8 },
  { name: 'University of Mines and Technology (UMaT)', short: 'UMaT', city: 'Tarkwa', distanceKm: 705, travelHours: 13 },
  { name: 'C.K. Tedam University of Technology & Applied Sciences (CKT-UTAS)', short: 'CKT-UTAS', city: 'Navrongo', distanceKm: 98, travelHours: 1.8 },
  { name: 'Simon Diedong Dombo University (SDD-UBIDS)', short: 'SDD-UBIDS', city: 'Wa', distanceKm: 282, travelHours: 5.5 },
  { name: 'Tamale Technical University (TaTU)', short: 'TaTU', city: 'Tamale', distanceKm: 110, travelHours: 2 },
  { name: 'Bolgatanga Technical University (BTU)', short: 'BTU', city: 'Bolgatanga', distanceKm: 62, travelHours: 1.2 },
  { name: 'Nursing & Midwifery Training College (NMTC)', short: 'NMTC', city: 'Various', distanceKm: 0, travelHours: 0 },
  { name: 'Health Training Institution (Other)', short: 'Health Inst.', city: 'Various', distanceKm: 0, travelHours: 0 },
  { name: 'College of Education (Teacher Training)', short: 'CoE', city: 'Various', distanceKm: 0, travelHours: 0 },
  { name: 'College of Agriculture', short: 'Agric College', city: 'Various', distanceKm: 0, travelHours: 0 },
  { name: 'Ghana Communication Technology University (GCTU)', short: 'GCTU', city: 'Accra', distanceKm: 635, travelHours: 11.5 },
  { name: 'Accra Technical University (ATU)', short: 'ATU', city: 'Accra', distanceKm: 638, travelHours: 11.5 },
  { name: 'Kumasi Technical University (KsTU)', short: 'KsTU', city: 'Kumasi', distanceKm: 470, travelHours: 8.5 },
  { name: 'Other Accredited Tertiary Institution (Public / Private)', short: 'Other', city: 'Ghana', distanceKm: 0, travelHours: 0 },
];

const NOMINATOR_ROLES = [
  'Assembly Member (Assemblyman/Woman)',
  'Traditional Chief / Sub-Chief / Tindana',
  'Unit Committee Member',
  'Prominent Community Opinion Leader',
  'Religious / Faith Leader (Imam / Pastor)',
  'Headteacher / Senior Educator',
  'Community Youth / Women Leader',
];

const APPLICATION_STATUSES = [
  { key: 'submitted', label: 'Submitted', color: '#2563EB', bg: '#EFF6FF' },
  { key: 'under_review', label: 'Under Review', color: '#B45309', bg: '#FFFBEB' },
  { key: 'changes_requested', label: 'Changes Requested', color: '#C2410C', bg: '#FFF7ED' },
  { key: 'waitlisted', label: 'Waitlisted', color: '#6D28D9', bg: '#F5F3FF' },
  { key: 'approved', label: 'Approved', color: '#047857', bg: '#ECFDF5' },
  { key: 'rejected', label: 'Not Selected', color: '#B91C1C', bg: '#FEF2F2' },
];

const DOC_TYPES = [
  {
    key: 'admission_letter',
    label: 'University Admission Letter',
    required: true,
    description: 'Official admission letter or current enrollment confirmation from your tertiary institution.',
  },
  {
    key: 'fee_evidence',
    label: 'Fee Statement / Payment Receipt Evidence',
    required: true,
    description: 'Current academic year fee bill, outstanding balance statement, or partial payment receipt.',
  },
  {
    key: 'nomination_letter',
    label: 'Community Nomination Letter',
    required: true,
    description: 'Signed attestation letter from your Assemblyman, Chief, or prominent community leader confirming your origin in Walewale Constituency.',
  },
  {
    key: 'academic_transcript',
    label: 'Academic Transcript / Student ID (Optional)',
    required: false,
    description: 'Latest semester results/CGPA statement (continuing students) or valid Student ID card.',
  },
];

const HISTORICAL_PHASES = [
  {
    phase: 'Phase 1 (2025)',
    short: '2025 · Phase 1',
    beneficiaries: 148,
    amountGhs: 200000,
    date: '2025',
    venue: 'Walewale Social Centre',
    highlights: 'Inaugural rollout supporting 148 brilliant yet needy tertiary students across Walewale Constituency.',
  },
  {
    phase: 'Phase 2 (2026)',
    short: '2026 · Phase 2',
    beneficiaries: 278,
    amountGhs: 385150,
    date: 'December 21, 2026',
    venue: 'Walewale Constituency',
    highlights: '87.8% expansion in beneficiaries: minimum 7 guaranteed slots across all 31 electoral areas (~217 baseline) plus 61+ weighted slots.',
  },
];

const MP_PROFILE = {
  fullName: 'Hon. Dr. Abdul Kabiru Tiah Mahama',
  shortTitle: 'Member of Parliament, Walewale Constituency',
  constituency: 'Walewale Constituency (West Mamprusi Municipal)',
  region: 'North East Region, Ghana',
  parliament: '9th Parliament of the 4th Republic of Ghana',
  assumedOffice: 'January 7, 2025',
  hometown: 'Janga, North East Region',
  born: 'September 1, 1988',
  party: 'New Patriotic Party (NPP)',
  committees: ['Finance Committee', 'Information and Communications Committee'],
  biography: [
    'Hon. Dr. Abdul Kabiru Tiah Mahama is a Ghanaian economist, researcher, legal scholar, and the Member of Parliament for the Walewale Constituency in the North East Region. Elected in the 2024 general elections, he serves in the 9th Parliament of Ghana on the Finance Committee and the Information and Communications Committee.',
    'Born in Janga, Dr. Mahama’s own journey from Nalerigu Secondary School through the University for Development Studies (UDS), Hiroshima University in Japan, and Mountcrest University College reflects his conviction that education is the most enduring equalizer for youth in rural and northern communities.',
    'Before entering Parliament, he served as a Program Education and Advocacy Officer at NORSAAC, a researcher at Hiroshima University, and in senior public policy roles including Technical Economic Advisor and Director of Economic Analysis for the Government of Ghana.',
    'Through the MP Scholarship Fund, he has made tertiary education affordability a flagship pillar of constituency development—expanding support from 148 students in Phase 1 (2025) to 278 students totaling GH¢385,150 in Phase 2 (December 2026), with equitable representation guaranteed across every electoral area.',
  ],
  education: [
    { year: '2024', institution: 'Mountcrest University College', qualification: 'Bachelor of Laws (LLB)' },
    { year: '2018', institution: 'Hiroshima University, Japan', qualification: 'PhD, Development Economics & International Development' },
    { year: '2015', institution: 'American Academy of Financial Management', qualification: 'Chartered Economist (Economic Policy Analysis)' },
    { year: '2014', institution: 'University for Development Studies (UDS)', qualification: 'MPhil, Development Studies' },
    { year: '2010', institution: 'University for Development Studies (UDS)', qualification: 'BA, Economics' },
    { year: '2005', institution: 'Nalerigu Secondary School', qualification: 'SSCE (Senior Secondary School Certificate)' },
  ],
  career: [
    { period: '2025 – Present', role: 'Member of Parliament, Walewale Constituency', org: '9th Parliament of Ghana' },
    { period: 'Pre-2025', role: 'Director of Economic Analysis & Technical Economic Advisor', org: 'Government of Ghana' },
    { period: 'Academic', role: 'Researcher', org: 'Hiroshima University, Japan' },
    { period: 'Civil Society', role: 'Program Education & Advocacy Officer', org: 'NORSAAC' },
  ],
};

const CONSTITUENCY_INFO = {
  name: 'Walewale Constituency',
  municipality: 'West Mamprusi Municipal Assembly',
  capital: 'Walewale',
  region: 'North East Region, Ghana',
  population: '175,755',
  populationNote: '2021 Population & Housing Census (51.2% female · 48.8% male)',
  youthShare: '46%+',
  youthNote: 'Under age 15 — a young, ambitious population driving future growth',
  landArea: '2,602 km²',
  landAreaNote: 'Spanning urban Walewale along the Tamale–Bolgatanga corridor & rural farming zones',
  electoralAreasCount: 31,
  communitiesCount: '~100',
  languages: ['Mampruli (Primary)', 'Kusaal', 'Kasem', 'Moshie'],
  settlementSplit: { urban: 47.8, rural: 52.2 },
  boundaries: [
    { dir: 'North', label: 'Builsa North, Kassena-Nankana & Bolgatanga (Upper East)' },
    { dir: 'East', label: 'East Mamprusi & Gushegu Municipalities' },
    { dir: 'South', label: 'North Gonja, Savelugu & Kumbungu Districts' },
    { dir: 'West', label: 'Mamprugu Moagduri District' },
  ],
  economy: [
    { title: 'Agriculture & Agro-Processing', detail: 'Overwhelmingly agrarian backbone cultivating maize, millet, guinea corn, groundnuts, yams, cassava, cotton, and shea.' },
    { title: 'Strategic Trade Corridor', detail: 'Walewale anchors the vital Tamale–Bolgatanga highway linking southern Ghana with the Upper East and Burkina Faso.' },
    { title: 'Education & Human Capital', detail: 'Served by basic schools and Walewale Senior High School, with tertiary scholars pursuing qualifications across ALL accredited universities, technical universities, Nursing & Health Training Colleges, and Colleges of Education (Teacher Training) nationwide.' },
  ],
};

module.exports = {
  ELECTORAL_AREAS,
  INSTITUTIONS,
  NOMINATOR_ROLES,
  APPLICATION_STATUSES,
  DOC_TYPES,
  HISTORICAL_PHASES,
  MP_PROFILE,
  CONSTITUENCY_INFO,
};
