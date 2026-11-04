import { CAREER_CLUSTERS } from "./careerClusters.js";
import { COUNTRIES_DATA } from "./countriesData.js";
// Imported frontend scoring rules, version reused-v1. Rules require business review.
export function calculateAssessmentResult(data) {
    // 1. Calculate Academic Readiness Score (0-100)
    const academicScore = calculateAcademicReadiness(data);
    // 2. Calculate Career Clarity Score (0-100)
    const careerClarityScore = calculateCareerClarity(data);
    // 3. Calculate Course Fit Score (0-100)
    const courseFitScore = calculateCourseFit(data);
    // 4. Calculate Financial Readiness Score (0-100)
    const financialScore = calculateFinancialReadiness(data);
    // 5. Calculate ROI Orientation Score (0-100)
    const roiScore = calculateRoiOrientation(data);
    // 6. Calculate International Readiness Score (0-100)
    const internationalScore = calculateInternationalReadiness(data);
    // 7. Calculate Country Flexibility Score (0-100)
    const flexibilityScore = calculateCountryFlexibility(data);
    // 8. Calculate Goal Alignment Score (0-100)
    const goalScore = calculateGoalAlignment(data);
    // 9. Calculate Psychological Fit Score (0-100)
    const psychologicalScore = calculatePsychologicalFit(data);
    // Overall Weighted Score (out of 100)
    const overallRaw = academicScore * 0.18 +
        careerClarityScore * 0.14 +
        courseFitScore * 0.14 +
        financialScore * 0.14 +
        roiScore * 0.1 +
        internationalScore * 0.1 +
        flexibilityScore * 0.1 +
        goalScore * 0.05 +
        psychologicalScore * 0.05;
    const overallScore = Math.round(overallRaw);
    let overallLabel = "Good Foundation";
    if (overallScore >= 80) {
        overallLabel = "Strongly Prepared";
    }
    else if (overallScore >= 65) {
        overallLabel = "Good Foundation";
    }
    else if (overallScore >= 50) {
        overallLabel = "Needs Strategic Planning";
    }
    else {
        overallLabel = "Exploration Recommended";
    }
    const scores = {
        overallScore,
        overallLabel,
        careerClarityScore: Math.round(careerClarityScore),
        courseFitScore: Math.round(courseFitScore),
        academicReadinessScore: Math.round(academicScore),
        financialReadinessScore: Math.round(financialScore),
        internationalReadinessScore: Math.round(internationalScore),
        roiOrientationScore: Math.round(roiScore),
        countryFlexibilityScore: Math.round(flexibilityScore),
        goalAlignmentScore: Math.round(goalScore),
        psychologicalFitScore: Math.round(psychologicalScore)
    };
    // Career Matching
    const careerMatches = matchCareerClusters(data);
    // Course Recommendations
    const courseMatches = matchCourseFamilies(careerMatches, data);
    // Country Matching
    const countryMatches = matchDestinations(data, scores, careerMatches);
    // Counsellor Attention Points ("Things to discuss with your counsellor")
    const counsellorAttentionPoints = generateAttentionPoints(data, scores, countryMatches);
    // Dynamic Personalized Narrative
    const personaSummary = generatePersonalizedSummary(data, scores, careerMatches, countryMatches);
    // Career Psychologist Diagnostic Synthesis
    const psychologyDiagnostic = generatePsychologicalDiagnostic(data);
    return {
        scores,
        personaSummary,
        careerMatches,
        courseMatches,
        countryMatches,
        counsellorAttentionPoints,
        psychologyDiagnostic,
        completedAt: new Date().toISOString()
    };
}
// -------------------------------------------------------------
// INDIVIDUAL SCORE COMPUTATIONS
// -------------------------------------------------------------
function calculateAcademicReadiness(data) {
    let score = 70; // baseline
    const ac = data.academic;
    // Percentage or CGPA
    const pct = parseFloat(ac.bachelorsPercentageOrCGPA || ac.twelfthPercentage || "70");
    if (pct >= 80)
        score += 15;
    else if (pct >= 70)
        score += 10;
    else if (pct >= 60)
        score += 4;
    else
        score -= 8;
    // Backlogs
    if (ac.backlogs === "0")
        score += 8;
    else if (ac.backlogs === "1-2")
        score += 2;
    else if (ac.backlogs === "3-5")
        score -= 8;
    else if (ac.backlogs === "6+")
        score -= 16;
    // Gap years
    if (ac.gapYears === "0")
        score += 4;
    else if (ac.gapYears === "1")
        score += 1;
    else if (ac.gapYears === "2")
        score -= 2;
    else
        score -= 6;
    // English Proficiency
    if (ac.englishTestStatus === "Completed")
        score += 8;
    else if (ac.englishTestStatus === "Booked / In Progress")
        score += 5;
    else if (ac.englishTestStatus === "Planning to Take")
        score += 2;
    // Standardized Tests
    if (ac.standardizedTestStatus === "Completed")
        score += 6;
    // Work experience & internships
    if (ac.workExperienceYears === "1-2 years" || ac.workExperienceYears === "3-5 years")
        score += 6;
    if (ac.internships === "2+")
        score += 4;
    if (ac.hasCertifications === "Yes")
        score += 3;
    return Math.min(Math.max(score, 30), 98);
}
function calculateCareerClarity(data) {
    const clarityLevel = data.careerClarity.clarityLevel || 3;
    // Level 1: 30%, Level 2: 50%, Level 3: 70%, Level 4: 85%, Level 5: 98%
    let score = 30 + (clarityLevel - 1) * 17;
    // Primary goals bonus if thoughtful
    const goalsCount = data.careerClarity.primaryGoals.length;
    if (goalsCount >= 1 && !data.careerClarity.primaryGoals.includes("I am not sure yet")) {
        score += 8;
    }
    if (data.careerClarity.primaryGoals.includes("I am not sure yet")) {
        score -= 10;
    }
    return Math.min(Math.max(score, 25), 98);
}
function calculateCourseFit(data) {
    let score = 72;
    const cp = data.coursePreference;
    if (cp.programmeType && cp.programmeType !== "Still exploring") {
        score += 10;
    }
    else {
        score -= 6;
    }
    // Practical exposure & employability alignment
    if (cp.practicalExposureImportance >= 4)
        score += 6;
    if (cp.employabilityImportance >= 4)
        score += 6;
    // Activities matched with course type
    if (data.interests.selectedActivities.length >= 3) {
        score += 6;
    }
    return Math.min(Math.max(score, 35), 95);
}
function calculateFinancialReadiness(data) {
    let score = 65;
    const fin = data.financial;
    switch (fin.totalBudget) {
        case "Under ₹15 lakh":
            score = 55;
            break;
        case "₹15–25 lakh":
            score = 68;
            break;
        case "₹25–40 lakh":
            score = 80;
            break;
        case "₹40–60 lakh":
            score = 90;
            break;
        case "₹60–80 lakh":
        case "₹80 lakh+":
            score = 96;
            break;
        case "Not decided":
            score = 48;
            break;
    }
    // Funding method alignment
    if (fin.fundingMethod === "Family funds" || fin.fundingMethod === "Self-funded") {
        score += 6;
    }
    else if (fin.fundingMethod === "Combination of family + loan") {
        score += 4;
    }
    else if (fin.fundingMethod === "Scholarship") {
        score -= 6; // Dependent on competitive scholarships
    }
    return Math.min(Math.max(score, 30), 98);
}
function calculateRoiOrientation(data) {
    const roiImp = data.financial.roiImportance || 3;
    let score = roiImp * 18; // 18 to 90
    if (data.financial.considerLowerRankedForRoi === "Yes") {
        score += 10;
    }
    else if (data.financial.considerLowerRankedForRoi === "Maybe") {
        score += 4;
    }
    if (data.coursePreference.employabilityImportance >= 4) {
        score += 5;
    }
    return Math.min(Math.max(score, 30), 98);
}
function calculateInternationalReadiness(data) {
    const ir = data.internationalReadiness;
    // Q25-Q28 are four distinct readiness dimensions; do not count aliases twice.
    const average = (ir.independentLiving + ir.managingFinances +
        ir.adaptingToCulture + ir.emotionalResilience) / 4;
    return Math.round(average * 20);
}
function calculateCountryFlexibility(data) {
    const flex = data.flexibility;
    let score = (flex.alternativeDestinationFlexibility || 3) * 16;
    if (flex.considerAlternativeUniversities === "Yes")
        score += 6;
    if (flex.considerDifferentCourseInSameArea === "Yes")
        score += 6;
    if (flex.considerDifferentCountryForCareer === "Yes")
        score += 8;
    if (data.countryDiscovery.consideringCountries.length >= 3) {
        score += 5;
    }
    else if (data.countryDiscovery.consideringCountries.length === 1) {
        score -= 10; // High single-country rigidity
    }
    return Math.min(Math.max(Math.round(score), 25), 96);
}
function calculateGoalAlignment(data) {
    let score = 75;
    const motives = data.motivation.reasonsForStudyingAbroad;
    const goals = data.careerClarity.primaryGoals;
    if (motives.includes("Better career opportunities") || motives.includes("Better education")) {
        score += 8;
    }
    if (motives.includes("Friends are abroad") || motives.includes("Family expectation")) {
        score -= 6;
    }
    if (goals.length > 0 && !goals.includes("I am not sure yet")) {
        score += 8;
    }
    return Math.min(Math.max(score, 35), 95);
}
function calculatePsychologicalFit(data) {
    let score = 75;
    const p = data.psychology;
    if (!p)
        return 75;
    if (p.cognitiveStyle)
        score += 4;
    if (p.careerAnchor)
        score += 4;
    if (p.workEnvironment)
        score += 4;
    if (p.longTermVision)
        score += 4;
    if (p.riskTolerance)
        score += 3;
    if (p.teamRole)
        score += 3;
    if (p.geographicPlan)
        score += 3;
    if (p.aiAdaptability === "Early Adopter (AI-First & Continuous Upskilling)")
        score += 5;
    else if (p.aiAdaptability === "Pragmatic Tool User (Adopts Proven Tech)")
        score += 3;
    return Math.min(Math.max(score, 40), 98);
}
function generatePsychologicalDiagnostic(data) {
    const p = data.psychology || {
        cognitiveStyle: "Analytical & Data-Driven",
        workEnvironment: "Structured Corporate Enterprise",
        careerAnchor: "Technical/Functional Mastery",
        teamRole: "Autonomous Specialist (Deep Individual Contributor)",
        longTermVision: "Senior Technical / Domain Authority",
        riskTolerance: "Calculated Risk (Growing Mid-Market, Structured Mobility)",
        geographicPlan: "3-5 Years Global Experience then Return to India",
        aiAdaptability: "Early Adopter (AI-First & Continuous Upskilling)",
        careerValuesIntrinsic: "Intellectual Rigor"
    };
    const insights = [
        `Cognitive Architecture: Demonstrates a "${p.cognitiveStyle}" problem-solving temperament, excelling when confronted with complex domain challenges.`,
        `Vocational Anchor: Anchored primarily in "${p.careerAnchor}". Long-term fulfillment demands aligning with this core principle rather than arbitrary corporate ladders.`,
        `Workplace Dynamics: Best suited for ${p.workEnvironment}, operating naturally as a ${p.teamRole}.`,
        `10-Year Trajectory: Sets sights on becoming a ${p.longTermVision} with a ${p.riskTolerance} posture.`,
        `Geographic Mobility: Plans for "${p.geographicPlan}", indicating the need to carefully synchronize post-study visa rights with long-term career positioning.`
    ];
    return {
        cognitiveArchetype: p.cognitiveStyle,
        careerAnchor: p.careerAnchor,
        workEnvironmentFit: p.workEnvironment,
        tenYearOutlook: p.longTermVision,
        riskToleranceProfile: p.riskTolerance,
        settlementMobilityStrategy: p.geographicPlan,
        psychologistKeyTakeaways: insights
    };
}
// -------------------------------------------------------------
// CAREER CLUSTERS MATCHING ENGINE
// -------------------------------------------------------------
function matchCareerClusters(data) {
    const selectedActivities = data.interests.selectedActivities;
    const goals = data.careerClarity.primaryGoals;
    const degree = data.academic.bachelorsMajor || data.studentInfo.currentEducation || "";
    const progType = data.coursePreference.programmeType || "";
    const scoredClusters = CAREER_CLUSTERS.map((cluster) => {
        let matchPoints = 25; // baseline
        // 1. Activity Matches (up to 45 points)
        const matchingActivities = cluster.activities.filter((act) => selectedActivities.includes(act));
        matchPoints += matchingActivities.length * 15;
        // 2. Goal Fit (up to 15 points)
        if (goals.includes("High-paying career") && ["tech", "analytics", "business"].includes(cluster.id)) {
            matchPoints += 8;
        }
        if (goals.includes("Research / academia") && ["tech", "engineering", "healthcare", "sustainability", "food_science"].includes(cluster.id)) {
            matchPoints += 10;
        }
        if (goals.includes("Become a specialist") && ["tech", "engineering", "food_science", "law", "creative"].includes(cluster.id)) {
            matchPoints += 8;
        }
        if (goals.includes("Move into management") && ["business", "analytics"].includes(cluster.id)) {
            matchPoints += 10;
        }
        // 3. Academic background affinity (up to 15 points)
        const degLower = degree.toLowerCase();
        if ((degLower.includes("computer") || degLower.includes("it") || degLower.includes("tech")) &&
            (cluster.id === "tech" || cluster.id === "analytics")) {
            matchPoints += 15;
        }
        else if ((degLower.includes("commerce") || degLower.includes("bba") || degLower.includes("economics") || degLower.includes("finance")) &&
            (cluster.id === "business" || cluster.id === "analytics")) {
            matchPoints += 15;
        }
        else if ((degLower.includes("mechanical") || degLower.includes("civil") || degLower.includes("electrical") || degLower.includes("engineering")) &&
            (cluster.id === "engineering" || cluster.id === "sustainability")) {
            matchPoints += 15;
        }
        else if ((degLower.includes("biotech") || degLower.includes("pharma") || degLower.includes("science")) &&
            (cluster.id === "healthcare" || cluster.id === "food_science")) {
            matchPoints += 15;
        }
        // 4. Programme type fit
        if (progType === "Highly technical" && (cluster.id === "tech" || cluster.id === "engineering")) {
            matchPoints += 8;
        }
        else if (progType === "Business-oriented" && (cluster.id === "business" || cluster.id === "analytics")) {
            matchPoints += 8;
        }
        else if (progType === "Creative" && cluster.id === "creative") {
            matchPoints += 12;
        }
        else if (progType === "Research-oriented" && (cluster.id === "sustainability" || cluster.id === "healthcare" || cluster.id === "food_science")) {
            matchPoints += 8;
        }
        // 5. Special logic for Food Science vs Hospitality vs Cooking
        // Mandate: "Do NOT recommend hotel management unless explicitly hospitality interest. Do NOT assume cooking = Culinary arts. Distinguish Food Science vs Gastronomy vs Hospitality."
        if (cluster.id === "hospitality" && !selectedActivities.includes("Hospitality")) {
            matchPoints = Math.min(matchPoints, 42); // capped low
        }
        if (cluster.id === "food_science" && selectedActivities.includes("Food / cooking") && selectedActivities.includes("Scientific research")) {
            matchPoints += 16;
        }
        const matchPercentage = Math.min(Math.max(matchPoints, 45), 96);
        return {
            clusterId: cluster.id,
            title: cluster.name,
            matchPercentage,
            matchReason: cluster.whyMatchTemplate,
            relevantSkills: cluster.skills,
            suggestedCourseFamilies: cluster.courseFamilies,
            subSpecializations: cluster.subSpecializations
        };
    });
    // Sort descending by match percentage and return top 4
    scoredClusters.sort((a, b) => b.matchPercentage - a.matchPercentage);
    return scoredClusters.slice(0, 4);
}
// -------------------------------------------------------------
// COURSE RECOMMENDATION ENGINE
// -------------------------------------------------------------
function matchCourseFamilies(topCareers, data) {
    const courseMatches = [];
    const durationPref = data.coursePreference.courseDurationImportance;
    const is1YearFavored = durationPref >= 4;
    topCareers.forEach((career) => {
        career.suggestedCourseFamilies.slice(0, 2).forEach((courseName, idx) => {
            let fitScore = career.matchPercentage - idx * 3;
            let duration = is1YearFavored ? "1 Year (UK/Ireland/France)" : "1–2 Years (Global)";
            if (courseName.includes("Business Analytics")) {
                duration = is1YearFavored ? "1 Year intensive" : "1.5–2 Years (STEM accredited)";
            }
            courseMatches.push({
                title: courseName,
                category: career.title,
                fitScore,
                whyFits: `Directly aligns with your interest in ${career.title.toLowerCase()} and selected activity preferences.`,
                typicalDuration: duration
            });
        });
    });
    return courseMatches.slice(0, 5);
}
// -------------------------------------------------------------
// COUNTRY MATCHING ENGINE
// -------------------------------------------------------------
function matchDestinations(data, scores, careerMatches) {
    const considering = data.countryDiscovery.consideringCountries;
    const priorities = data.countryDiscovery.destinationPriorities;
    const budget = data.financial.totalBudget;
    const primaryClusterIds = careerMatches.map((c) => c.clusterId);
    const countryKeys = Object.keys(COUNTRIES_DATA);
    const scoredCountries = countryKeys.map((cKey) => {
        const country = COUNTRIES_DATA[cKey];
        let score = 60; // baseline
        // 1. Student considered this country? (Preference variable, not sole factor)
        if (considering.includes(cKey)) {
            score += 8;
        }
        // 2. Budget compatibility
        if (budget === "Under ₹15 lakh") {
            if (country.budgetTier === "Budget Friendly")
                score += 22;
            else if (country.budgetTier === "Very High")
                score -= 25;
            else
                score -= 12;
        }
        else if (budget === "₹15–25 lakh") {
            if (country.budgetTier === "Budget Friendly" || country.budgetTier === "Moderate")
                score += 16;
            else if (country.budgetTier === "Very High")
                score -= 18;
        }
        else if (budget === "₹25–40 lakh") {
            if (country.budgetTier === "Moderate" || country.budgetTier === "High Investment")
                score += 14;
        }
        else if (budget === "₹60–80 lakh" || budget === "₹80 lakh+") {
            if (cKey === "USA" || cKey === "Australia" || cKey === "UK")
                score += 16;
        }
        // 3. Career field synergy
        const hasFieldSynergy = country.strongFields.some((field) => primaryClusterIds.includes(field));
        if (hasFieldSynergy) {
            score += 12;
        }
        // 4. Priorities alignment
        if (priorities.includes("Post-study work options") && country.postStudyWorkMonths >= 24) {
            score += 8;
        }
        if (priorities.includes("Course duration") && country.durationYearsMasters === 1) {
            score += 8; // UK & Ireland advantage
        }
        if (priorities.includes("Tuition fees") && country.budgetTier === "Budget Friendly") {
            score += 10;
        }
        if (priorities.includes("Graduate salary") && (cKey === "USA" || cKey === "Australia")) {
            score += 8;
        }
        if (priorities.includes("Industry exposure") && (cKey === "Ireland" || cKey === "USA" || cKey === "Germany")) {
            score += 6;
        }
        if (priorities.includes("Safety") && (cKey === "New Zealand" || cKey === "Finland" || cKey === "Ireland")) {
            score += 6;
        }
        // 5. Academic readiness threshold for high-competition destinations
        if (scores.academicReadinessScore < 60 && cKey === "Germany") {
            score -= 10; // German public universities have rigid strict GPA cutoffs
        }
        const fitScore = Math.min(Math.max(score, 48), 95);
        let whyFits = `Strong alignment with your profile for ${country.keyStrengths[0]}.`;
        if (cKey === "Australia") {
            whyFits = "Strong fit for graduate employability, high minimum wage, and post-study work rights in your target career fields.";
        }
        else if (cKey === "Ireland") {
            whyFits = "Strong fit for European corporate tech hubs, 1-year master's ROI, and 2-year stay back visa options.";
        }
        else if (cKey === "UK") {
            whyFits = "Strong fit for intensive 1-year Master's degrees, prestigious heritage, and extensive specialisation options.";
        }
        else if (cKey === "Germany") {
            whyFits = "Superb fit for engineering/tech excellence with virtually zero tuition fees at renowned public universities.";
        }
        else if (cKey === "USA") {
            whyFits = "World-leading research ecosystems, maximum compensation upside, and 3-year STEM OPT career horizons.";
        }
        else if (cKey === "Canada") {
            whyFits = "Renowned public universities, multicultural safety, and up to 3 years of post-graduation work permits (PGWP).";
        }
        let whatToInvestigate = "Validate specific university admission criteria, English language cutoffs, and cost-of-living breakdowns with your counsellor.";
        if (cKey === "Germany") {
            whatToInvestigate = "Verify exact credit equivalency (ECTS), APS certificate clearance, and German language requirements.";
        }
        else if (cKey === "Ireland") {
            whatToInvestigate = "Examine student accommodation availability and Dublin vs regional university fee structures.";
        }
        else if (cKey === "Australia") {
            whatToInvestigate = "Evaluate Genuine Student (GS) criteria, regional visa points, and health insurance (OSHC).";
        }
        else if (cKey === "UK") {
            whatToInvestigate = "Assess tuition payment schedules, CAS turnaround times, and tier-2 employer sponsorship trends.";
        }
        else if (cKey === "USA") {
            whatToInvestigate = "Review F-1 visa interview appointment windows, Assistantship/TA/RA availability, and total I-20 funding proof.";
        }
        return {
            countryCode: country.code,
            countryName: country.name,
            flag: country.flag,
            fitScore,
            whyFits,
            whatToInvestigate,
            budgetIndicator: country.budgetTier,
            postStudyWorkSummary: country.postStudyWorkSummary,
            careerRelevance: `High demand for ${careerMatches[0]?.title || "technical & business roles"}`
        };
    });
    // Sort descending by fit score and return top 4
    scoredCountries.sort((a, b) => b.fitScore - a.fitScore);
    return scoredCountries.slice(0, 4);
}
// -------------------------------------------------------------
// RED FLAG / COUNSELLOR ATTENTION AREA ENGINE
// -------------------------------------------------------------
function generateAttentionPoints(data, scores, countryMatches) {
    const points = [];
    // 1. Budget mismatch check
    const budget = data.financial.totalBudget;
    const topCountries = data.countryDiscovery.consideringCountries;
    if ((budget === "Under ₹15 lakh" || budget === "₹15–25 lakh") &&
        (topCountries.includes("USA") || topCountries.includes("Australia"))) {
        points.push({
            id: "budget_destination_gap",
            title: "Budget & Destination Calibration Needed",
            severity: "high",
            description: `Student indicated a budget of ${budget}, but expressed strong preference for higher-investment destinations (USA/Australia) where total costs typically surpass ₹35–₹50 Lakhs.`,
            recommendedQuestion: "Explore affordable European alternatives (e.g. Germany/Italy) or structured education loans with grace periods to bridge the shortfall."
        });
    }
    // 2. Career clarity
    if (scores.careerClarityScore < 50) {
        points.push({
            id: "career_clarity_unclear",
            title: "Career Objective Needs Sharpening",
            severity: "medium",
            description: "Student is still exploring post-study career goals. Selecting a rigid specialized program without clarity could lead to course dissatisfaction.",
            recommendedQuestion: "Help the student map their day-to-day work preferences to specific career job titles before locking course codes."
        });
    }
    // 3. Academic backlogs or gaps
    if (data.academic.backlogs === "3-5" || data.academic.backlogs === "6+") {
        points.push({
            id: "academic_backlog_review",
            title: "Academic Backlog Mitigation Strategy",
            severity: "high",
            description: `Student reported ${data.academic.backlogs} backlogs. Certain destination universities have strict backlog caps (e.g., max 2–4 backlogs for top universities).`,
            recommendedQuestion: "Identify partner institutions that evaluate holistic work experience or offer pathway/pre-master's transitions."
        });
    }
    if (data.academic.gapYears === "2" || data.academic.gapYears === "3+") {
        points.push({
            id: "study_gap_documentation",
            title: "Study Gap Documentation Required",
            severity: "medium",
            description: `Student reported a gap of ${data.academic.gapYears} years. High commission visa authorities (especially Australia and UK) require verifiable justification.`,
            recommendedQuestion: "Ensure the student has official appointment letters, salary slips, or certificate proofs for the entire gap interval."
        });
    }
    // 4. Country rigidity
    if (data.countryDiscovery.consideringCountries.length === 1 && scores.countryFlexibilityScore < 50) {
        points.push({
            id: "country_rigidity",
            title: "High Single-Country Dependency",
            severity: "medium",
            description: `Student is exclusively fixated on ${data.countryDiscovery.consideringCountries[0]} with low flexibility score (${scores.countryFlexibilityScore}/100).`,
            recommendedQuestion: "Present comparable ROI and career outcome data from alternative countries to build a safer dual-country application strategy."
        });
    }
    // 5. English proficiency status
    if (data.academic.englishTestStatus === "Planning to Take") {
        points.push({
            id: "english_test_timeline",
            title: "Standardized English Test Timeline",
            severity: "info",
            description: "Student has not yet booked or sat for IELTS/PTE/TOEFL. Intake deadlines may be approaching.",
            recommendedQuestion: "Determine immediate test booking dates and discuss internal English proficiency waiver possibilities based on degree medium of instruction."
        });
    }
    // 6. International living self-reliance
    if (scores.internationalReadinessScore < 55) {
        points.push({
            id: "international_readiness_support",
            title: "Student Living & Lifestyle Mentorship",
            severity: "info",
            description: "Student expressed anxiety regarding independent living, household responsibilities, or cultural adjustment abroad.",
            recommendedQuestion: "Offer Grassroots pre-departure briefings and connect the student with active alumni student networks in their destination city."
        });
    }
    // 7. Decision making involvement
    if (data.motivation.primaryDecisionMaker === "Parents") {
        points.push({
            id: "parent_involvement",
            title: "Parental Participation in Counselling",
            severity: "info",
            description: "Parents are designated as the primary decision makers for budget and safety approvals.",
            recommendedQuestion: "Schedule a joint counselling session including parents to address financial transparency, university safety, and stay-back regulations."
        });
    }
    // Ensure at least 3 attention areas
    if (points.length < 3) {
        points.push({
            id: "roi_course_alignment",
            title: "Validate Degree Duration vs ROI Expectations",
            severity: "info",
            description: "Compare 1-year fast-track Master's pathways against 2-year programs with built-in summer internships based on the student's cashflow expectations.",
            recommendedQuestion: "Walk the student through break-even projections for their top 2 course options."
        });
    }
    return points;
}
// -------------------------------------------------------------
// PERSONALIZED DYNAMIC NARRATIVE SYNTHESIS
// -------------------------------------------------------------
function generatePersonalizedSummary(data, scores, careerMatches, countryMatches) {
    const name = data.studentInfo.fullName ? data.studentInfo.fullName.split(" ")[0] : "You";
    const careerName = careerMatches[0]?.title || "Analytical & Technical";
    const topCountry = countryMatches[0]?.countryName || "global study hubs";
    const roiTrait = scores.roiOrientationScore >= 75
        ? "You exhibit strong commercial pragmatism, prioritizing tangible employability and rapid return on educational investment."
        : "You are driven predominantly by academic prestige, specialized mastery, and holistic life immersion.";
    const flexTrait = scores.countryFlexibilityScore >= 65
        ? "Crucially, you show healthy strategic flexibility, recognizing that the right course and career environment outweighs rigid geographic fixation."
        : "You currently maintain a focused geographic preference, making accurate university selection and early deadline adherence essential.";
    const readinessTrait = scores.academicReadinessScore >= 75
        ? "Your academic trajectory provides a solid foundation for competitive university shortlists."
        : "With targeted strategic positioning, strong SOP drafting, and appropriate university tiering, your profile can be presented compellingly.";
    return `${name}, your assessment reveals a clear inclination toward ${careerName}. ${roiTrait} ${flexTrait} ${readinessTrait} Our preliminary matching indicates promising compatibility with ${topCountry} and related international study destinations.`;
}
