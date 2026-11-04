export const ASSESSMENT_QUESTIONS = [
    // SECTION 1: STUDENT INFORMATION
    {
        id: "q_student_info",
        sectionId: "student-info",
        sectionTitle: "Student Profile Basics",
        questionNumberDisplay: 1,
        totalQuestionsEstimate: 34,
        title: "Let's start with your background",
        subtitle: "Baseline profile data enables counsellors and psychologists to contextualize your academic tier and admission readiness.",
        microcopy: "Welcome! Your data is protected and strictly used to personalize your counselling roadmap.",
        type: "compound-student-info"
    },
    // SECTION 2: ACADEMIC PROFILE
    {
        id: "q_academic_scores",
        sectionId: "academics",
        sectionTitle: "Academic Foundation",
        questionNumberDisplay: 2,
        totalQuestionsEstimate: 34,
        title: "Your Academic Records & Track Record",
        subtitle: "Universities evaluate historical performance to gauge curriculum rigor, credit transfers, and admission probability.",
        microcopy: "Be candid — international universities assess candidates holistically, balancing grades with internships and intent.",
        type: "compound-academic"
    },
    // SECTION 3: CAREER PSYCHOLOGIST - COGNITIVE STYLE
    {
        id: "q_cognitive_style",
        sectionId: "psychology",
        sectionTitle: "Cognitive Psychology & Work Archetype",
        questionNumberDisplay: 3,
        totalQuestionsEstimate: 34,
        title: "How does your brain naturally tackle complex, unfamiliar problems?",
        subtitle: "A career psychologist analyzes how you process ambiguity, synthesize clues, and formulate solutions.",
        microcopy: "There is no 'wrong' style; high-performing leaders leverage distinct cognitive temperaments.",
        type: "single-choice",
        options: [
            {
                id: "Analytical & Data-Driven",
                label: "Analytical & Data-Driven",
                sublabel: "Deconstruct into numbers, logical trees, metric proofs, and empirical root causes.",
                iconName: "BarChart3"
            },
            {
                id: "Creative & Generative",
                label: "Creative & Generative",
                sublabel: "Explore lateral ideas, design prototypes, intuitive leaps, and unconventional patterns.",
                iconName: "Palette"
            },
            {
                id: "Human-Centric & Empathetic",
                label: "Human-Centric & Empathetic",
                sublabel: "Understand psychological motivations, team consensus, empathy, and user behavior.",
                iconName: "HeartHandshake"
            },
            {
                id: "Strategic & Executive",
                label: "Strategic & Executive",
                sublabel: "Focus on commercial ROI, leverage points, resource allocation, and big-picture execution.",
                iconName: "Crown"
            },
            {
                id: "Practical & Experimental",
                label: "Practical & Experimental",
                sublabel: "Hands-on trial and error, physical testing, direct tinkering, and rapid tangible feedback.",
                iconName: "Wrench"
            }
        ]
    },
    // SECTION 4: CAREER PSYCHOLOGIST - WORK ENVIRONMENT & PRESSURE
    {
        id: "q_work_environment_pressure",
        sectionId: "psychology",
        sectionTitle: "Workplace Dynamics & Pressure Tolerance",
        questionNumberDisplay: 4,
        totalQuestionsEstimate: 34,
        title: "What organizational environment and pressure brings out your peak performance?",
        subtitle: "Aligning your psychological temperament with corporate work culture is the key to thriving post-graduation.",
        microcopy: "Helps counsellors steer you toward high-velocity tech hubs, regulated industries, or research labs.",
        type: "single-choice",
        options: [
            {
                id: "High-Velocity Startup / Agile",
                label: "High-Velocity Startup / Agile",
                sublabel: "Fast-moving, ambiguous, fluid responsibilities, rapid iterations, and extreme ownership.",
                iconName: "Rocket"
            },
            {
                id: "Structured Corporate Enterprise",
                label: "Structured Corporate Enterprise",
                sublabel: "Global multinational, clear hierarchy, documented SOPs, predictable advancement ladders.",
                iconName: "Building2"
            },
            {
                id: "Deep-Work Research / Laboratory",
                label: "Deep-Work Research / Laboratory",
                sublabel: "Quiet, uninterrupted focus, intellectual depth, peer reviews, and multi-year project horizons.",
                iconName: "FlaskConical"
            },
            {
                id: "Client Consulting & Advisory",
                label: "Client Consulting & Advisory",
                sublabel: "High-stakes deliverables, client pitches, diverse industries, and intense intellectual sprints.",
                iconName: "Briefcase"
            },
            {
                id: "Civic / Public Purpose",
                label: "Mission-Driven / Civic Purpose",
                sublabel: "Non-profit, healthcare, clean-tech, or policy entities where societal impact trumps corporate speed.",
                iconName: "Globe"
            }
        ]
    },
    // SECTION 5: CAREER PSYCHOLOGIST - CAREER ANCHORS (SCHEIN MODEL)
    {
        id: "q_career_anchor",
        sectionId: "psychology",
        sectionTitle: "Vocational Motivation & Career Anchors",
        questionNumberDisplay: 5,
        totalQuestionsEstimate: 34,
        title: "What is your primary Career Anchor — the non-negotiable core value you will not surrender?",
        subtitle: "Based on Edgar Schein's Career Anchor psychometric framework, this defines your vocational north star.",
        microcopy: "When forced to choose between money, autonomy, stability, or craft, this anchor governs your choice.",
        type: "single-choice",
        options: [
            {
                id: "Technical/Functional Mastery",
                label: "Technical / Functional Mastery",
                sublabel: "Becoming the definitive subject-matter authority in a rigorous craft or engineering domain.",
                iconName: "Award"
            },
            {
                id: "General Managerial Competence",
                label: "General Managerial Competence",
                sublabel: "Directing teams, orchestrating business units, and holding accountability for organization results.",
                iconName: "Users"
            },
            {
                id: "Autonomy & Independence",
                label: "Autonomy & Independence",
                sublabel: "Freedom from corporate bureaucracy, flexible schedules, and directing your own work terms.",
                iconName: "Sparkles"
            },
            {
                id: "Security & Stability",
                label: "Security & Stability",
                sublabel: "Financial certainty, long-term employment safety, structured benefits, and low volatility.",
                iconName: "ShieldCheck"
            },
            {
                id: "Entrepreneurial Creativity",
                label: "Entrepreneurial Creativity",
                sublabel: "Building new ventures, launching novel products, taking calculated risks, and owning equity.",
                iconName: "Flame"
            },
            {
                id: "Pure Challenge & Problem Solving",
                label: "Pure Challenge & Problem Solving",
                sublabel: "Tackling seemingly unsolvable puzzles, intense competition, and overcoming difficult odds.",
                iconName: "Target"
            },
            {
                id: "Global Impact & Dedication to a Cause",
                label: "Global Impact & Dedication to a Cause",
                sublabel: "Aligning your daily labor with improving the planet, human health, or educational equality.",
                iconName: "Heart"
            }
        ]
    },
    // SECTION 6: CAREER CLARITY
    {
        id: "q_career_clarity_level",
        sectionId: "career-clarity",
        sectionTitle: "Career Vision & Focus",
        questionNumberDisplay: 6,
        totalQuestionsEstimate: 34,
        title: "How clear are you about your immediate post-study career trajectory?",
        subtitle: "Be honest — whether you have a crystal-clear vision or are comparing open horizons, both are completely valid.",
        microcopy: "Understanding your current clarity level prevents locking prematurely into over-specialized degrees.",
        type: "single-choice",
        options: [
            { id: "1", label: "I have no idea yet", sublabel: "Exploring open pathways and looking for broad vocational discovery", iconName: "Compass" },
            { id: "2", label: "I have a few ideas", sublabel: "Comparing 2–3 divergent fields or industries", iconName: "HelpCircle" },
            { id: "3", label: "I have a general direction", sublabel: "E.g., somewhere within Tech, Analytics, or Management", iconName: "MapPin" },
            { id: "4", label: "I know the career area I want", sublabel: "E.g., Quantitative Risk, Autonomous Systems, or Cloud Architecture", iconName: "Target" },
            { id: "5", label: "I have a specific career goal", sublabel: "E.g., Senior Quantitative Risk Analyst at an institutional investment fund", iconName: "CheckCircle2" }
        ]
    },
    // SECTION 7: CAREER GOALS
    {
        id: "q_career_primary_goals",
        sectionId: "career-clarity",
        sectionTitle: "Career Vision & Focus",
        questionNumberDisplay: 7,
        totalQuestionsEstimate: 34,
        title: "What are your primary goals after studying abroad?",
        subtitle: "Select up to 3 core drivers that represent your definition of post-graduation success.",
        microcopy: "This helps counsellors prioritize countries with matching post-study work regulations.",
        type: "multi-choice",
        maxSelections: 3,
        options: [
            { id: "High-paying career", label: "High-Paying Career", sublabel: "Maximizing early compensation and financial trajectory", iconName: "TrendingUp" },
            { id: "International work experience", label: "International Work Experience", sublabel: "Gaining 2–4 years on-the-ground global corporate exposure", iconName: "Briefcase" },
            { id: "Become a specialist", label: "Become a Domain Specialist", sublabel: "Deep technical mastery in a high-demand niche", iconName: "Award" },
            { id: "Move into management", label: "Move into Management & Leadership", sublabel: "Transitioning from operational execution into leadership", iconName: "Users" },
            { id: "Professional qualification", label: "Recognized Global Qualification", sublabel: "Chartered status, CPA, CFA, or accredited license", iconName: "BookOpen" },
            { id: "Entrepreneurship", label: "Entrepreneurship & Startups", sublabel: "Starting an innovative venture or joining early-stage tech", iconName: "Rocket" },
            { id: "Research / academia", label: "Research / Academic Doctorate", sublabel: "Publishing papers, doctoral studies, or laboratory innovation", iconName: "Microscope" },
            { id: "Improve career prospects in India", label: "Accelerate Career Back in India", sublabel: "Leveraging international prestige to fast-track in domestic MNCs", iconName: "Building2" },
            { id: "International exposure", label: "Global Cultural Exposure", sublabel: "Broadening worldview and expanding international networks", iconName: "Globe" },
            { id: "Long-term migration / settlement", label: "Long-Term Settlement / PR Pathway", sublabel: "Evaluating countries with sustainable immigration structures", iconName: "Home" },
            { id: "I am not sure yet", label: "Still Exploring Options", sublabel: "Open to where the strongest opportunities emerge", iconName: "Sparkles" }
        ]
    },
    // SECTION 8: 10-YEAR LONG-TERM HORIZON
    {
        id: "q_long_term_vision_10yr",
        sectionId: "career-clarity",
        sectionTitle: "Long-Term 10-Year Career Horizon",
        questionNumberDisplay: 8,
        totalQuestionsEstimate: 34,
        title: "Where do you envision yourself 7–10 years after completing your degree?",
        subtitle: "A psychologist evaluates whether your immediate degree aligns with your long-term occupational destination.",
        microcopy: "Long-term clarity separates students who plateau after 3 years from those who accelerate rapidly.",
        type: "single-choice",
        options: [
            {
                id: "Senior Technical / Domain Authority",
                label: "Senior Technical / Principal Specialist",
                sublabel: "Staff Engineer, Chief Data Scientist, or Senior Clinical Expert guiding technical architectures.",
                iconName: "Code2"
            },
            {
                id: "Executive Management (VP / C-Suite)",
                label: "Corporate Executive (Director, VP, C-Suite)",
                sublabel: "Overseeing business units, managing multimillion budgets, and steering organizational strategy.",
                iconName: "Crown"
            },
            {
                id: "Tech Startup Founder / Entrepreneur",
                label: "Venture Founder / Startup CEO",
                sublabel: "Bootstrapping or scaling your own venture with international angel or venture capital.",
                iconName: "Rocket"
            },
            {
                id: "Global Management Consultant",
                label: "Global Strategy / Management Partner",
                sublabel: "Advising enterprise leadership on cross-border transactions, AI transformations, and restructuring.",
                iconName: "LineChart"
            },
            {
                id: "Research Fellow / Professor",
                label: "Senior Research Fellow / Academic Professor",
                sublabel: "Leading breakthrough labs, securing prestigious grants, and contributing to global knowledge.",
                iconName: "BookOpenCheck"
            },
            {
                id: "Policy / Social Impact Director",
                label: "Public Policy / Sustainability Director",
                sublabel: "Influencing governmental regulations, ESG directives, and international NGOs.",
                iconName: "Globe"
            }
        ]
    },
    // SECTION 9: RISK APPETITE & MOBILITY
    {
        id: "q_career_risk_tolerance",
        sectionId: "psychology",
        sectionTitle: "Psychological Risk & Career Mobility",
        questionNumberDisplay: 9,
        totalQuestionsEstimate: 34,
        title: "What is your comfort level with career risk, volatility, and non-traditional compensation?",
        subtitle: "Do you thrive with high stakes and variable upside, or do you prioritize financial safety and predictability?",
        microcopy: "Critical for choosing between startup-centric ecosystems (US/Berlin/Dublin) and stable corporate centers.",
        type: "single-choice",
        options: [
            {
                id: "High Risk / High Growth (Equity, Variable Pay, Early-Stage)",
                label: "High Risk & Maximum Upside",
                sublabel: "Willing to accept equity, variable bonuses, and early-stage ambiguity for exponential career velocity.",
                iconName: "TrendingUp"
            },
            {
                id: "Calculated Risk (Growing Mid-Market, Structured Mobility)",
                label: "Calculated & Moderate Risk",
                sublabel: "Prefer well-funded scale-ups or multinational rotation programs with clear promotional milestones.",
                iconName: "Layers"
            },
            {
                id: "Risk-Averse / Stable (Predictable Growth, High Job Security)",
                label: "Risk-Averse & Highly Structured",
                sublabel: "Prioritize fixed compensation, strong severance protections, guaranteed tenure, and minimal volatility.",
                iconName: "ShieldCheck"
            }
        ]
    },
    // SECTION 10: TEAM DYNAMICS & COLLABORATION ROLE
    {
        id: "q_team_dynamics_role",
        sectionId: "psychology",
        sectionTitle: "Interpersonal Dynamics & Team Role",
        questionNumberDisplay: 10,
        totalQuestionsEstimate: 34,
        title: "In a high-stakes group project or team crisis, what role do you naturally gravitate toward?",
        subtitle: "Psychologists use team dynamic analysis to ensure you don't pick degrees requiring opposite social temperaments.",
        microcopy: "Knowing your social baseline helps you excel in multicultural university seminar teams.",
        type: "single-choice",
        options: [
            {
                id: "Autonomous Specialist (Deep Individual Contributor)",
                label: "Autonomous Specialist (Deep Contributor)",
                sublabel: "I prefer tackling the hardest technical or analytical slice in quiet isolation, delivering perfection.",
                iconName: "Terminal"
            },
            {
                id: "People Leader & Motivator",
                label: "Team Driver & Captain",
                sublabel: "I naturally take charge of timelines, rally team morale, delegate roles, and own final presentation.",
                iconName: "Users"
            },
            {
                id: "Cross-Functional Diplomat & Bridge",
                label: "Cross-Functional Diplomat & Synthesizer",
                sublabel: "I bridge technical geeks and business leaders, defusing conflicts and translating concepts seamlessly.",
                iconName: "Handshake"
            },
            {
                id: "Strategic Optimizer & Problem Solver",
                label: "Critical Thinker & Quality Stress-Tester",
                sublabel: "I question underlying assumptions, spot hidden flaws, stress-test logic, and elevate total output quality.",
                iconName: "Search"
            }
        ]
    },
    // SECTION 11: NATURAL APTITUDE & INTEREST INVENTORY
    {
        id: "q_enjoyed_activities",
        sectionId: "interests",
        sectionTitle: "Interest & Natural Aptitude",
        questionNumberDisplay: 11,
        totalQuestionsEstimate: 34,
        title: "Which activities energize and interest you most?",
        subtitle: "Select up to 5 activities you naturally enjoy. We map these to global career clusters and emergent course curricula.",
        microcopy: "Choose based on what you actually enjoy doing, not what seems most prestigious.",
        type: "multi-choice",
        maxSelections: 5,
        minSelections: 1,
        options: [
            { id: "Analysing data", label: "Analysing data", sublabel: "Spotting patterns, trends & numbers", iconName: "BarChart3" },
            { id: "Solving mathematical problems", label: "Solving math problems", sublabel: "Puzzles, quantitative logic & proofs", iconName: "Calculator" },
            { id: "Programming / technology", label: "Programming / technology", sublabel: "Writing code, debugging & building apps", iconName: "Terminal" },
            { id: "Designing products", label: "Designing products", sublabel: "Digital UX, hardware prototypes & tools", iconName: "Layers" },
            { id: "Creating visual content", label: "Creating visual content", sublabel: "Graphics, 3D renders, video & arts", iconName: "Palette" },
            { id: "Writing", label: "Writing & Editing", sublabel: "Articles, prose, technical docs & stories", iconName: "FileText" },
            { id: "Public speaking", label: "Public speaking & pitching", sublabel: "Presenting ideas & persuading crowds", iconName: "Mic" },
            { id: "Marketing", label: "Marketing & Growth", sublabel: "Campaigns, branding & consumer habits", iconName: "Megaphone" },
            { id: "Selling / negotiation", label: "Selling / negotiation", sublabel: "Closing deals, agreements & contracts", iconName: "Handshake" },
            { id: "Managing people", label: "Managing people & teams", sublabel: "Coordinating schedules & resolving team conflicts", iconName: "Users" },
            { id: "Starting businesses", label: "Starting businesses", sublabel: "Spotting market gaps & founding ventures", iconName: "Rocket" },
            { id: "Financial analysis", label: "Financial analysis", sublabel: "Investments, budgeting & valuation models", iconName: "Coins" },
            { id: "Scientific research", label: "Scientific research", sublabel: "Laboratory experiments & testing hypotheses", iconName: "FlaskConical" },
            { id: "Healthcare", label: "Healthcare & clinical support", sublabel: "Medical care, patient wellbeing & therapy", iconName: "Stethoscope" },
            { id: "Engineering", label: "Engineering & Mechanics", sublabel: "Structural, electrical & physical systems", iconName: "Wrench" },
            { id: "Law / policy", label: "Law / policy & governance", sublabel: "Regulations, statutes, justice & civic rules", iconName: "Scale" },
            { id: "Psychology", label: "Psychology & human behaviour", sublabel: "Understanding thoughts, habits & emotions", iconName: "Brain" },
            { id: "Education", label: "Education & Teaching", sublabel: "Mentoring others & structuring learning", iconName: "GraduationCap" },
            { id: "Hospitality", label: "Hospitality & Guest Experience", sublabel: "Event orchestration, resorts & guest care", iconName: "ConciergeBell" },
            { id: "Food / cooking", label: "Food / culinary innovation", sublabel: "Flavour chemistry, formulation & culinary art", iconName: "Utensils" },
            { id: "Fashion", label: "Fashion & Apparel", sublabel: "Textiles, style aesthetics & merchandising", iconName: "Shirt" },
            { id: "Media", label: "Media & Journalism", sublabel: "Broadcasting, podcasts & digital channels", iconName: "Radio" },
            { id: "Sustainability / environment", label: "Sustainability & Environment", sublabel: "Clean energy, carbon tracking & ecology", iconName: "Leaf" },
            { id: "Working with machines", label: "Working with machines & hardware", sublabel: "Robotics, micro-controllers & fabrication", iconName: "Cpu" },
            { id: "Working with children", label: "Working with children / youth", sublabel: "Child development, early tutoring & guidance", iconName: "HeartHandshake" },
            { id: "Helping people", label: "Helping people & social causes", sublabel: "Community upliftment & non-profit impact", iconName: "Heart" },
            { id: "Researching new ideas", label: "Researching new ideas & trends", sublabel: "Deep-diving into future technologies", iconName: "Search" }
        ]
    },
    // SECTION 12: AI & FUTURE DISRUPTION
    {
        id: "q_ai_and_tech_disruption",
        sectionId: "psychology",
        sectionTitle: "Technological Agility & AI Future",
        questionNumberDisplay: 12,
        totalQuestionsEstimate: 34,
        title: "How do you view AI and rapid automation in your target career field?",
        subtitle: "Career psychologists evaluate how prepared students are for workforce transformation over the next decade.",
        microcopy: "The most successful international graduates embrace technological shifts rather than resist them.",
        type: "single-choice",
        options: [
            {
                id: "Early Adopter (AI-First & Continuous Upskilling)",
                label: "AI-First Early Adopter",
                sublabel: "I actively master AI tools, LLMs, and automation pipelines to augment my productivity 10x.",
                iconName: "Cpu"
            },
            {
                id: "Pragmatic Tool User (Adopts Proven Tech)",
                label: "Pragmatic Tool Adopter",
                sublabel: "I utilize technology when proven in industry; I prioritize solid domain mastery and core fundamentals.",
                iconName: "Briefcase"
            },
            {
                id: "Human-Centric Focus (Prioritizes EQ & Leadership)",
                label: "Human-Centric & Emotional Intelligence",
                sublabel: "I focus on skills machines cannot replicate: negotiation, empathy, ethics, and high-trust leadership.",
                iconName: "Brain"
            }
        ]
    },
    // SECTION 13: PROGRAMME TYPE
    {
        id: "q_programme_type",
        sectionId: "course-preference",
        sectionTitle: "Curriculum Preferences",
        questionNumberDisplay: 13,
        totalQuestionsEstimate: 34,
        title: "What style of curriculum or programme are you looking for?",
        subtitle: "Different countries and universities structure degrees differently (e.g. theoretical German universities vs hands-on Irish institutes).",
        microcopy: "This shapes whether we recommend traditional research faculties or agile industry polytechnics.",
        type: "single-choice",
        options: [
            { id: "Practical / industry-focused", label: "Practical / Industry-Focused", sublabel: "Hands-on projects, industry internships & co-op work terms", iconName: "Briefcase" },
            { id: "Highly technical", label: "Deeply Technical & Specialized", sublabel: "Coding, mathematical modeling, lab engineering & rigor", iconName: "Code2" },
            { id: "Business-oriented", label: "Business-Oriented & Applied", sublabel: "Case studies, leadership seminars & consulting projects", iconName: "LineChart" },
            { id: "Management-oriented", label: "Management & Strategic", sublabel: "Organizational leadership, strategy & corporate decision-making", iconName: "Crown" },
            { id: "Creative", label: "Creative & Studio-Centric", sublabel: "Portfolio development, critique studios & interactive craft", iconName: "Palette" },
            { id: "Research-oriented", label: "Research & Academic", sublabel: "Independent thesis, literature reviews & doctoral pathway", iconName: "BookOpenCheck" },
            { id: "Professional qualification", label: "Accredited Professional Qualification", sublabel: "Leads straight to bar exams, accounting charters, or clinical boards", iconName: "Award" },
            { id: "Science-oriented", label: "Pure & Applied Sciences", sublabel: "Biochemistry, physics, environmental labs & experimental design", iconName: "Atom" },
            { id: "Healthcare-oriented", label: "Healthcare & Patient-Centered", sublabel: "Public health policy, clinical administration & biomedicine", iconName: "Activity" },
            { id: "Still exploring", label: "Still Exploring", sublabel: "Seeking counsellor recommendations across course structures", iconName: "Sparkles" }
        ]
    },
    // SECTION 14: IMPORTANCE OF PRACTICAL EXPOSURE
    {
        id: "q_importance_practical",
        sectionId: "course-preference",
        sectionTitle: "Curriculum Preferences",
        questionNumberDisplay: 14,
        totalQuestionsEstimate: 34,
        title: "How critical is practical / industry exposure (e.g., Co-ops, Internships)?",
        subtitle: "Rate how much you weigh mandatory corporate internships or real-world practicums in your syllabus.",
        microcopy: "A high score steers us toward Canadian Co-op institutions, German UAS (Fachhochschulen), or Australian industry-partnered degrees.",
        type: "rating-scale",
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: "1 - Not vital (Theory is fine)",
        scaleMaxLabel: "5 - Crucial deal-breaker"
    },
    // SECTION 15: IMPORTANCE OF RANKING
    {
        id: "q_importance_ranking",
        sectionId: "course-preference",
        sectionTitle: "Curriculum Preferences",
        questionNumberDisplay: 15,
        totalQuestionsEstimate: 34,
        title: "How important is overall university ranking to you?",
        subtitle: "E.g., QS Top 100 or Times Higher Education global rank vs specialized department repute.",
        microcopy: "Helps us assess whether brand pedigree or specific course employability matters more.",
        type: "rating-scale",
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: "1 - Not important (Subject quality matters more)",
        scaleMaxLabel: "5 - Top tier brand is essential"
    },
    // SECTION 16: IMPORTANCE OF EMPLOYABILITY
    {
        id: "q_importance_employability",
        sectionId: "course-preference",
        sectionTitle: "Curriculum Preferences",
        questionNumberDisplay: 16,
        totalQuestionsEstimate: 34,
        title: "How important is immediate graduate employability and campus recruiting?",
        subtitle: "High graduate employment rates, alumni network density, and active employer fairs.",
        microcopy: "Strong employability focus prioritizes universities with dedicated enterprise partnerships.",
        type: "rating-scale",
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: "1 - Secondary priority",
        scaleMaxLabel: "5 - Paramount consideration"
    },
    // SECTION 17: IMPORTANCE OF DURATION
    {
        id: "q_importance_duration",
        sectionId: "course-preference",
        sectionTitle: "Curriculum Preferences",
        questionNumberDisplay: 17,
        totalQuestionsEstimate: 34,
        title: "How important is course duration to your timeline?",
        subtitle: "Do you favor fast-track 1-year degrees (UK, Ireland) or comprehensive 2-year degrees with summer internships (USA, Germany, Australia)?",
        microcopy: "1-year programs drastically reduce living costs; 2-year programs afford deeper networking and work permits.",
        type: "rating-scale",
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: "1 - Flexible on duration",
        scaleMaxLabel: "5 - Strict timeline preference"
    },
    // SECTION 18: DESTINATION PRIORITIES
    {
        id: "q_destination_priorities",
        sectionId: "country-discovery",
        sectionTitle: "Destination Priorities",
        questionNumberDisplay: 18,
        totalQuestionsEstimate: 34,
        title: "What matters most when choosing your study destination?",
        subtitle: "Select up to 4 primary factors that matter most to you and your family.",
        microcopy: "We don't pick a country on peer hype — we align it with your concrete criteria.",
        type: "multi-choice",
        maxSelections: 4,
        options: [
            { id: "Tuition fees", label: "Affordable Tuition & Living Costs", sublabel: "Low tuition fees or scholarship access", iconName: "BadgePercent" },
            { id: "Graduate salary", label: "High Graduate Starting Salaries", sublabel: "Earning potential in local currency", iconName: "Banknote" },
            { id: "Job opportunities", label: "Abundant Job Vacancies in My Field", sublabel: "Robust corporate hiring and industry hubs", iconName: "Building" },
            { id: "Post-study work options", label: "Generous Post-Study Work Visa (2–3+ yrs)", sublabel: "Time allowed to work full-time after degree", iconName: "FileCheck" },
            { id: "Long-term immigration possibilities", label: "Clear Permanent Residency Pathways", sublabel: "Feasible point-based migration routes", iconName: "Flag" },
            { id: "University ranking", label: "Prestigious Global University Standing", sublabel: "Recognized Ivy League, Russell Group or Go8 pedigree", iconName: "Award" },
            { id: "Scholarships", label: "High Scholarship & Grant Availability", sublabel: "Merit or departmental fee reductions", iconName: "Gift" },
            { id: "Safety", label: "Safety, Low Crime & Social Stability", sublabel: "Safe environment and secure student living", iconName: "ShieldCheck" },
            { id: "Lifestyle", label: "Vibrant Lifestyle & Culture", sublabel: "Quality of life, arts, outdoors & cosmopolitan vibe", iconName: "Smile" },
            { id: "Part-time work", label: "Part-Time Work Ease (20+ hrs/week)", sublabel: "Legal rights to offset day-to-day living expenses", iconName: "Clock" },
            { id: "Course duration", label: "Shorter Course Duration (1 Year)", sublabel: "Completing your master's in 12 months", iconName: "Timer" },
            { id: "Climate", label: "Favourable Climate", sublabel: "Warm weather vs cold snowy winters", iconName: "SunMedium" },
            { id: "Proximity to India", label: "Shorter Flight Time to India", sublabel: "Easier travel for family visits", iconName: "Plane" },
            { id: "Industry exposure", label: "Closeness to Global Tech/Industry HQs", sublabel: "Silicon Valley, Dublin tech cluster, Frankfurt finance", iconName: "Cpu" }
        ]
    },
    // SECTION 19: COUNTRIES CONSIDERED
    {
        id: "q_considering_countries",
        sectionId: "country-discovery",
        sectionTitle: "Destination Priorities",
        questionNumberDisplay: 19,
        totalQuestionsEstimate: 34,
        title: "Which countries are you currently considering?",
        subtitle: "Select all destinations you are open to exploring. Country selection is treated as a preference variable, not a restrictive filter.",
        microcopy: "Remember: We never recommend a country just because you selected it; our engine checks true academic & financial alignment.",
        type: "multi-choice",
        options: [
            { id: "Australia", label: "Australia 🇦🇺", sublabel: "High graduate wages, 2–4 yrs PSW, Go8", iconName: "Compass" },
            { id: "Ireland", label: "Ireland 🇮🇪", sublabel: "European Tech HQ hub, 1-yr masters, 2 yrs stay back", iconName: "Compass" },
            { id: "UK", label: "United Kingdom 🇬🇧", sublabel: "Global prestige, 1-yr masters, 2-yr Graduate Route", iconName: "Compass" },
            { id: "Germany", label: "Germany 🇩🇪", sublabel: "Low/no tuition at public unis, powerhouse engineering, 18mo job visa", iconName: "Compass" },
            { id: "USA", label: "United States 🇺🇸", sublabel: "World top research, highest compensation, 3-yr STEM OPT", iconName: "Compass" },
            { id: "Canada", label: "Canada 🇨🇦", sublabel: "Welcoming culture, 3-yr PGWP, renowned public universities", iconName: "Compass" },
            { id: "Netherlands", label: "Netherlands 🇳🇱", sublabel: "English-taught degrees, EU innovation leader, 1-yr Zoekjaar", iconName: "Compass" },
            { id: "France", label: "France 🇫🇷", sublabel: "Elite business/MiM schools, gastronomy, affordable living grants", iconName: "Compass" },
            { id: "New Zealand", label: "New Zealand 🇳🇿", sublabel: "Safe, scenic, up to 3-yr PSW, partner work rights", iconName: "Compass" },
            { id: "Finland", label: "Finland 🇫🇮", sublabel: "#1 happiest country, world-leading tech innovation, generous work rights", iconName: "Compass" },
            { id: "Sweden", label: "Sweden 🇸🇪", sublabel: "Home to global unicorns, sustainability leader, progressive campuses", iconName: "Compass" },
            { id: "Italy", label: "Italy 🇮🇹", sublabel: "Design/Automotive heritage, very low public tuition & DSU scholarships", iconName: "Compass" },
            { id: "Other", label: "Other Global Destinations", sublabel: "Singapore, Switzerland, Dubai, Spain, etc.", iconName: "Globe" }
        ]
    },
    // SECTION 20: LONG-TERM GEOGRAPHIC MIGRATION STRATEGY
    {
        id: "q_geographic_plan_settlement",
        sectionId: "country-discovery",
        sectionTitle: "Long-Term Immigration & Mobility Vision",
        questionNumberDisplay: 20,
        totalQuestionsEstimate: 34,
        title: "What is your long-term geographic plan regarding immigration and settlement?",
        subtitle: "A critical variable for career strategy: Are you looking for permanent emigration, or a springboard back to India?",
        microcopy: "Countries like Australia and Canada reward permanent settlement; UK and US reward rapid earnings and pedigree.",
        type: "single-choice",
        options: [
            {
                id: "Permanent Emigration / Citizenship Abroad",
                label: "Permanent Settlement / Citizenship Abroad",
                sublabel: "My goal is obtaining Permanent Residency (PR) and establishing my long-term life and family overseas.",
                iconName: "Home"
            },
            {
                id: "3-5 Years Global Experience then Return to India",
                label: "3–5 Years Global Experience, then Return to India",
                sublabel: "Gain prestigious multinational experience, repay loans in foreign currency, then return as a senior leader.",
                iconName: "TrendingUp"
            },
            {
                id: "Global Mobile Nomad (Transfer Between Continents)",
                label: "Global Mobile Nomad / Intra-Company Transfers",
                sublabel: "Open to relocating across Europe, North America, and APAC every few years with multinational firms.",
                iconName: "Globe"
            },
            {
                id: "Flexible / Destination Dependent",
                label: "Open & Flexible (Decide Post-Graduation)",
                sublabel: "Will assess where the strongest career opportunities and visa policies exist after completing studies.",
                iconName: "Compass"
            }
        ]
    },
    // SECTION 21: TOTAL BUDGET
    {
        id: "q_total_budget",
        sectionId: "financial",
        sectionTitle: "Financial Planning & ROI",
        questionNumberDisplay: 21,
        totalQuestionsEstimate: 34,
        title: "What is your approximate total education budget?",
        subtitle: "Includes total estimated tuition fees plus living expenses across the entire degree span.",
        microcopy: "Realistic financial planning is the #1 protector against student debt stress abroad.",
        type: "single-choice",
        options: [
            { id: "Under ₹15 lakh", label: "Under ₹15 Lakhs", sublabel: "Suited for tuition-free German public universities or heavily subsidized EU programs", iconName: "ShieldAlert" },
            { id: "₹15–25 lakh", label: "₹15 – 25 Lakhs", sublabel: "Suited for 1-year UK/Ireland programs with partial scholarships, Italy, or France", iconName: "Coins" },
            { id: "₹25–40 lakh", label: "₹25 – 40 Lakhs", sublabel: "Standard sweet-spot for most UK, Irish, and European master's degrees", iconName: "Wallet" },
            { id: "₹40–60 lakh", label: "₹40 – 60 Lakhs", sublabel: "Comfortable budget for 2-year programs in Australia, Canada, or mid-tier US universities", iconName: "CreditCard" },
            { id: "₹60–80 lakh", label: "₹60 – 80 Lakhs", sublabel: "Sufficient for top-tier US STEM programs, Australian Go8, or premier global MBAs", iconName: "Gem" },
            { id: "₹80 lakh+", label: "₹80 Lakhs+", sublabel: "Full access to Ivy League, top-ranked private US institutions, and elite global business schools", iconName: "Crown" },
            { id: "Not decided", label: "Not Decided Yet", sublabel: "Need counsellor guidance to calculate exact cost scenarios", iconName: "HelpCircle" }
        ]
    },
    // SECTION 22: FUNDING METHOD
    {
        id: "q_funding_method",
        sectionId: "financial",
        sectionTitle: "Financial Planning & ROI",
        questionNumberDisplay: 22,
        totalQuestionsEstimate: 34,
        title: "How will you primarily fund your education?",
        subtitle: "Understanding your capital structure helps counsellors assist with visa solvency proofs and bank loan sanction letters.",
        microcopy: "This also highlights whether loan repayment timelines necessitate quick-earning degree pathways.",
        type: "single-choice",
        options: [
            { id: "Family funds", label: "Family Savings & Self-Financed", sublabel: "Direct personal or family liquid capital", iconName: "Building2" },
            { id: "Combination of family + loan", label: "Combination: Family Savings + Education Loan", sublabel: "Partial personal contribution supplemented by bank loan", iconName: "Layers" },
            { id: "Education loan", label: "Primarily Education Loan (80%+)", sublabel: "Collateralized or non-collateralized student loan", iconName: "Landmark" },
            { id: "Scholarship", label: "Heavily Dependent on Scholarships", sublabel: "Requires partial or full merit scholarship to proceed", iconName: "GraduationCap" },
            { id: "Self-funded", label: "Self-Funded via Personal Earnings", sublabel: "Accumulated from past professional work experience", iconName: "PiggyBank" },
            { id: "Not decided", label: "Still Deciding / Exploring Options", sublabel: "Require financial counseling on viable loan providers", iconName: "HelpCircle" }
        ]
    },
    // SECTION 23: ROI IMPORTANCE
    {
        id: "q_roi_importance",
        sectionId: "financial",
        sectionTitle: "Financial Planning & ROI",
        questionNumberDisplay: 23,
        totalQuestionsEstimate: 34,
        title: "How critical is financial ROI (Return on Investment) to your decision?",
        subtitle: "I.e., how quickly your post-graduation salary can repay your total investment and loan.",
        microcopy: "High ROI focus favors 1-year programs or high-paying STEM sectors like Analytics and Software.",
        type: "rating-scale",
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: "1 - Low (Education experience matters more)",
        scaleMaxLabel: "5 - Critical (Must break even in < 2 years)"
    },
    // SECTION 24: LOWER RANKED FOR ROI
    {
        id: "q_lower_ranked_for_roi",
        sectionId: "financial",
        sectionTitle: "Financial Planning & ROI",
        questionNumberDisplay: 24,
        totalQuestionsEstimate: 34,
        title: "Would you consider a lower-ranked university if it offered significantly better career ROI?",
        subtitle: "For example, a high-employability tech university in a hiring hub vs an expensive historic brand with lower placement support.",
        microcopy: "Tests your practical career pragmatism versus institutional prestige.",
        type: "single-choice",
        options: [
            { id: "Yes", label: "Yes, Absolutely", sublabel: "I prioritize salary, jobs, and rapid ROI over vanity league tables", iconName: "CheckCircle2" },
            { id: "Maybe", label: "Maybe, Depends on the Offer", sublabel: "Open to reviewing data on graduate placements and faculty", iconName: "HelpCircle" },
            { id: "No", label: "No, Brand Ranking is Non-Negotiable", sublabel: "I require a globally renowned name on my degree", iconName: "XCircle" }
        ]
    },
    // SECTION 25: INDEPENDENT LIVING
    {
        id: "q_independent_living",
        sectionId: "international-readiness",
        sectionTitle: "International Study Readiness",
        questionNumberDisplay: 25,
        totalQuestionsEstimate: 34,
        title: "How comfortable are you living independently away from family?",
        subtitle: "Managing your own daily routine, personal discipline, and autonomy abroad.",
        microcopy: "Studying overseas tests personal self-reliance as much as academic capability.",
        type: "rating-scale",
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: "1 - Very anxious / Never lived away",
        scaleMaxLabel: "5 - Highly independent & confident"
    },
    // SECTION 26: FINANCES & COOKING
    {
        id: "q_finances_and_cooking",
        sectionId: "international-readiness",
        sectionTitle: "International Study Readiness",
        questionNumberDisplay: 26,
        totalQuestionsEstimate: 34,
        title: "How comfortable are you managing your own monthly budget and cooking daily meals?",
        subtitle: "Grocery planning, meal preparation, paying utilities, and tracking living expenses.",
        microcopy: "Cooking at home is the #1 way international students save ₹30,000–₹50,000 every single month!",
        type: "rating-scale",
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: "1 - Minimal cooking / budgeting skills",
        scaleMaxLabel: "5 - Completely self-sufficient"
    },
    // SECTION 27: CULTURE & CROSS-COMMUNICATION
    {
        id: "q_culture_and_cross_communication",
        sectionId: "international-readiness",
        sectionTitle: "International Study Readiness",
        questionNumberDisplay: 27,
        totalQuestionsEstimate: 34,
        title: "How comfortable are you communicating and working with people from different cultures?",
        subtitle: "Group presentations, diverse classroom teams, and adjusting to international accents and social norms.",
        microcopy: "Cultural adaptability directly influences how comfortably you network and interview for jobs.",
        type: "rating-scale",
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: "1 - Nervous / Prefer familiar peers",
        scaleMaxLabel: "5 - Enthusiastic & highly adaptable"
    },
    // SECTION 28: PSYCHOLOGICAL EMOTIONAL RESILIENCE
    {
        id: "q_emotional_resilience",
        sectionId: "international-readiness",
        sectionTitle: "Psychological Resilience & Coping",
        questionNumberDisplay: 28,
        totalQuestionsEstimate: 34,
        title: "When confronted with unexpected setbacks or loneliness abroad, how do you respond?",
        subtitle: "A psychologist assesses emotional fortitude and proactive problem-solving when away from home support.",
        microcopy: "Resilient students seek campus mental health resources, build new friend circles, and adapt quickly.",
        type: "rating-scale",
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: "1 - Overwhelmed / Withdraw socially",
        scaleMaxLabel: "5 - Highly resilient / Seek solutions proactively"
    },
    // SECTION 29: OUTSIDE MAJOR CITY
    {
        id: "q_outside_major_city",
        sectionId: "international-readiness",
        sectionTitle: "International Study Readiness",
        questionNumberDisplay: 29,
        totalQuestionsEstimate: 34,
        title: "Would you consider studying outside a tier-1 mega city if the academic and career opportunity was better?",
        subtitle: "E.g., studying in regional Australia (with +1 extra year of work visa) or Galway/Cork/Eindhoven instead of Central London/Sydney.",
        microcopy: "Regional hubs often feature 40% lower rent and dedicated regional migration points.",
        type: "single-choice",
        options: [
            { id: "Yes", label: "Yes, Definitely", sublabel: "Lower expenses and extra visa benefits make it very attractive", iconName: "CheckCircle2" },
            { id: "Maybe", label: "Maybe, Open to Evaluation", sublabel: "Depends on local employer presence and transport", iconName: "HelpCircle" },
            { id: "No", label: "No, Strictly Major Metro Cities", sublabel: "I prefer living in a bustling tier-1 metropolis only", iconName: "XCircle" }
        ]
    },
    // SECTION 30: FLEXIBILITY COUNTRY & COURSE
    {
        id: "q_flexibility_country_course",
        sectionId: "flexibility",
        sectionTitle: "Strategic Flexibility",
        questionNumberDisplay: 30,
        totalQuestionsEstimate: 34,
        title: "If your first-choice country or course is not financially or academically feasible, how flexible are you?",
        subtitle: "Strategic flexibility is the single greatest predictor of study-abroad success.",
        microcopy: "A student who is flexible between Ireland and Australia has 3x higher likelihood of securing a visa on time.",
        type: "rating-scale",
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: "1 - Rigid (One specific country only)",
        scaleMaxLabel: "5 - Highly flexible for the right career outcome"
    },
    // SECTION 31: FLEXIBILITY SWITCHES
    {
        id: "q_flexibility_switches",
        sectionId: "flexibility",
        sectionTitle: "Strategic Flexibility",
        questionNumberDisplay: 31,
        totalQuestionsEstimate: 34,
        title: "Which strategic adjustments would you be open to discussing with your counsellor?",
        subtitle: "Select all adaptations you would consider if they significantly improved your admission or scholarship chances.",
        microcopy: "Students who optimize across universities and course specializations save ₹15–20 lakhs on average.",
        type: "multi-choice",
        options: [
            { id: "alternative_unis", label: "Considering Alternative Partner Universities", sublabel: "Universities with equal academic rigor but higher scholarship generosity", iconName: "Building2" },
            { id: "alternative_course", label: "Considering Closely-Related Courses", sublabel: "E.g., Business Analytics instead of pure CS if profile fits better", iconName: "GitBranch" },
            { id: "alternative_country", label: "Considering an Alternative Study Destination", sublabel: "E.g., Germany or Ireland if budget or visa timeline is superior", iconName: "Globe" }
        ]
    },
    // SECTION 32: STUDENT MOTIVATION
    {
        id: "q_student_motivation",
        sectionId: "motivation-expectations",
        sectionTitle: "Motivation & Decision Dynamics",
        questionNumberDisplay: 32,
        totalQuestionsEstimate: 34,
        title: "Why are you considering studying abroad right now?",
        subtitle: "Select your primary internal motivations.",
        microcopy: "Helps counsellors understand what truly fuels your ambitions.",
        type: "multi-choice",
        maxSelections: 3,
        options: [
            { id: "Better career opportunities", label: "Superior Global Career Opportunities", sublabel: "Accessing modern industries and higher wage scales", iconName: "TrendingUp" },
            { id: "Higher salary", label: "Significantly Higher Compensation", sublabel: "Building financial independence early", iconName: "Coins" },
            { id: "Better education", label: "Quality of Education & Research Facilities", sublabel: "Modern infrastructure, labs and international faculty", iconName: "BookOpen" },
            { id: "International exposure", label: "Broadening Worldview & Life Experience", sublabel: "Stepping outside comfort zone into a global community", iconName: "Globe" },
            { id: "Research", label: "Pursuing Advanced Research & Innovation", sublabel: "Working on breakthrough scientific or technological queries", iconName: "FlaskConical" },
            { id: "Migration", label: "Long-Term Settlement & Global Mobility", sublabel: "Creating an immigration pathway for permanent residency", iconName: "Compass" },
            { id: "Family expectation", label: "Family Aspirations & Support", sublabel: "Encouraged by parents to pursue global credentials", iconName: "Users" },
            { id: "Better lifestyle", label: "Clean Environment & Quality of Life", sublabel: "Work-life balance, clean air and civic amenities", iconName: "Sun" },
            { id: "Personal growth", label: "Personal Independence & Character Building", sublabel: "Transforming into an autonomous, self-reliant individual", iconName: "Sparkles" }
        ]
    },
    // SECTION 33: CAREER VALUES & INTRINSIC DRIVERS
    {
        id: "q_career_values_intrinsic",
        sectionId: "motivation-expectations",
        sectionTitle: "Vocational Philosophy & Core Drivers",
        questionNumberDisplay: 33,
        totalQuestionsEstimate: 34,
        title: "When comparing two attractive job offers 5 years from now, which factor takes final priority?",
        subtitle: "Career psychologists analyze your ultimate value hierarchy to ensure your career doesn't lead to mid-career burnout.",
        microcopy: "Aligning your inner philosophy with your industry prevents the common 'successful on paper, unhappy in life' dilemma.",
        type: "single-choice",
        options: [
            {
                id: "Compensation & Wealth",
                label: "Compensation & Financial Trajectory",
                sublabel: "Maximizing net take-home salary, bonus potential, and personal financial wealth.",
                iconName: "Banknote"
            },
            {
                id: "Intellectual Rigor",
                label: "Intellectual Growth & Technical Rigor",
                sublabel: "Working alongside world-class minds on the most demanding, cutting-edge problems.",
                iconName: "Brain"
            },
            {
                id: "Work-Life Balance",
                label: "Work-Life Balance & Personal Wellbeing",
                sublabel: "Predictable hours, generous paid vacation, low mental stress, and time for family.",
                iconName: "Sun"
            },
            {
                id: "Prestige & Standing",
                label: "Brand Prestige & Institutional Stature",
                sublabel: "A globally recognized company name that confers immense social and professional credibility.",
                iconName: "Award"
            },
            {
                id: "Social Impact & Ethics",
                label: "Social Impact & Ethical Contribution",
                sublabel: "Knowing your daily energy directly cures diseases, combats climate change, or uplifts communities.",
                iconName: "Heart"
            }
        ]
    },
    // SECTION 34: DECISION MAKER
    {
        id: "q_decision_maker_and_success",
        sectionId: "motivation-expectations",
        sectionTitle: "Motivation & Decision Dynamics",
        questionNumberDisplay: 34,
        totalQuestionsEstimate: 34,
        title: "Who is primarily making the final study-abroad decision?",
        subtitle: "Understanding family decision dynamics ensures counsellors structure sessions productively for all key stakeholders.",
        microcopy: "Final question! Next, our proprietary engine synthesizes your comprehensive Global Study Profile.",
        type: "single-choice",
        options: [
            { id: "Me", label: "Primarily Me", sublabel: "I drive the decision independently with family blessing", iconName: "CheckCircle" },
            { id: "Parents", label: "Primarily My Parents", sublabel: "My parents have final say on finances, safety & destination", iconName: "Users" },
            { id: "Me + Parents", label: "Joint Decision: Me & My Parents", sublabel: "Equal collaboration; we review options together", iconName: "HeartHandshake" },
            { id: "Education counsellor", label: "Relying on Professional Counsellor Advice", sublabel: "Looking for trusted expert guidance to guide the family", iconName: "GraduationCap" },
            { id: "Not decided", label: "Still Determining Family Consensus", sublabel: "Need a preliminary counselling session to align everyone", iconName: "HelpCircle" }
        ]
    }
];
export const DEFAULT_ASSESSMENT_DATA = {
    studentInfo: {
        fullName: "",
        email: "",
        mobile: "",
        city: "",
        age: "22",
        targetDegree: "Master's",
        currentEducation: "B.Tech / B.E.",
        graduationYear: "2024",
        intendedIntake: "Fall 2025 (Sept/Oct)"
    },
    academic: {
        tenthPercentage: "85%",
        twelfthPercentage: "82%",
        bachelorsDegree: "B.Tech",
        bachelorsMajor: "Computer Science",
        bachelorsPercentageOrCGPA: "76%",
        backlogs: "0",
        gapYears: "0",
        internships: "1",
        workExperienceYears: "1-2 years",
        hasCertifications: "Yes",
        englishTestStatus: "Completed",
        englishTestType: "IELTS",
        englishTestScore: "7.0 Overall",
        standardizedTestStatus: "Not Required / Waived"
    },
    psychology: {
        cognitiveStyle: "Analytical & Data-Driven",
        workEnvironment: "High-Velocity Startup / Agile",
        careerAnchor: "Technical/Functional Mastery",
        teamRole: "Autonomous Specialist (Deep Individual Contributor)",
        longTermVision: "Senior Technical / Domain Authority",
        riskTolerance: "Calculated Risk (Growing Mid-Market, Structured Mobility)",
        geographicPlan: "3-5 Years Global Experience then Return to India",
        aiAdaptability: "Early Adopter (AI-First & Continuous Upskilling)",
        careerValuesIntrinsic: "Intellectual Rigor"
    },
    careerClarity: {
        clarityLevel: 3,
        primaryGoals: ["High-paying career", "International work experience"]
    },
    interests: {
        selectedActivities: ["Programming / technology", "Analysing data", "Solving mathematical problems"]
    },
    coursePreference: {
        programmeType: "Practical / industry-focused",
        practicalExposureImportance: 4,
        universityRankingImportance: 3,
        employabilityImportance: 5,
        courseDurationImportance: 4
    },
    countryDiscovery: {
        destinationPriorities: ["Job opportunities", "Post-study work options", "Industry exposure"],
        consideringCountries: ["Ireland", "Australia", "Germany", "UK"]
    },
    financial: {
        totalBudget: "₹25–40 lakh",
        fundingMethod: "Combination of family + loan",
        roiImportance: 4,
        considerLowerRankedForRoi: "Yes"
    },
    internationalReadiness: {
        independentLiving: 4,
        managingFinances: 4,
        adaptingToCulture: 4,
        studyOutsideMajorCity: "Yes",
        cookingAndHousehold: 4,
        crossCulturalCommunication: 4
    },
    flexibility: {
        alternativeDestinationFlexibility: 4,
        considerAlternativeUniversities: "Yes",
        considerDifferentCourseInSameArea: "Yes",
        considerDifferentCountryForCareer: "Yes"
    },
    motivation: {
        reasonsForStudyingAbroad: ["Better career opportunities", "Higher salary", "International exposure"],
        primaryDecisionMaker: "Me + Parents"
    },
    expectations: {
        successDefinition: ["Getting a good job", "International work experience"]
    }
};

