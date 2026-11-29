export type SyllabusStageId = 'prelims' | 'mains' | 'interview';

export interface SyllabusTopicItem {
  id: string;
  title: string;
  subtopics: string[];
  marksLabel?: string;
}

export interface SyllabusUnit {
  id: string;
  code: string;
  title: string;
  subtitle?: string;
  questionsCount?: number;
  marks?: number;
  note?: string;
  topics: SyllabusTopicItem[];
}

export interface SyllabusPaper {
  id: string;
  paperNumber: string;
  title: string;
  subtitle?: string;
  marks: number;
  duration: string;
  questionsCount?: number;
  marksPerQuestion?: number;
  negativeMarking?: string;
  qualifyingRule: string;
  meritRole: string;
  notes?: string[];
  units: SyllabusUnit[];
}

export interface ExamSchemeStageRow {
  stage: SyllabusStageId;
  stageLabel: string;
  papersSummary: string;
  totalMarks: number;
  includedInFinalMerit: boolean;
  qualifyingSummary: string;
}

export const UKPSC_PCS_2024_METADATA = {
  examName: 'UKPSC Uttarakhand Combined State Civil / Upper Subordinate Services Examination (PCS)',
  versionLabel: 'UKPSC PCS 2024',
  sourceLabel: 'Official UKPSC Examination Scheme & Syllabus 2024',
  sourceUrl: 'https://psc.uk.gov.in/public/uploads/syllabus/746895957.pdf',
  sourceFileName: '746895957.pdf',
  prelimsTotalMarks: 300,
  prelimsMeritMarks: 150,
  mainsTotalMarks: 1500,
  interviewTotalMarks: 150,
  finalMeritGrandTotal: 1650,
  rules: [
    'Preliminary Examination (300 Marks): Merit list for Mains shortlisting is prepared strictly from Paper I (General Studies — 150 Marks).',
    'Preliminary Paper II (General Aptitude Test / General Intelligence Test — 150 Marks) is qualifying in nature; minimum 33% marks is mandatory for all categories.',
    'Preliminary Negative Marking: 1/4th (0.25) of the marks prescribed for each question is deducted for every wrong answer or multiple answers marked for the same question.',
    'Prelims Uttarakhand Weightage: Minimum 1/3rd of the 150 questions in Prelims Paper I are asked with reference to the State of Uttarakhand.',
    'Main Examination (1500 Marks): Consists of 8 compulsory written papers (General Hindi, Essay, and General Studies I to VI).',
    'Main Paper 1 (General Hindi — 150 Marks): It is mandatory to obtain a minimum of 35% marks (based on high school level syllabus).',
    'Final Merit Grand Total (1650 Marks): Combined marks of Main Written Examination (1500 Marks) and Interview / Personality Test (150 Marks).',
  ],
} as const;

export const UKPSC_EXAM_SCHEME_ROWS: ExamSchemeStageRow[] = [
  {
    stage: 'prelims',
    stageLabel: '1. Preliminary Examination (Objective Type)',
    papersSummary: 'Paper I (General Studies: 150 Qs, 150 Marks) + Paper II (General Aptitude / Intelligence Test: 100 Qs, 150 Marks)',
    totalMarks: 300,
    includedInFinalMerit: false,
    qualifyingSummary: 'Screening stage. Merit based on Paper I only; minimum 33% qualifying marks in Paper II; 1/4th negative marking.',
  },
  {
    stage: 'mains',
    stageLabel: '2. Main Examination (Written Type)',
    papersSummary: '8 Compulsory Papers: General Hindi (150), Essay (150), and General Studies I–VI (200 Marks each)',
    totalMarks: 1500,
    includedInFinalMerit: true,
    qualifyingSummary: 'Minimum 35% marks mandatory in General Hindi (Paper 1). All 8 papers are compulsory.',
  },
  {
    stage: 'interview',
    stageLabel: '3. Interview / Personality Test',
    papersSummary: 'Personality & General Suitability Assessment',
    totalMarks: 150,
    includedInFinalMerit: true,
    qualifyingSummary: 'Added to Mains Written score (1500 + 150 = 1650 Marks) to determine final selection merit.',
  },
];

