import React from "react";
import { X, Printer, FileText, User, AlertTriangle, Calendar, Brain, Target, Sparkles } from "lucide-react";
export const CounsellorReportModal = ({ data, result, onClose, onScheduleCall }) => {
    const { studentInfo, academic, financial, motivation, expectations, careerClarity, psychology } = data;
    const { scores, careerMatches, courseMatches, countryMatches, counsellorAttentionPoints, psychologyDiagnostic } = result;
    const handlePrint = () => {
        window.print();
    };
    return (<div className="fixed inset-0 z-[1500] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 print:p-0 print:static print:bg-white">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden print:border-0 print:max-h-none print:shadow-none print:bg-white print:text-black">
        {/* Header Bar */}
        <div className="p-5 sm:p-6 border-b border-slate-200 flex items-center justify-between bg-white print:border-b-2 print:border-black">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-700 flex items-center justify-center print:hidden">
              <FileText className="w-5 h-5"/>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-extrabold text-slate-900 print:text-black">
                  Counsellor Briefing Dossier
                </h3>
                <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 print:border-black print:text-black">
                  Confidential • Grassroots Internal
                </span>
              </div>
              <p className="text-xs text-slate-500 print:text-slate-600">
                Student preferences and readiness for a counseling discussion
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 print:hidden">
            <button onClick={handlePrint} className="p-2 rounded-xl text-slate-500 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 transition" title="Print Counsellor Dossier">
              <Printer className="w-4 h-4"/>
            </button>
            <button onClick={onClose} className="p-2 rounded-xl text-slate-500 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 transition">
              <X className="w-4 h-4"/>
            </button>
          </div>
        </div>

        {/* Scrollable Report Body */}
        <div className="p-6 sm:p-8 overflow-y-auto space-y-8 text-left text-xs sm:text-sm bg-slate-50/50">
          <p className="p-3 rounded-xl bg-amber-50 text-amber-900">Scoring rules reused from the supplied assessment frontend. Scores support counseling and require business review. Destination data is illustrative; verify costs and policies before recommending a program.</p>
          {/* 1. STUDENT SNAPSHOT */}
          <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs print:border-slate-300 print:bg-slate-50">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-700 print:text-indigo-900 uppercase tracking-wider mb-4">
              <User className="w-4 h-4"/>
              <span>Student Snapshot</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <span className="text-slate-400 block">Student Name:</span>
                <span className="text-slate-900 print:text-black font-bold text-sm">
                  {studentInfo.fullName || "Unspecified"}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Contact Info:</span>
                <span className="text-slate-800 print:text-black font-semibold">
                  {studentInfo.mobile} <br />
                  {studentInfo.email}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">City & Age:</span>
                <span className="text-slate-800 print:text-black font-medium">
                  {studentInfo.city || "N/A"} • {studentInfo.age ? `${studentInfo.age} yrs` : "N/A"}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Intended Intake:</span>
                <span className="text-indigo-600 print:text-indigo-800 font-bold">
                  {studentInfo.intendedIntake}
                </span>
              </div>

              <div>
                <span className="text-slate-400 block">Target Degree:</span>
                <span className="text-slate-900 print:text-black font-semibold">
                  {studentInfo.targetDegree}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Academic Background:</span>
                <span className="text-slate-800 print:text-black">
                  {academic.bachelorsDegree ? `${academic.bachelorsDegree} in ${academic.bachelorsMajor}` : studentInfo.currentEducation}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Academic Performance:</span>
                <span className="text-slate-800 print:text-black font-medium">
                  UG: {academic.bachelorsPercentageOrCGPA || "N/A"} • 12th: {academic.twelfthPercentage || "N/A"}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Backlogs & Gap:</span>
                <span className={`font-bold ${academic.backlogs !== "0" ? "text-amber-700 print:text-amber-900" : "text-emerald-700"}`}>
                  Backlogs: {academic.backlogs} • Gap: {academic.gapYears} yr
                </span>
              </div>

              <div>
                <span className="text-slate-400 block">Work Experience:</span>
                <span className="text-slate-800 print:text-black">
                  {academic.workExperienceYears} (Internships: {academic.internships})
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">English Language Test:</span>
                <span className="text-slate-800 print:text-black font-medium">
                  {academic.englishTestStatus}: {academic.englishTestScore || academic.englishTestType || "Pending"}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">GRE / Standardized Test:</span>
                <span className="text-slate-800 print:text-black">
                  {academic.standardizedTestStatus} {academic.standardizedTestScore ? `(${academic.standardizedTestScore})` : ""}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Decision Maker:</span>
                <span className="text-slate-800 print:text-black font-medium">
                  {motivation.primaryDecisionMaker}
                </span>
              </div>
            </div>
          </div>

          {/* 2. PROFILE SCORES BREAKDOWN */}
          <div>
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">
              Diagnostic Scores (0–100 Benchmark)
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-white border border-slate-200 text-center shadow-xs">
                <span className="text-[11px] text-slate-500 block font-medium">Overall Preparedness</span>
                <span className="text-xl font-extrabold text-slate-900 print:text-black">
                  {scores.overallScore}/100
                </span>
                <span className="text-[10px] text-indigo-600 font-bold block mt-0.5">
                  {scores.overallLabel}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200 text-center shadow-xs">
                <span className="text-[11px] text-slate-500 block font-medium">Career Clarity</span>
                <span className="text-xl font-extrabold text-slate-900 print:text-black">
                  {scores.careerClarityScore}/100
                </span>
                <span className="text-[10px] text-slate-500 block mt-0.5 font-medium">
                  {scores.careerClarityScore > 75 ? "Defined goals" : "Needs sharpening"}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200 text-center shadow-xs">
                <span className="text-[11px] text-slate-500 block font-medium">Academic Readiness</span>
                <span className="text-xl font-extrabold text-slate-900 print:text-black">
                  {scores.academicReadinessScore}/100
                </span>
                <span className="text-[10px] text-slate-500 block mt-0.5 font-medium">
                  Rigor & backlog index
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200 text-center shadow-xs">
                <span className="text-[11px] text-slate-500 block font-medium">Financial Readiness</span>
                <span className="text-xl font-extrabold text-slate-900 print:text-black">
                  {scores.financialReadinessScore}/100
                </span>
                <span className="text-[10px] text-slate-500 block mt-0.5 font-medium">
                  {financial.totalBudget}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200 text-center shadow-xs">
                <span className="text-[11px] text-slate-500 block font-medium">International Readiness</span>
                <span className="text-xl font-extrabold text-slate-900 print:text-black">
                  {scores.internationalReadinessScore}/100
                </span>
                <span className="text-[10px] text-slate-500 block mt-0.5 font-medium">
                  Independence level
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200 text-center shadow-xs">
                <span className="text-[11px] text-slate-500 block font-medium">ROI Orientation</span>
                <span className="text-xl font-extrabold text-slate-900 print:text-black">
                  {scores.roiOrientationScore}/100
                </span>
                <span className="text-[10px] text-slate-500 block mt-0.5 font-medium">
                  Break-even sensitivity
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200 text-center shadow-xs">
                <span className="text-[11px] text-slate-500 block font-medium">Strategic Flexibility</span>
                <span className="text-xl font-extrabold text-slate-900 print:text-black">
                  {scores.countryFlexibilityScore}/100
                </span>
                <span className="text-[10px] text-slate-500 block mt-0.5 font-medium">
                  Adaptability index
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200 text-center shadow-xs">
                <span className="text-[11px] text-slate-500 block font-medium">Course Fit</span>
                <span className="text-xl font-extrabold text-slate-900 print:text-black">
                  {scores.courseFitScore}/100
                </span>
                <span className="text-[10px] text-slate-500 block mt-0.5 font-medium">
                  Aptitude alignment
                </span>
              </div>

              <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-200 text-center shadow-xs">
                <span className="text-[11px] text-indigo-700 block font-bold">Psychological Fit</span>
                <span className="text-xl font-extrabold text-indigo-900 print:text-black">
                  {scores.psychologicalFitScore || 75}/100
                </span>
                <span className="text-[10px] text-indigo-600 block mt-0.5 font-medium">
                  Vocational mindset
                </span>
              </div>
            </div>
          </div>

          {/* 3. CAREER PSYCHOLOGIST DIAGNOSTIC SHEET & VOCATIONAL ANCHORS */}
          <div className="p-5 rounded-2xl bg-indigo-50/70 border border-indigo-200 shadow-xs print:border-indigo-900">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-900 uppercase tracking-wider">
                <Brain className="w-4 h-4 text-indigo-700"/>
                <span>Career Preferences — Mindset & Vocational Anchors</span>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold">
                Fit Score: {scores.psychologicalFitScore || 75}/100
              </span>
            </div>

            {/* Diagnostic Matrix Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
              <div className="p-3 rounded-xl bg-white border border-indigo-100 text-xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                  Cognitive Archetype
                </span>
                <span className="font-bold text-slate-900 block leading-snug">
                  {psychologyDiagnostic?.cognitiveArchetype || psychology?.cognitiveStyle || "Analytical & Data-Driven"}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-indigo-100 text-xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                  Schein Career Anchor
                </span>
                <span className="font-bold text-indigo-800 block leading-snug">
                  {psychologyDiagnostic?.careerAnchor || psychology?.careerAnchor || "Technical & Functional Mastery"}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-indigo-100 text-xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                  High-Performance Work Fit
                </span>
                <span className="font-bold text-slate-900 block leading-snug">
                  {psychologyDiagnostic?.workEnvironmentFit || psychology?.workEnvironment || "Dynamic Scaleup / High Autonomy"}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-indigo-100 text-xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                  7-10 Year Career Horizon
                </span>
                <span className="font-bold text-slate-900 block leading-snug">
                  {psychologyDiagnostic?.tenYearCareerHorizon || psychology?.longTermVision || "Senior Domain Authority"}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-indigo-100 text-xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                  Risk & Market Volatility
                </span>
                <span className="font-bold text-slate-900 block leading-snug">
                  {psychologyDiagnostic?.riskProfile || psychology?.riskTolerance || "Calculated Risk (Growth Upside)"}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-indigo-100 text-xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                  Geographic & Settlement Horizon
                </span>
                <span className="font-bold text-slate-900 block leading-snug">
                  {psychologyDiagnostic?.settlementHorizon || psychology?.geographicPlan || "Long-Term Global Settlement"}
                </span>
              </div>
            </div>

            {/* Psychologist Strategic Takeaways */}
            <div className="p-3.5 rounded-xl bg-white border border-indigo-200/80 mb-3 text-xs">
              <div className="font-bold text-indigo-900 mb-2 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-600"/>
                <span>Career Preference Insights & Discussion Notes</span>
              </div>
              <ul className="space-y-1.5 text-slate-700">
                {(psychologyDiagnostic?.psychologistKeyTakeaways || [
            "Student displays consistent intrinsic motivation driven by intellectual rigor.",
            "Avoid generic generalist courses; require specialized curricula matching cognitive archetype.",
            "Recommend highlighting industry labs and post-study work routes during the counselling session."
        ]).map((note, i) => (<li key={i} className="flex items-start gap-2">
                    <span className="text-indigo-600 font-bold">•</span>
                    <span>{note}</span>
                  </li>))}
              </ul>
            </div>

            {/* Recommended Psychologist Probing Questions for Counsellor */}
            <div className="p-3.5 rounded-xl bg-indigo-950 text-white text-xs print:bg-slate-900">
              <div className="font-bold text-indigo-200 mb-2 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-indigo-400"/>
                <span>Recommended Psychological Probing Questions for 1-on-1 Session</span>
              </div>
              <div className="space-y-1.5">
                {(psychologyDiagnostic?.recommendedCounsellorProbingQuestions || [
            "“What kind of complex problems make you lose track of time when working?”",
            "“If you had to choose between guaranteed early stability vs high-growth autonomy with higher risk, which would you lean toward?”",
            "“Where do you realistically see your career trajectory 7 to 10 years after completing your international degree?”"
        ]).map((q, i) => (<div key={i} className="text-indigo-100 font-medium pl-3 border-l-2 border-indigo-500">
                    {i + 1}. {q}
                  </div>))}
              </div>
            </div>
          </div>

          {/* 4. COUNSELLOR ATTENTION AREAS (CRITICAL PRE-CALL BRIEFING) */}
          <div className="p-5 rounded-2xl bg-amber-50/80 border border-amber-200/90 shadow-xs print:border-amber-700">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-800 print:text-amber-800 uppercase tracking-wider mb-3">
              <AlertTriangle className="w-4 h-4 text-amber-600"/>
              <span>Counsellor Attention Areas — High Priority Discussion Points</span>
            </div>

            <div className="space-y-3">
              {counsellorAttentionPoints.map((pt, idx) => (<div key={pt.id} className="p-3.5 rounded-xl bg-white border border-amber-200/70 text-xs shadow-2xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-slate-900 print:text-black">
                      {idx + 1}. {pt.title}
                    </span>
                    <span className="text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                      {pt.severity}
                    </span>
                  </div>
                  <p className="text-slate-600 print:text-slate-600 mb-1.5 leading-relaxed">
                    {pt.description}
                  </p>
                  <div className="text-indigo-700 print:text-indigo-900 font-semibold">
                    Suggested Counsellor Question: “{pt.recommendedQuestion}”
                  </div>
                </div>))}
            </div>
          </div>

          {/* 4. TOP CAREER & COURSE MATCHES */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs">
              <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
                Top Career Direction Matches
              </h5>
              <div className="space-y-2.5">
                {careerMatches.map((cm, idx) => (<div key={cm.clusterId} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-slate-900 print:text-black block">
                        #{idx + 1} {cm.title}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {cm.subSpecializations.slice(0, 2).join(", ")}
                      </span>
                    </div>
                    <span className="font-mono text-indigo-600 font-bold">
                      {cm.matchPercentage}%
                    </span>
                  </div>))}
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs">
              <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
                Top Suggested Course Families
              </h5>
              <div className="space-y-2.5">
                {courseMatches.map((c, idx) => (<div key={c.title} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-slate-900 print:text-black block">
                        #{idx + 1} {c.title}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Duration: {c.typicalDuration}
                      </span>
                    </div>
                    <span className="font-mono text-indigo-600 font-bold">
                      {c.fitScore}%
                    </span>
                  </div>))}
              </div>
            </div>
          </div>

          {/* 5. DESTINATION FIT & FINANCIAL PROFILE */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs">
              <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
                Indicative Country Fit Ranking
              </h5>
              <div className="space-y-2.5">
                {countryMatches.map((c, idx) => (<div key={c.countryCode} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-lg">{c.flag}</span>
                      <div>
                        <span className="font-bold text-slate-900 print:text-black">
                          {c.countryName}
                        </span>
                        <span className="text-[11px] text-slate-500 block">
                          Tier: {c.budgetIndicator}
                        </span>
                      </div>
                    </div>
                    <span className="font-mono text-indigo-600 font-bold">
                      {c.fitScore}% Fit
                    </span>
                  </div>))}
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col justify-between">
              <div>
                <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
                  Financial Profile & Capital Structure
                </h5>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Declared Total Budget:</span>
                    <span className="text-slate-900 print:text-black font-semibold">
                      {financial.totalBudget}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Primary Funding Mechanism:</span>
                    <span className="text-slate-900 print:text-black font-semibold">
                      {financial.fundingMethod}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">ROI Sensitivity:</span>
                    <span className="text-slate-900 print:text-black font-semibold">
                      {financial.roiImportance} / 5
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Open to lower-ranked for ROI:</span>
                    <span className="text-slate-900 print:text-black font-semibold">
                      {financial.considerLowerRankedForRoi}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                Primary Motivation:{" "}
                <span className="text-indigo-600 font-semibold">
                  {motivation.reasonsForStudyingAbroad.slice(0, 3).join(", ") || "Career Growth"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-5 border-t border-slate-200 flex items-center justify-between bg-white print:hidden">
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 bg-white border border-slate-200 shadow-xs">
            Close Dossier
          </button>

          <div className="flex items-center gap-3">
            <button onClick={handlePrint} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 shadow-xs transition">
              <Printer className="w-3.5 h-3.5"/>
              <span>Print Dossier</span>
            </button>

            {onScheduleCall && (<button onClick={() => {
                onClose();
                onScheduleCall();
            }} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-xs transition">
                <Calendar className="w-3.5 h-3.5"/>
                <span>Book / Schedule Counselling</span>
              </button>)}
          </div>
        </div>
      </div>
    </div>);
};