export const QUESTION_FIELDS = {
  "q_cognitive_style": "psychology.cognitiveStyle",
  "q_work_environment_pressure": "psychology.workEnvironment",
  "q_career_anchor": "psychology.careerAnchor",
  "q_career_clarity_level": "careerClarity.clarityLevel",
  "q_long_term_vision_10yr": "psychology.longTermVision",
  "q_career_risk_tolerance": "psychology.riskTolerance",
  "q_team_dynamics_role": "psychology.teamRole",
  "q_ai_and_tech_disruption": "psychology.aiAdaptability",
  "q_programme_type": "coursePreference.programmeType",
  "q_geographic_plan_settlement": "psychology.geographicPlan",
  "q_total_budget": "financial.totalBudget",
  "q_funding_method": "financial.fundingMethod",
  "q_lower_ranked_for_roi": "financial.considerLowerRankedForRoi",
  "q_outside_major_city": "internationalReadiness.studyOutsideMajorCity",
  "q_career_values_intrinsic": "psychology.careerValuesIntrinsic",
  "q_decision_maker_and_success": "motivation.primaryDecisionMaker",
  "q_career_primary_goals": "careerClarity.primaryGoals",
  "q_enjoyed_activities": "interests.selectedActivities",
  "q_destination_priorities": "countryDiscovery.destinationPriorities",
  "q_considering_countries": "countryDiscovery.consideringCountries",
  "q_student_motivation": "motivation.reasonsForStudyingAbroad",
  "q_importance_practical": "coursePreference.practicalExposureImportance",
  "q_importance_ranking": "coursePreference.universityRankingImportance",
  "q_importance_employability": "coursePreference.employabilityImportance",
  "q_importance_duration": "coursePreference.courseDurationImportance",
  "q_roi_importance": "financial.roiImportance",
  "q_independent_living": "internationalReadiness.independentLiving",
  "q_finances_and_cooking": "internationalReadiness.managingFinances",
  "q_culture_and_cross_communication": "internationalReadiness.adaptingToCulture",
  "q_emotional_resilience": "internationalReadiness.emotionalResilience",
  "q_flexibility_country_course": "flexibility.alternativeDestinationFlexibility"
};

export function createBlankAssessment() {
    const result = {};
    for (const [section, fields] of Object.entries(DEFAULT_ASSESSMENT_DATA)) {
        result[section] = Object.fromEntries(Object.entries(fields).map(([key, value]) =>
            [key, Array.isArray(value) ? [] : typeof value === 'number' ? 0 : '']));
    }
    result.internationalReadiness.emotionalResilience = 0;
    return result;
}
export const ASSESSMENT_VERSION = 'reused-v1';