export const UKPSC_PRELIMS_PAPERS: SyllabusPaper[] = [
  {
    id: 'pre-paper-1',
    paperNumber: 'Paper I',
    title: 'General Studies Paper I',
    subtitle: 'Objective Type · Merit-Determining Screening Paper',
    marks: 150,
    duration: '02 Hours',
    questionsCount: 150,
    marksPerQuestion: 1,
    negativeMarking: '1/4th (0.25 mark) deducted per wrong or multi-marked answer',
    qualifyingRule: 'Merit list for Main Examination is prepared on the basis of marks obtained in Paper I',
    meritRole: 'Counts for Prelims Merit Cutoff',
    notes: [
      'Minimum 1/3rd questions will be asked with reference to the State of Uttarakhand in total 150 questions.',
    ],
    units: [
      {
        id: 'pre-p1-u1',
        code: 'Unit 1',
        title: 'Indian History, Culture and National Movement',
        topics: [
          {
            id: 'pre-p1-u1-t1',
            title: 'Pre-Historic Period & Ancient Religious Movements',
            subtopics: [
              'Pre-Historic Period: Harappa Civilization, Vedic Civilization and Sangam Age',
              'Mahajanapadas and rise of Magadha',
              'Religious Movements: Jainism, Buddhism, Bhagavatism and Shaivism',
              'Persian and Greek Contacts and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u1-t2',
            title: 'Mauryan Empire & Kushanas',
            subtopics: [
              'Chandragupta Maurya, Ashoka and his Dhamma',
              'Mauryan Administration, Economy, Society and Art',
              'Kushanas and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u1-t3',
            title: 'Gupta Empire',
            subtopics: [
              'Foundation, Consolidation and Decline',
              'Chandragupta I, Samudragupta, Chandragupta II, Skandagupta',
              'Gupta Administration, Society, Economy, Literature and Art and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u1-t4',
            title: 'Post-Gupta Period (650 A.D. – 1200 A.D.)',
            subtopics: [
              'Harshavardhan, Pal, Pratihara, Rashtrakuta, Chola, Pallava, Chandel, Paramar, Chauhan',
              'Social, Economic and Cultural Development between 650 A.D. and 1200 A.D. and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u1-t5',
            title: 'Advent of Islam in India & Delhi Sultanate',
            subtopics: [
              'Iltutmish, Balban, Alauddin Khalji, Muhammad bin Tughlaq, Feroze Tughlaq, Sikandar Lodi and Ibrahim Lodi',
              'Administration in Delhi Sultanate and causes of decline of Delhi Sultanate',
              'Society and Economy during Sultanate period, Indo-Islamic Architecture',
              'Vijayanagara Empire, Sufism, Bhakti movement and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u1-t6',
            title: 'Mughal Empire & Regional Powers',
            subtopics: [
              'Babar, Shershah Suri, Akbar, Shahjahan, Aurangzeb and decline of Mughal Empire',
              'Mughal administration, Jagirdari and Mansabdari systems',
              'Society and Economy during the Mughal period, Literature, Art and Architecture',
              'Maratha, Sikh and Jat and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u1-t7',
            title: 'Advent of Europeans & British Rule up to 1857',
            subtopics: [
              'Portuguese, French, Dutch, British East India Company and British administration (1758–1857)',
              'Economic impact of British rule and other related aspects',
              'Socio-religious Reform Movements during the 19th Century',
              'Viceroys of India (1858–1947) and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u1-t8',
            title: '1857 Revolt, Movements & Post-1858 Administration',
            subtopics: [
              'First War of Independence (1857), Tribal, Non-Tribal, Caste and Peasant movements during 19th and 20th centuries',
              'British administration after 1857 and other related aspects',
              'Government of India Act 1858; Administrative, Social, Educational and Judicial systems and reforms after 1858',
              'Growth of Nationalism in India and Rise of National Movement',
            ],
          },
          {
            id: 'pre-p1-u1-t9',
            title: 'Indian National Congress & Early National Movement (1885–1917)',
            subtopics: [
              'Indian National Congress: Foundation, Moderates and Extremists',
              'Partition of Bengal, Swadeshi movement, Foundation of Muslim League',
              'Surat Session and the split of Congress (1907), Morley-Minto Reform (1909)',
              'First World War and Indian National Movement: Home Rule Movement, Lucknow Pact (1916), August Declaration of 1917',
              'Indian Revolutionary Movements in India and abroad',
            ],
          },
          {
            id: 'pre-p1-u1-t10',
            title: 'Gandhian Era & Mass Struggles (1919–1934)',
            subtopics: [
              'Beginning of Gandhian era, Government of India Act (1919), Rowlatt Act (1919), Jallianwala Bagh Massacre (13 April, 1919)',
              'Khilafat Movement, Non-Cooperation Movement, Chauri-Chaura episode, Swaraj Party',
              'Simon Commission, Nehru Report, 14 points of M.A. Jinnah, Lahore Session of Indian National Congress (1929)',
              'Civil Disobedience Movement, First Round Table Conference, Gandhi-Irwin Pact, Second and Third Round Table Conference, Communal Award and Poona Pact',
            ],
          },
          {
            id: 'pre-p1-u1-t11',
            title: 'Constitutional Developments & Independence (1935–1947+)',
            subtopics: [
              'Government of India Act 1935, Demand of Pakistan, Cripps Mission, Quit India Movement',
              'Cabinet Mission Plan, Indian National Army, Interim Government, Mountbatten Plan',
              'Indian Independence Act (1947), Partition of India',
              'India after Independence, New activities and Related Organizations and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u1-t12',
            title: 'History and Culture of Uttarakhand',
            subtopics: [
              'Pre-historic Period and Proto-historic period',
              'Ancient tribes of Uttarakhand; Kuninda and Yaudheya',
              'Kartikeyapura dynasty, Katyuri dynasty, Parmar dynasty of Garhwal, Chand dynasty of Kumaon',
              'Gorkha Invasion and their rule in Uttarakhand; British Rule; Tehri Estate',
              'Freedom Movement in Uttarakhand: First War of Independence (1857) and Uttarakhand; Role of Uttarakhand in India\'s national movement',
              'People\'s movements of Uttarakhand and other related aspects',
            ],
          },
        ],
      },
      {
        id: 'pre-p1-u2',
        code: 'Unit 2',
        title: 'Indian and World Geography',
        topics: [
          {
            id: 'pre-p1-u2-t1',
            title: 'Geography of the World',
            subtopics: [
              'Important Branches, Earth and Solar System, Lithosphere, Latitudes, Longitudes, Time, Rotation, Revolution, Eclipses',
              'Continents, Mountains, Plateaus, Plains, Hydrosphere, Lakes and Rocks',
              'Atmospheric layers, Composition, Insolation, Humidity; Oceanic relief, Currents, Tides, Temperature and Salinity',
              'Agriculture, Plants, Insects, Livestock breeding, Power and Minerals, Resources, Industries',
              'Population, Species and Tribes, Migration, Transport, Communication, International boundary lines',
              'Environment and World Trade (Regional Economic Groups), Geographical Glossary and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u2-t2',
            title: 'Geography of India',
            subtopics: [
              'Geographic Introduction, Relief and Structure, Climate, Drainage system, Vegetation',
              'Plants, Insects, Livestock breeding, Irrigation, Power, Soils, Water Resources',
              'Agriculture, Minerals, Industries, Population and Urbanization',
              'Transport, Communication System, Foreign Trade',
              'Scheduled Castes/Tribes, Social ecologies, Domicile and Pollution and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u2-t3',
            title: 'Geography of Uttarakhand',
            subtopics: [
              'Geographical location, Relief and Structure, Climate, Drainage system, Vegetation, Wildlife',
              'Minerals, Agriculture, Animal Husbandry, Irrigation',
              'Major Cities and Tourist Places, Populations, Scheduled Castes/Tribes',
              'Transport Network, Power Resources and Industrial development, Natural hazards and other related aspects',
            ],
          },
        ],
      },
      {
        id: 'pre-p1-u3',
        code: 'Unit 3',
        title: 'Indian Polity',
        topics: [
          {
            id: 'pre-p1-u3-t1',
            title: 'National Polity & Governance Issues',
            subtopics: [
              'Parliamentary system, Coalition Politics',
              'Regionalism, Casteism, Communalism, Terrorism and Naxalism',
              'Welfare: SC/ST/OBCs and Minorities (with reference to constitutional provisions, legal framework, institutional arrangement, process and implications)',
              'Gender Politics (Equality, reservation, empowerment, welfare and safety/security measures)',
              'Electoral reforms in India; Governance: Institutions and process; National integration; Nuclear Policy of India; Environmental Concerns',
              'Economic and financial reforms: Liberalization, Privatization and Globalization (LPG) and its impact on politics and governance; planning machinery and planning process and banking sector (RBI, NABARD and IDBI, etc.)',
              'Institutional reforms in India like MNREGA, NRHM, JNNURM etc., Public-Private Partnership (PPP) mode',
              'Citizen Participation in Political and Administrative processes of the country; Civil society; Lok Pal and Lok Ayukt; Other related aspects',
            ],
          },
          {
            id: 'pre-p1-u3-t2',
            title: 'International Relations & Organizations',
            subtopics: [
              'United Nations and International Organizations',
              'Environmental concerns at the global level',
              'SAARC, ASEAN, SAFTA and other regional groups',
              'India\'s Approach to Major World Issues: Disarmament, Human Rights and Globalization',
              'BRICS and its importance for India; Other related aspects',
            ],
          },
          {
            id: 'pre-p1-u3-t3',
            title: 'Constitution of India',
            subtopics: [
              'Constitutional Development in India, Constituent Assembly, Preamble',
              'Basic Features of the Indian Constitution (including its various parts, Important articles and schedules)',
              'Fundamental Rights and Duties, Directive Principles of State Policy',
              'Constitutional Amendment method and important constitutional amendments',
              'Federal and Parliamentary System of Governance in India',
              'Parliamentary Committees (Public Accounts Committee, Estimates Committee and Joint Parliamentary Committee)',
              'Constitutional Bodies: Election Commission and Comptroller and Auditor General',
              'Judiciary: Supreme Court and High Courts; Other related aspects',
            ],
          },
          {
            id: 'pre-p1-u3-t4',
            title: 'Indian Polity & Administrative System',
            subtopics: [
              'Union Executive: President, Prime Minister and Council of Ministers, Cabinet Secretariat, Central Secretariat and PMO',
              'State Executive: Governor and Chief Minister and Council of Ministers, State Secretariat and Chief Secretary',
              'Union Parliament and State Legislatures in India; Election Machinery and Process; Political Parties and Pressure Groups',
              'Politicians and Civil Servant Relationships; Development of Political Culture in India; Agencies of Political socialization',
              'Evolution and Growth of Administrative System in India; Re-organization of states in India',
              'Administration of Union Territories and other specified states and areas in India',
              'Administrative reforms (including various important Committees and Commissions); District Administration; Other related aspects',
            ],
          },
          {
            id: 'pre-p1-u3-t5',
            title: 'Panchayati Raj & Local Governance',
            subtopics: [
              'Local Governance: 73rd and 74th Constitutional Amendment Acts',
              'State Finance Commission: Functions and Role; Devolution of powers to local bodies',
              'Types of local bodies in India: Municipal Corporations, Municipal Councils, Nagar Panchayat, Gram Panchayat, Panchayat Samitis and Zila Parishad',
            ],
          },
          {
            id: 'pre-p1-u3-t6',
            title: 'Public Policy & Issues Concerning Rights',
            subtopics: [
              'Public Policy: Good Governance (Citizen Charter and E-Governance), Prevention of Corruption and Lok Pal and Lok Ayuktas',
              'Right to Information, Right to Education, Right to Services',
              'Issues Concerning Rights: Fundamental Rights, Protection of Civil Rights Act, 1955',
              'Various rights pertaining to the protection of SCs, STs; Issues related to Minorities, Women, Children and Old persons in India; Other related aspects',
            ],
          },
          {
            id: 'pre-p1-u3-t7',
            title: 'Political System of Uttarakhand',
            subtopics: [
              'Governance, Governor, Legislation, Chief Minister, Council of Ministers, Centre-State Relations',
              'Public Services, Public Service Commission, Auditing, Advocate General, High Court and its jurisdiction',
              'Provisions for minorities, Scheduled Castes/Tribes, Special State Selection Criteria, Official Language, Consolidated Fund and Contingency Fund',
              'Political Parties and Election, Local Government and Panchayati Raj, Community Development, Public Policy',
              'Right-Related Issues (Education, Employment, Development etc.)',
              'Governance: Prevention of Corruption, Lok Ayukt, Citizen Charter, E-Governance, Right to Information, Samadhan Yojna etc. and other related aspects',
            ],
          },
        ],
      },
      {
        id: 'pre-p1-u4',
        code: 'Unit 4',
        title: 'Economic and Social Development',
        topics: [
          {
            id: 'pre-p1-u4-t1',
            title: 'National Economy & Social Development',
            subtopics: [
              'Economic Policy: Economic Reforms in India, Liberalization, Privatization and Globalization',
              'Foreign Direct Investment (FDI), Inflation, Inclusive Growth, Economic development vs Environmental conservation',
              'Programmes for eradication of poverty and unemployment; Human Development Index (HDI)',
              'Census and Main features of India and population; Population and Economic Development; Issues related to urbanization',
              'Main features of the Union Budgets and main features of the economy of India',
              'Natural and energy resources of India, Trade (with external sector), Commerce, Industries, Schemes and Projects and direction of Economic Growth',
              'Tax reform and Banking Business, Planned Development, National Development Council, National Income',
              'Indian Agriculture (Agricultural Productivity, Livestock, Green Revolution, Food Security, Food grain prices, Buffer stock, Agricultural Policy, Agricultural/Seed crop insurance scheme)',
              'Indian Financial/Money/Capital/Security Market, Insurance sector, Tax structure, Public finance and fiscal policy',
              'Concepts (Rolling plan, Sweat shares, Hawala, Gilt-edged market, Black market, Black money etc.) and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u4-t2',
            title: 'International Economics & Institutions',
            subtopics: [
              'World Trade Organization (WTO), International Bank for Reconstruction and Development (IBRD), International Monetary Fund (IMF), World Bank',
              'South Asian Association for Regional Co-operation (SAARC), Association of South East Asian Nations (ASEAN), South Asian Preferential Trade Agreement (SAPTA), BRICS, OPEC and other regional Economic and commercial organizations',
              'International flow of capital, human resources and technology',
              'Foreign Exchange Regulation Act (FERA), Foreign Exchange Management Act (FEMA), Prevention of Money Laundering Act (PMLA)',
              'World Human Development Index, Glossary and other related aspects',
            ],
          },
          {
            id: 'pre-p1-u4-t3',
            title: 'Uttarakhand Economy & Development',
            subtopics: [
              'Main features of economy and budgets, Natural and energy resources',
              'Trade, Commerce, Industries, Schemes and Projects, Tax and economic reforms, Planned development',
              'Agriculture, Livestock, Food security, Public Finance and Fiscal Policy',
              'Census, Human Development Index, Tourism, Role of herbs and culture in economic development and other related aspects',
            ],
          },
        ],
      },
      {
        id: 'pre-p1-u5',
        code: 'Unit 5',
        title: 'General Science and Technology',
        topics: [
          {
            id: 'pre-p1-u5-t1',
            title: 'General Science, Scientific Awareness & IT Applications',
            subtopics: [
              'General appreciation and understanding of Science including matters of everyday observation and experience; Science and Technology in India: History and contribution',
              'Current Affairs: National and International Awards, Prizes, Discoveries, Inventions, Science Congresses, Conferences, Solar technology, Application of new technology for human welfare, health and medicines, Environmental Awareness, Natural Bioresources, etc.',
              'State, National and International Scientific and Research organizations like IUCN, WWF, IPCC, WHO, UNESCO, etc.',
              'Information technology and application of computers in daily life, e-governance, etc.',
            ],
          },
          {
            id: 'pre-p1-u5-t2',
            title: 'Ecology, Environment & Remote Sensing',
            subtopics: [
              'Ecology and Environment: Habitat, community ecosystem, Structure and function, adaptations',
              'Plants and their classification/partition; Traditional agriculture, Commercial agriculture and Commercialization of agriculture; Production of agricultural crops and their regional distribution (State, National and International Level); Problems in agriculture field, Agricultural diversity, etc.',
              'Natural Resources: Soil, water, air, forests, grasslands, wetlands, marine; Planning and management of Renewable and non-renewable energy resources',
              'Biodiversity: Threats and conservation, Ethics and usage',
              'Environmental Crisis: Air, water, soil and space pollution, Laws and Acts, Global warming, Global climate change (Causes and effects)',
              'Concept of remote sensing and GIS Applications, Weather Forecasting, Application of spreadsheet and Database Applications',
            ],
          },
          {
            id: 'pre-p1-u5-t3',
            title: 'Physical Science, Computer Fundamentals & Chemistry',
            subtopics: [
              'Computer & IT: Fundamentals of Computer and Information processing, Basic Computer organization, Boolean Algebra, Logic Gates, Problem solving Techniques and Computer Languages, Business data processing, Data Communication and Computer Networks and security, use of Internet and multimedia applications, Cloud computing, Application of PC, Software Packages, Basics of cyber law, etc.',
              'Chemistry: Matter and its States, acids, bases and salts, origin and distribution of elements, hard and soft water, heavy water, purification, batteries, fuel cells, corrosion, nuclear fission and fusion, elements of symmetry, polymers, carbohydrates, proteins, nucleic acids, lipids, hormones, vitamins, medicines and healthcare, dyes, cosmetics, food chemistry, etc.',
              'Physics: Mechanics, General properties of matter, Wave motion, Sound and electromagnetic waves, Heat, Light, Magnetism, Electricity, Atomic & Nuclear Physics, Astronomy and space physics, X-rays and semiconductor technology etc.',
            ],
          },
          {
            id: 'pre-p1-u5-t4',
            title: 'Life Science & Natural Resources of Uttarakhand',
            subtopics: [
              'Life Science: Branches, contribution, Natural Resources and their management, Biodiversity, Biotechnology, Nanotechnology, Bio products, Vaccines, Immunization, Health care, Genetically modified organisms, Global warming and climate change, Livestock breeding, Plants and Human welfare etc.; Scientific Glossary',
              'Natural Resources of Uttarakhand and their contribution to National and International Climate change, etc.',
            ],
          },
        ],
      },
      {
        id: 'pre-p1-u6',
        code: 'Unit 6',
        title: 'Current Events of State, National and International Importance',
        topics: [
          {
            id: 'pre-p1-u6-t1',
            title: 'World, National & Uttarakhand Current Affairs and General Awareness',
            subtopics: [
              'Continents and Nations, Important events of Space, Wonders of the World, Religions of the World, Indian States',
              'Famous books and writers of the World/India, Famous Scientists, Important Awards',
              'Indian defence system, Health and Family welfare, Scientific and technical development, Education',
              'National symbols, Protocol in India, Important Human rights and welfare organizations of World/India',
              'Important Religious places, Important Passes, Dances of India, Cultural Institutes, Music, Drawing, Indian Languages, World Heritage',
              'Important newspapers, Important Dates, Sports Landscape, Important Sports and related terms',
              'Conventions / Exhibitions / Festivals / Conferences, Important Reports and other related aspects',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'pre-paper-2',
    paperNumber: 'Paper II',
    title: 'General Aptitude Test Paper II',
    subtitle: 'General Intelligence Test · Objective Type · Qualifying Screening Paper (Minimum 33%)',
    marks: 150,
    duration: '02 Hours',
    questionsCount: 100,
    marksPerQuestion: 1.5,
    negativeMarking: '1/4th (0.375 mark) deducted per wrong or multi-marked answer',
    qualifyingRule: 'Mandatory to obtain minimum 33% marks for all category / sub-category candidates; marks are NOT counted in Prelims merit',
    meritRole: 'Qualifying Only (33% minimum)',
    units: [
      {
        id: 'pre-p2-u1',
        code: 'Unit 1',
        title: 'Aptitude, Logical Reasoning, Mental Ability & Numerical Analysis',
        questionsCount: 80,
        marks: 120,
        topics: [
          {
            id: 'pre-p2-u1-t1',
            title: 'Aptitude & Communication Skills',
            subtopics: [
              'Statement/propositions true and false statement (syllogism)',
              'Analogies, Similarities and differences, Observation',
              'Communication and Interpersonal Skills, Word building, Coding-decoding, Numerical Operations',
            ],
          },
          {
            id: 'pre-p2-u1-t2',
            title: 'Logical and Analytical Ability',
            subtopics: [
              'Logic: Statements-Arguments, Statement-Assumptions, Statement-Courses of Action, Statement-Conclusions',
              'Deriving Conclusions from passages, Theme Detection, Question Statements, Venn Diagram',
              'Arithmetic number series, Arithmetical reasoning and Figural Classification, Relationship concepts',
            ],
          },
          {
            id: 'pre-p2-u1-t3',
            title: 'Decision-Making, Problem-Solving & General Mental Ability',
            subtopics: [
              'Decision-making and problem-solving, Visual memory, Discrimination, Assertion and Reason',
              'General mental ability: Direction sense Test, Social Intelligence, Emotional Intelligence, Critical thinking',
              'Puzzle Test, Alphabet test, Data sufficiency, Inserting the missing Character',
            ],
          },
          {
            id: 'pre-p2-u1-t4',
            title: 'Numerical Identification & Statistics Analysis',
            subtopics: [
              'Numerical Identification: Numbers and their classification, test of divisibility of numbers, general properties of divisibility, test of prime numbers, division and remainder, remainder rules, two-line number series, sum rules on natural numbers',
              'Statistics Analysis: Presentation of Data through chart, graph, Tables, sufficiency of data',
            ],
          },
        ],
      },
      {
        id: 'pre-p2-u2',
        code: 'Unit 2',
        title: 'Proficiency in English & Hindi Language Comprehension Skills',
        questionsCount: 20,
        marks: 30,
        topics: [
          {
            id: 'pre-p2-u2-t1',
            title: 'Proficiency in English Language Comprehension Skills (7 Questions · 10.5 Marks)',
            subtopics: [
              'Long passage in English for comprehension followed by 3 objective-type multiple-choice questions (1.5 marks each) testing comprehension of ideas and knowledge of English language/grammar',
              '4 objective questions (1.5 marks each) based on language and grammar: Vocabulary, Antonyms, Synonyms, One-word substitution, Phrases/phrasal verbs, Transformation of sentences',
            ],
          },
          {
            id: 'pre-p2-u2-t2',
            title: 'Proficiency in Hindi Language (13 Questions · 19.5 Marks)',
            subtopics: [
              '6 objective questions (1.5 marks each) based on detailed or abstract Hindi passages, comprehension (subject matter), language, and grammar',
              '7 objective questions (1.5 marks each) based on the provided passages covering: content, title, purpose, language, idioms and proverbs, figures of speech, word analysis (native, derived, foreign, synonyms, antonyms, word distinctions), phrases, prefixes, suffixes, compound words, and verbal forms, etc.',
            ],
          },
        ],
      },
    ],
  },
];

export const UKPSC_MAINS_PAPERS: SyllabusPaper[] = [
  {
    id: 'mains-paper-1',
    paperNumber: 'Paper 1',
    title: 'General Hindi',
    subtitle: 'सामान्य हिन्दी · Compulsory Written Language Paper · High School Level Syllabus',
    marks: 150,
    duration: '03 Hours',
    qualifyingRule: 'Mandatory to obtain minimum 35% marks (52.5 marks out of 150)',
    meritRole: 'Compulsory · Included in Mains 1500 Total (35% Min Qualifying)',
    notes: [
      'Generally, it is mandatory to obtain a minimum of 35% marks in the General Hindi question paper based on high school level syllabus.',
    ],
    units: [
      {
        id: 'mains-p1-u1',
        code: 'Sections 1–11',
        title: 'Official General Hindi Topic & Mark Distribution (Total: 150 Marks)',
        marks: 150,
        topics: [
          {
            id: 'mains-p1-t1',
            title: '1. शब्द-रचना (Word Formation)',
            marksLabel: '15 Marks',
            subtopics: [
              'उपसर्ग एवं प्रत्यय (Prefixes and Suffixes)',
              'सन्धि एवं समास (Sandhi and Samas / Compounding)',
              'वचन एवं लिंग (Number and Gender)',
              'व्याकरणिक कोटियाँ: संज्ञा, सर्वनाम, क्रिया, विशेषण, क्रिया-विशेषण, अव्यय के अनुप्रयोग (Grammatical Categories: Usage of Noun, Pronoun, Verb, Adjective, Adverb, Indeclinables)',
              'वाक्य परिवर्तन — कर्तृवाच्य, कर्मवाच्य, भाववाच्य (Voice Transformation)',
            ],
          },
          {
            id: 'mains-p1-t2',
            title: '2. शब्द-विवेक (Vocabulary Discrimination & Spelling)',
            marksLabel: '15 Marks',
            subtopics: [
              '(अ) शब्द-भेद: तत्सम, तद्भव, देशज, विदेशी, संकर, रूढ़, यौगिक, योगरूढ़ (Word Classification)',
              'पर्यायवाची, विलोम, अनेकार्थी, समरूपी किंतु भिन्नार्थक शब्द (Synonyms, Antonyms, Polysemous & Homonymous Words)',
              'वाक्य या वाक्यांश के लिए एक शब्द (One-word Substitution)',
              '(ब) शब्द-शुद्धि (Word Correction / Spelling Accuracy)',
            ],
          },
          {
            id: 'mains-p1-t3',
            title: '3. वाक्य-रचना (Sentence Structure & Correction)',
            marksLabel: '15 Marks',
            subtopics: [
              'रचना के आधार पर वाक्य परिवर्तन: सरल, मिश्र एवं संयुक्त वाक्य (Simple, Complex & Compound Sentence Transformation)',
              'व्याकरण के आधार पर वाक्य परिवर्तन: प्रश्नवाचक, विस्मयादिबोधक, सकारात्मक, नकारात्मक (Interrogative, Exclamatory, Affirmative, Negative)',
              'विराम चिह्न (Punctuation Marks)',
              'वाक्य शुद्धि (Sentence Correction) एवं स्लोगन लेखन (Slogan Writing)',
            ],
          },
          {
            id: 'mains-p1-t4',
            title: '4. मुहावरे एवं लोकोक्तियाँ (Idioms and Proverbs)',
            marksLabel: '10 Marks',
            subtopics: [
              'अर्थ एवं वाक्य प्रयोग (Meaning and Sentence Usage)',
            ],
          },
          {
            id: 'mains-p1-t5',
            title: '5. पत्र लेखन (Letter Writing)',
            marksLabel: '15 Marks',
            subtopics: [
              'अनौपचारिक एवं औपचारिक पत्र (Informal and Formal Official Letters)',
            ],
          },
          {
            id: 'mains-p1-t6',
            title: '6. प्रतिवेदन लेखन एवं प्रशासनिक शब्दावली अनुवाद (Report Writing & Administrative Translation)',
            marksLabel: '20 Marks (10 + 10)',
            subtopics: [
              '(अ) प्रतिवेदन लेखन (10 Marks): सरकारी एवं गैर-सरकारी कार्यालयों, विद्यालयों, संगठनों में घटित होने वाली घटनाओं पर आधारित प्रामाणिक विवरण तैयार करना',
              '(ब) हिन्दी के प्रशासनिक शब्दों का अंग्रेजी अनुवाद (10 Marks): Translation of Hindi Administrative Terms into English',
            ],
          },
          {
            id: 'mains-p1-t7',
            title: '7. बोधन (Unseen Passage Comprehension)',
            marksLabel: '15 Marks',
            subtopics: [
              'अपठित अवतरण पर पूछे गए बोध-प्रश्नों के उत्तर तैयार करना (Answering comprehension questions based on an unseen Hindi passage)',
            ],
          },
          {
            id: 'mains-p1-t8',
            title: '8. सार लेखन / सारांश / संक्षेपण (Precis Writing / Summarization)',
            marksLabel: '15 Marks',
            subtopics: [
              'विस्तृत लेख, निबन्ध, प्रतिवेदन, भाषण, पत्र आदि की विषय-सामग्री को छोटा करके लगभग एक तिहाई (1/3) रूप में प्रस्तुत करना',
            ],
          },
          {
            id: 'mains-p1-t9',
            title: '9. पल्लवन (Expansion of Ideas / Proverbs)',
            marksLabel: '10 Marks',
            subtopics: [
              'प्रसिद्ध सूत्रों, वाक्यों, सूक्तियों, कहावतों / लोकोक्तियों आदि की व्याख्या और विस्तार करना',
            ],
          },
          {
            id: 'mains-p1-t10',
            title: '10. हिन्दी अवतरण का अंग्रेजी में अनुवाद (Hindi-to-English Passage Translation)',
            marksLabel: '10 Marks',
            subtopics: [
              'Translation of a Hindi passage into English',
            ],
          },
          {
            id: 'mains-p1-t11',
            title: '11. अंग्रेजी अवतरण का हिन्दी में अनुवाद (English-to-Hindi Passage Translation)',
            marksLabel: '10 Marks',
            subtopics: [
              'Translation of an English passage into Hindi',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'mains-paper-2',
    paperNumber: 'Paper 2',
    title: 'Essay',
    subtitle: 'निबंध · Three Sub-Sections (A, B, C) · 700–800 Words per Essay · 50 Marks Each',
    marks: 150,
    duration: '03 Hours',
    qualifyingRule: 'Compulsory written paper; candidates write 1 essay (700–800 words) from each sub-section A, B, and C',
    meritRole: 'Counts in Mains 1500 & Final 1650 Merit',
    notes: [
      'Maximum Marks for the essay of 700–800 words limit from each section (A, B, and C) is 50 Marks (50 × 3 = 150 Marks).',
      'Evaluation Criteria: (1) Accuracy of Language and Grammar, Proper Word Selection, and Legible Handwriting; (2) Rendering of Original Thoughts related to the Subject; (3) Presentation of Multi-dimensional and Comprehensive Understanding of the Subject; (4) Systematic, Compatible, and Reasonable Revelation of Subject-related thoughts and Essay Style; (5) Clarity, Expression Ability and Expansion and Summarization ability with reference to the given subject.',
    ],
    units: [
      {
        id: 'mains-p2-sec-a',
        code: 'Section A',
        title: 'Literature, Society, Polity & Economy',
        marks: 50,
        topics: [
          {
            id: 'mains-p2-sec-a-t1',
            title: 'Section A Essay Themes (Write 1 Essay · 700–800 Words · 50 Marks)',
            subtopics: [
              '1. Literature and Culture',
              '2. Social sphere',
              '3. Political sphere',
              '4. Economic sphere: Agriculture, Industry and Trade',
            ],
          },
        ],
      },
      {
        id: 'mains-p2-sec-b',
        code: 'Section B',
        title: 'Science, Environment, Current Affairs, Calamities & National Programmes',
        marks: 50,
        topics: [
          {
            id: 'mains-p2-sec-b-t1',
            title: 'Section B Essay Themes (Write 1 Essay · 700–800 Words · 50 Marks)',
            subtopics: [
              '1. Science, Environment and Technology',
              '2. National and International Events',
              '3. Natural Calamities: Landslide, Earthquake, Deluge, Drought, etc.',
              '4. National Development Programmes and projects',
            ],
          },
        ],
      },
      {
        id: 'mains-p2-sec-c',
        code: 'Section C',
        title: 'Uttarakhand Specific Essay Themes',
        marks: 50,
        topics: [
          {
            id: 'mains-p2-sec-c-t1',
            title: 'Section C Essay Themes (Write 1 Essay · 700–800 Words · 50 Marks)',
            subtopics: [
              '1. Social structure of Uttarakhand',
              '2. History and Culture, Art and Literature in Uttarakhand',
              '3. Economic and Geographic Scenario of Uttarakhand, Tourism and Migration in Uttarakhand',
              '4. Environment & Disaster and Disaster Management in Uttarakhand',
              '5. Women Empowerment in Uttarakhand',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'mains-paper-3',
    paperNumber: 'Paper 3',
    title: 'General Studies I',
    subtitle: 'Indian Heritage and Culture, History and Geography of the World and Society',
    marks: 200,
    duration: '03 Hours',
    qualifyingRule: 'Compulsory Descriptive Paper',
    meritRole: 'Counts in Mains 1500 & Final 1650 Merit',
    units: [
      {
        id: 'mains-p3-u1',
        code: 'Part I',
        title: 'Indian Heritage, Culture & Modern History (India & World)',
        topics: [
          {
            id: 'mains-p3-t1',
            title: 'Indian Culture & Heritage',
            subtopics: [
              'Salient aspects of Art Forms, Literature and Architecture from ancient to modern times',
            ],
          },
          {
            id: 'mains-p3-t2',
            title: 'Modern Indian History & Freedom Struggle',
            subtopics: [
              'Modern Indian history from about the middle of the eighteenth century until the present – significant events, personalities, issues',
              'The Freedom Struggle – its various stages and important contributors / contributions from different parts of the country',
              'Post-independence consolidation and reorganization within the country',
            ],
          },
          {
            id: 'mains-p3-t3',
            title: 'History of the World (18th Century Onwards)',
            subtopics: [
              'Industrial Revolution, World Wars, re-drawal of national boundaries, colonization, decolonization',
              'Political philosophies like communism, capitalism, socialism etc. – their forms and effect on the society',
            ],
          },
        ],
      },
      {
        id: 'mains-p3-u2',
        code: 'Part II',
        title: 'Indian Society',
        topics: [
          {
            id: 'mains-p3-t4',
            title: 'Salient Features, Social Issues & Empowerment',
            subtopics: [
              'Salient features of Indian Society, Diversity of India',
              'Role of women and women\'s organization, population and associated issues, poverty and developmental issues, urbanization, their remedies',
              'Effects of globalization on Indian society',
              'Social empowerment, communalism, regionalism & secularism',
            ],
          },
        ],
      },
      {
        id: 'mains-p3-u3',
        code: 'Part III',
        title: 'Geography of the World & India',
        topics: [
          {
            id: 'mains-p3-t5',
            title: 'Physical Geography, Resources, Industries & Geophysical Phenomena',
            subtopics: [
              'Salient features of world\'s physical geography',
              'Distribution of key natural resources across the world (including South Asia and the Indian sub-continent); factors responsible for the location of primary, secondary, and tertiary sector industries in various parts of the world (including India)',
              'Important Geophysical phenomena such as earthquakes, Tsunami, Volcanic activity, cyclone etc., geographical features and their location – changes in critical geographical features (including water-bodies and ice-caps) and in flora and fauna and the effects of such changes',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'mains-paper-4',
    paperNumber: 'Paper 4',
    title: 'General Studies II',
    subtitle: 'Governance, Constitution, Polity, Social Justice and International Relations',
    marks: 200,
    duration: '03 Hours',
    qualifyingRule: 'Compulsory Descriptive Paper',
    meritRole: 'Counts in Mains 1500 & Final 1650 Merit',
    units: [
      {
        id: 'mains-p4-u1',
        code: 'Part I',
        title: 'Indian Constitution, Federalism & Organs of Government',
        topics: [
          {
            id: 'mains-p4-t1',
            title: 'Constitution, Federal Structure & Separation of Powers',
            subtopics: [
              'Indian Constitution – historical underpinnings, evolution, features, amendments, significant provisions and basic structure',
              'Functions and responsibilities of the Union and the States, issues and challenges pertaining to the federal structure, devolution of powers and finances up to local levels and challenges therein',
              'Separation of powers between various organs; dispute redressal mechanisms and institutions',
              'Comparison of the Indian constitutional scheme with that of other countries',
            ],
          },
          {
            id: 'mains-p4-t2',
            title: 'Legislature, Executive, Judiciary & Constitutional/Statutory Bodies',
            subtopics: [
              'Parliament and State legislatures – structure, functioning, conduct of business, powers & privileges and issues arising out of these',
              'Structure, organization and functioning of the Executive and the Judiciary – Ministries and Departments of the Government; pressure groups and formal/informal associations and their role in the polity',
              'Salient features of the Representation of People\'s Act',
              'Appointment to various Constitutional posts, powers, functions and responsibilities of various Constitutional Bodies',
              'Statutory, regulatory and various quasi-judicial bodies',
            ],
          },
        ],
      },
      {
        id: 'mains-p4-u2',
        code: 'Part II',
        title: 'Governance & Social Justice',
        topics: [
          {
            id: 'mains-p4-t3',
            title: 'Development Policies, Welfare Schemes & Social Sector',
            subtopics: [
              'Government policies and interventions for development in various sectors and issues arising out of their design and implementation',
              'Development processes and the development industry – the role of NGOs, SHGs, various groups and associations, donors, charities, institutional and other stakeholders',
              'Welfare schemes for vulnerable sections of the population by the Centre and States and the performance of these schemes; mechanisms, laws, institutions and Bodies constituted for the protection and betterment of these vulnerable sections',
              'Issues relating to development and management of Social Sector/Services relating to Health, Education, Human Resources',
              'Issues relating to poverty and hunger',
            ],
          },
          {
            id: 'mains-p4-t4',
            title: 'Governance, Transparency & Role of Civil Services',
            subtopics: [
              'Important aspects of governance, transparency and accountability, e-governance – applications, models, successes, limitations, and potential; citizens charters, transparency & accountability and institutional and other measures',
              'Role of civil services in a democracy',
            ],
          },
        ],
      },
      {
        id: 'mains-p4-u3',
        code: 'Part III',
        title: 'International Relations',
        topics: [
          {
            id: 'mains-p4-t5',
            title: 'India\'s Neighbourhood, Groupings & Global Institutions',
            subtopics: [
              'India and its neighborhood – relations',
              'Bilateral, regional and global groupings and agreements involving India and/or affecting India\'s interests',
              'Effect of policies and politics of developed and developing countries on India\'s interests, Indian diaspora',
              'Important International institutions, agencies and fora – their structure, mandate',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'mains-paper-5',
    paperNumber: 'Paper 5',
    title: 'General Studies III',
    subtitle: 'Technology, Economic Development, Biodiversity, Environment, Security and Disaster Management',
    marks: 200,
    duration: '03 Hours',
    qualifyingRule: 'Compulsory Descriptive Paper',
    meritRole: 'Counts in Mains 1500 & Final 1650 Merit',
    units: [
      {
        id: 'mains-p5-u1',
        code: 'Part I',
        title: 'Economic Development, Agriculture & Infrastructure',
        topics: [
          {
            id: 'mains-p5-t1',
            title: 'Planning, Growth, Budgeting & Liberalization',
            subtopics: [
              'Indian Economy and issues relating to planning, mobilization of resources, growth, development and employment',
              'Inclusive growth and issues arising from it',
              'Government Budgeting',
              'Effects of liberalization on the economy, changes in industrial policy and their effects on industrial growth',
              'Infrastructure: Energy, Ports, Airports, Railways etc.; Investment models',
            ],
          },
          {
            id: 'mains-p5-t2',
            title: 'Agriculture, Food Security, Food Processing & Land Reforms',
            subtopics: [
              'Major crops – cropping patterns in various parts of the country; different types of irrigation and irrigation systems; storage, transport and marketing of agricultural produce and issues and related constraints; e-technology in the aid of farmers',
              'Issues related to direct and indirect farm subsidies and minimum support prices; Public Distribution System – objectives, functioning, limitations, revamping; issues of buffer stocks and food security; Technology missions; economics of animal-rearing',
              'Food processing and related industries in India – scope and significance, location, upstream and downstream requirements, supply chain management',
              'Land reforms in India',
            ],
          },
        ],
      },
      {
        id: 'mains-p5-u2',
        code: 'Part II',
        title: 'Science & Technology, Environment & Disaster Management',
        topics: [
          {
            id: 'mains-p5-t3',
            title: 'Science and Technology & Intellectual Property',
            subtopics: [
              'Science and Technology – developments and their applications and effects in everyday life',
              'Achievements of Indians in science & technology; indigenization of technology and developing new technology',
              'Awareness in the fields of IT, Space, Computers, robotics, nano-technology, bio-technology and issues relating to intellectual property rights',
            ],
          },
          {
            id: 'mains-p5-t4',
            title: 'Environment, Biodiversity & Disaster Management',
            subtopics: [
              'Conservation, environmental pollution and degradation, environmental impact assessment',
              'Disaster and disaster management',
            ],
          },
        ],
      },
      {
        id: 'mains-p5-u3',
        code: 'Part III',
        title: 'Internal Security',
        topics: [
          {
            id: 'mains-p5-t5',
            title: 'Internal Security Challenges, Cyber Security & Border Management',
            subtopics: [
              'Linkages between development and spread of extremism',
              'Role of external state and non-state actors in creating challenges to internal security',
              'Challenges to internal security through communication networks, role of media and social networking sites in internal security challenges, basics of cyber security; money-laundering and its prevention',
              'Security challenges and their management in border areas – linkages of organized crime with terrorism',
              'Various Security forces and agencies and their mandate',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'mains-paper-6',
    paperNumber: 'Paper 6',
    title: 'General Studies IV',
    subtitle: 'Ethics, Integrity and Aptitude',
    marks: 200,
    duration: '03 Hours',
    qualifyingRule: 'Compulsory Descriptive & Case-Study Paper',
    meritRole: 'Counts in Mains 1500 & Final 1650 Merit',
    notes: [
      'This paper includes questions testing the candidate\'s attitude and approach to issues relating to integrity, probity in public life, and problem-solving approach to various issues and conflicts faced in dealing with society. Questions may utilize the case study approach to determine these aspects.',
    ],
    units: [
      {
        id: 'mains-p6-u1',
        code: 'Syllabus Areas',
        title: 'Ethics, Attitude, Civil Service Values, Probity & Case Studies',
        topics: [
          {
            id: 'mains-p6-t1',
            title: 'Ethics and Human Interface & Human Values',
            subtopics: [
              'Essence, determinants and consequences of Ethics in human actions; dimensions of ethics; ethics in private and public relationships',
              'Human values – lessons from the lives and teachings of great leaders, reformers and administrators; role of society and educational institutions in inculcating values',
            ],
          },
          {
            id: 'mains-p6-t2',
            title: 'Attitude & Foundational Values for Civil Service',
            subtopics: [
              'Attitude: content, structure, function; its influence and relation with thought and behavior; moral and political attitudes; social influence and persuasion',
              'Aptitude and foundational values for civil service: integrity, impartiality and non-partisanship, objectivity, dedication to public service, empathy, tolerance and compassion towards the weaker sections',
            ],
          },
          {
            id: 'mains-p6-t3',
            title: 'Emotional Intelligence & Moral Thinkers',
            subtopics: [
              'Emotional intelligence – concepts, and their utilities and application in administration and governance',
              'Contributions of moral thinkers and philosophers from India and the world',
            ],
          },
          {
            id: 'mains-p6-t4',
            title: 'Public / Civil Service Values and Ethics in Public Administration',
            subtopics: [
              'Status and problems; concerns and dilemmas in government and private institutions',
              'Laws, rules, regulations and conscience as sources of ethical guidance; accountability and ethical governance; strengthening of ethical and moral values in governance',
              'Ethical issues in international relations and funding; corporate governance',
            ],
          },
          {
            id: 'mains-p6-t5',
            title: 'Probity in Governance & Case Studies',
            subtopics: [
              'Concept of public service; philosophical basis of governance and probity',
              'Information sharing and transparency in government, Right to Information, Codes of Ethics, Codes of Conduct, Citizen\'s Charters, Work culture, Quality of service delivery, Utilization of public funds, challenges of corruption',
              'Case studies on the above issues',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'mains-paper-7',
    paperNumber: 'Paper 7',
    title: 'General Studies V — Uttarakhand',
    subtitle: 'Knowledge of State of Uttarakhand (History, Society, Culture, Polity & Current Affairs)',
    marks: 200,
    duration: '03 Hours',
    qualifyingRule: 'Compulsory State-Specific Descriptive Paper',
    meritRole: 'Counts in Mains 1500 & Final 1650 Merit',
    units: [
      {
        id: 'mains-p7-u1',
        code: 'Uttarakhand Paper V',
        title: 'History, Movements, Culture, Governance & Current Events of Uttarakhand',
        topics: [
          {
            id: 'mains-p7-t1',
            title: 'History of Uttarakhand',
            subtopics: [
              'Prehistoric period, Proto-historic period, Major archaeological sites of Uttarakhand',
              'Ancient tribes of Uttarakhand, Kunindas and Yaudheyas, Katyuri dynasty',
              'Parmar dynasty in Garhwal – Rule, Administration, Society, Economy',
              'Chand dynasty of Kumaon – Rule, Administration, Society, Economy',
              'Gorkha invasion and administration in Uttarakhand',
            ],
          },
          {
            id: 'mains-p7-t2',
            title: 'British Rule in Uttarakhand & Tehri State',
            subtopics: [
              'British Rule in Uttarakhand: Administrative System, Land Revenue, Forest Management, Economy, Education and Health System, Growth of Vernacular journalism in Uttarakhand',
              'Tehri State – Rule, Administration, Society, Economy, Religion and Culture',
              'National Movement, Prominent Freedom Fighters of Uttarakhand, Merger of the Tehri State',
            ],
          },
          {
            id: 'mains-p7-t3',
            title: 'Popular Movements in Uttarakhand',
            subtopics: [
              'Coolie Begar Movement, Dola Palki Movement, Chipko Movement, Anti-Liquor Movement',
              'Social Reformers of Uttarakhand; Anti-princely Tehri State movement',
              'Movement for separate Uttarakhand state and its immediate and long-term consequences',
            ],
          },
          {
            id: 'mains-p7-t4',
            title: 'Society and Culture of Uttarakhand',
            subtopics: [
              'Family, Marriage and kinship system in Uttarakhand; Caste system and caste mobility in Uttarakhand: Scheduled Castes, Scheduled Tribes and Other Backward Classes in Uttarakhand',
              'Rural Power Structure, Urbanization and Industrialization in Uttarakhand',
              'Folk Songs, Folk dance and craft; Prominent Folk singers and folk artists of Uttarakhand',
              'Musical instruments, paintings, costumes, food habits',
              'Religious places and Temples of Uttarakhand, Fairs and Festivals, Dialects and crafts of Uttarakhand',
            ],
          },
          {
            id: 'mains-p7-t5',
            title: 'Uttarakhand State: Political System, Local Administration & Public Policy',
            subtopics: [
              'Political System in Uttarakhand, Party Politics, Regional Parties, Pressure groups',
              'Administrative system: Structure of the state government, Cabinet and Departments, Administrative Agencies and District and Tehsil level Administration; State Public Service Commission, Lok Ayukta, State Vigilance Agency',
              'Local Self-Government in Uttarakhand: Nature of urban local bodies and Panchayati Raj institutions in Uttarakhand, State Finance Commission, State Election Commission',
              'Public Policy in Uttarakhand: Good governance – Citizen\'s Charter and e-governance, prevention of corruption and Lokpal and Lokayukta, Right to Information, Right to Education, Right to Service, Women Empowerment, MNREGA, Soldier\'s Welfare and rehabilitation etc.; Important Aayog (Commissions) in Uttarakhand',
            ],
          },
          {
            id: 'mains-p7-t6',
            title: 'Current Events in the Context of Uttarakhand State',
            subtopics: [
              'Current events, policies, institutions, and socio-political developments in the context of Uttarakhand state',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'mains-paper-8',
    paperNumber: 'Paper 8',
    title: 'General Studies VI — Uttarakhand',
    subtitle: 'Knowledge of State of Uttarakhand (Geography, Economy, Disaster Management & Human Resource Development)',
    marks: 200,
    duration: '03 Hours',
    qualifyingRule: 'Compulsory State-Specific Descriptive Paper',
    meritRole: 'Counts in Mains 1500 & Final 1650 Merit',
    units: [
      {
        id: 'mains-p8-u1',
        code: 'Part A',
        title: 'Geography, Resources, Tourism & Population of Uttarakhand',
        topics: [
          {
            id: 'mains-p8-t1',
            title: 'Geography of Uttarakhand',
            subtopics: [
              'Location, Extent and Strategic Importance, Structure and Relief, Climate, Drainage System, Natural Vegetation, Soil, Glaciers, Lakes and Climate Change',
              'Resources – Forest, Water, Minerals and Land, Agriculture, Irrigation, Horticulture, Animal Husbandry, Industry; Transport – Road, Rail and Air',
              'Hydro-electric Projects, Water Scarcity and Solution',
              'Tourism – Problems and Prospects',
              'National Parks and Wildlife Sanctuaries',
            ],
          },
          {
            id: 'mains-p8-t2',
            title: 'Population, Migration, Urbanization & Human Development',
            subtopics: [
              'Population – Growth Rate, Density, Distribution, Sex Ratio, Literacy',
              'Migration – Pattern, Problem and Solution',
              'Rural Settlement – types and patterns; Urbanization and cities, Smart City',
              'Tribal habitat, Human Development Index',
            ],
          },
        ],
      },
      {
        id: 'mains-p8-u2',
        code: 'Part B',
        title: 'Economy, Public Finance & Welfare Programs of Uttarakhand',
        topics: [
          {
            id: 'mains-p8-t3',
            title: 'Economy, Natural Resources, Industry & Infrastructure',
            subtopics: [
              'Economy of Uttarakhand – Main features of the state\'s economy; Natural Resources – Water, Forests, Minerals etc.',
              'Economic profile of the State: State Domestic Product and its Components, Per Capita Income; Major sources of income: Agriculture, Horticulture, Medicinal Plants, Forest products, and Tourism etc.',
              'Industrial development: State MSME Policy, Large, Medium, Small, Cottage and Handicraft Industries, Investment scenario, Problems and Possibilities',
              'Infrastructure: Physical – Road, Rail and Air transport; Banking and Financial Institutions, Education, Health, Energy, Communication, Self Help Groups (SHGs)',
            ],
          },
          {
            id: 'mains-p8-t4',
            title: 'Economic Planning, Public Finance, Economic Problems & Welfare',
            subtopics: [
              'Economic Planning and Policies – State annual plans, Development Programmes, Schemes and Policies; Decentralized Planning – Panchayati Raj Institutions and Urban Local Bodies',
              'Public Finance: Revenue receipts, State Taxes, Public Expenditure, Uttarakhand\'s Budget',
              'Major economic problems of the State – Poverty, Migration, Natural Disasters, Environmental degradation',
              'Welfare programs – Youth, Child and Women welfare programs, Poverty alleviation programs, MNREGA, Food and Civil supply, Soldiers\' welfare and rehabilitation etc.',
            ],
          },
        ],
      },
      {
        id: 'mains-p8-u3',
        code: 'Part C',
        title: 'Disaster Management in Uttarakhand',
        topics: [
          {
            id: 'mains-p8-t5',
            title: 'Natural & Anthropogenic Disasters, NDMA/SDRF & Mitigation',
            subtopics: [
              'Disaster Management: Nature, types and effects; Important factors of natural disasters and efforts to reduce them',
              'Denudation, Earthquake, Cloud-burst, Forest Fire, Drought & Avalanche etc.; Difficulties in disaster management; Ecologically Sensitive Areas; Role of NDRF and SDRF',
              'Disaster Management Act, 2005, National Disaster Management Authority (NDMA); Disasters and impact due to Anthropogenic activities; Efforts of Uttarakhand Government',
            ],
          },
        ],
      },
      {
        id: 'mains-p8-u4',
        code: 'Part D',
        title: 'Human Resource, Education & Health in Uttarakhand',
        topics: [
          {
            id: 'mains-p8-t6',
            title: 'Human Resource and Community Development in Uttarakhand',
            subtopics: [
              'Employment and Development: Human resource management and human resource development and its indicators in Uttarakhand',
              'Nature and types of unemployment problem in Uttarakhand; Uttarakhand government schemes',
              'Rural development and community development schemes – role of related institutions and organizations including centrally and state sponsored schemes',
            ],
          },
          {
            id: 'mains-p8-t7',
            title: 'Education in Uttarakhand',
            subtopics: [
              'Role of education in human resource development and social change',
              'System of education in Uttarakhand – problems and issues (including universalization and professionalization), education for women and other socially and economically deprived sections and minorities',
              'Right to Education, Sarva Shiksha Abhiyan and National Secondary Education Abhiyan in Uttarakhand',
              'Status of higher, technical and professional education in Uttarakhand; Role of various institutions (including Centre, State and other organizations) in the improvement of education',
            ],
          },
          {
            id: 'mains-p8-t8',
            title: 'Health as a Component of Human Resource Development in Uttarakhand',
            subtopics: [
              'Health care system in Uttarakhand',
              'National Rural Health Mission and other related schemes',
              'Health and Nutrition',
              'Food Security Act etc.',
            ],
          },
        ],
      },
    ],
  },
];

export const UKPSC_INTERVIEW_PAPERS: SyllabusPaper[] = [
  {
    id: 'interview-personality-test',
    paperNumber: 'Stage III',
    title: 'Interview / Personality Test',
    subtitle: 'Final Oral Assessment · Combined with Mains (1500 Marks) for 1650 Final Merit',
    marks: 150,
    duration: 'In-Person Board Interview',
    qualifyingRule: 'Conducted for candidates who qualify the Main Written Examination',
    meritRole: 'Counts in Final 1650 Merit (Mains 1500 + Interview 150)',
    units: [
      {
        id: 'interview-u1',
        code: 'Official Mandate',
        title: 'Personality Test Evaluation Scope',
        marks: 150,
        topics: [
          {
            id: 'interview-t1',
            title: 'Matters of General Interest & Academic Background',
            subtopics: [
              'The test will relate to matters of general interest keeping matters of academic interest in view',
            ],
          },
          {
            id: 'interview-t2',
            title: 'Core Candidate Attributes Evaluated',
            subtopics: [
              'General awareness (State of Uttarakhand, National, and International affairs)',
              'Intelligence and analytical judgment',
              'Character and administrative integrity',
              'Expression power / personality and communication clarity',
              'General suitability for Uttarakhand State Civil Services',
            ],
          },
        ],
      },
    ],
  },
];

export function getAllUkpscSyllabusTopicIds(): string[] {
  const allPapers = [...UKPSC_PRELIMS_PAPERS, ...UKPSC_MAINS_PAPERS, ...UKPSC_INTERVIEW_PAPERS];
  return allPapers.flatMap((paper) =>
    paper.units.flatMap((unit) => unit.topics.map((topic) => topic.id))
  );
}
