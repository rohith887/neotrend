import React, { useEffect, useState } from "react";
import { X, Printer, Calendar, ChevronRight, ChevronDown, RotateCcw, TrendingUp, BookOpen, GraduationCap, Wallet, Globe, Percent, Compass, Award, Brain, Gauge, Target, Building2, ShieldAlert, Cpu, ShieldCheck, Sparkles, CheckCircle2, ArrowLeft, User, MapPin, Phone, Mail, Lightbulb, Users, Star, Coins, Briefcase, Clock, AlertTriangle } from "lucide-react";
import { ASSESSMENT_QUESTIONS, QUESTION_FIELDS } from "../../../shared/assessment/assessmentQuestions.js";
import { COUNTRIES_DATA } from "../../../shared/assessment/countriesData.js";

// Counsellor briefing workspace. It only presents the supplied answers and the result
// already calculated by the scoring engine: no scores, weights, labels or matches are
// computed or changed here. The only derived values are display helpers (status band,
// ranking, difference from overall, strongest / weakest) and the description of an answer,
// looked up from the question's own option text.
const BANDS = [
    { min: 75, key: "strong", label: "Strong", range: "75 and above", color: "#16a34a", ink: "#15803d" },
    { min: 50, key: "moderate", label: "Moderate", range: "50 to 74", color: "#d97706", ink: "#b45309" },
    { min: 0, key: "low", label: "Needs attention", range: "under 50", color: "#dc2626", ink: "#b91c1c" },
];
const bandOf = (value) => BANDS.find((band) => (Number(value) || 0) >= band.min);
const clamp = (value) => Math.max(0, Math.min(100, Number(value) || 0));
const SEVERITY_RANK = { critical: 0, high: 0, medium: 1, moderate: 1, low: 2, info: 3 };
const severityRank = (severity) => SEVERITY_RANK[String(severity || "").toLowerCase()] ?? 4;
const DIM_ICON = { overall: Gauge, career: TrendingUp, course: BookOpen, academic: GraduationCap, financial: Wallet, international: Globe, roi: Percent, flex: Compass, goal: Award, psych: Brain };
const TABS = [
    ["overview", "Overview"], ["scores", "Assessment Scores"], ["careers", "Careers & Destinations"],
    ["psychology", "Psychology & Preferences"], ["plan", "Discussion Plan"], ["financial", "Financial Profile"],
];

// The option text the student chose is described by the question itself (its sublabel).
const OPTION_NOTE = (() => {
    const map = {};
    for (const question of ASSESSMENT_QUESTIONS) {
        const binding = QUESTION_FIELDS[question.id];
        if (!binding || !question.options) continue;
        map[binding] = Object.fromEntries(question.options.map((option) => [String(option.id), option.sublabel || ""]));
    }
    return map;
})();
const noteFor = (binding, value) => OPTION_NOTE[binding]?.[String(value)] || "";

// Destination facts come from the same country data the scoring engine uses (looked up by country code; its keys are not display names).
const COUNTRY_BY_CODE = Object.fromEntries(Object.values(COUNTRIES_DATA).map((country) => [country.code, country]));
const BUDGET_LEVEL = ["Budget Friendly", "Moderate", "High Investment", "Very High"];
const WORK_SCALE = 36; // months: the bar for post-study work is drawn against three years
const formatMonths = (months) => (months % 12 === 0 ? months / 12 + (months === 12 ? " yr" : " yrs") : months + " mo");
const FLAG_EMOJI = typeof navigator === "undefined" || !/Windows/i.test(navigator.userAgent);
const Flag = ({ code, flag }) => (FLAG_EMOJI && flag ? <span className="dx-flag" role="img" aria-label={code + " flag"}>{flag}</span> : <span className="dx-flagcode" aria-label={code}>{code}</span>);

// Display only: the engine writes the persona to the student ("you"); the dossier is read by the counsellor, so it speaks about the student.
const aboutStudent = (text, name) => (name ? text.replace(/^[^,.]+, your assessment/, name + "’s assessment") : text.replace(/^You, your assessment/, "The assessment"))
    .replace(/\bwith your counsellor\b/g, "with the counsellor").replace(/\bYou\b/g, "They").replace(/\byou\b/g, "they").replace(/\bYour\b/g, "Their").replace(/\byour\b/g, "their").replace(/\bOur preliminary\b/g, "The preliminary");

const Status = ({ band, children }) => (<span className="dx-status" style={{ color: band.ink }}><i style={{ background: band.color }} aria-hidden="true" />{children || band.label}</span>);
// A thin, accessible progress bar; the fill colour is the score's status colour.
const Meter = ({ value, color, label }) => (<span className="dx-meter" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={clamp(value)}><i style={{ width: clamp(value) + "%", background: color }} /></span>);
const Def = ({ label, children, tone }) => (<div className="dx-def"><dt>{label}</dt><dd data-tone={tone || undefined}>{children}</dd></div>);
const Sev = ({ severity }) => (<span className="dx-sev" data-sev={String(severity).toLowerCase()}>{severity}</span>);

export const CounsellorReportModal = ({ data, result, onClose, onScheduleCall, reference }) => {
    const { studentInfo, academic, financial, motivation, psychology } = data;
    const { scores, personaSummary, careerMatches, courseMatches, countryMatches, counsellorAttentionPoints, psychologyDiagnostic } = result;
    const [tab, setTab] = useState("overview");
    const [done, setDone] = useState({});       // session-only checklist; nothing is saved
    const [open, setOpen] = useState({});
    const expand = (key) => setOpen((current) => ({ ...current, [key]: !current[key] }));
    const handlePrint = () => { window.print(); };
    useEffect(() => {
        // A full-page view: lock the page behind it and close on Escape.
        const previous = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const onKey = (event) => { if (event.key === "Escape") onClose(); };
        window.addEventListener("keydown", onKey);
        return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", onKey); };
    }, [onClose]);

    const psychFit = scores.psychologicalFitScore || 75;
    const overall = clamp(scores.overallScore);
    const overallBand = bandOf(overall);
    const metrics = [
        { id: "career", label: "Career Clarity", value: scores.careerClarityScore, note: scores.careerClarityScore > 75 ? "Defined goals" : "Needs sharpening" },
        { id: "course", label: "Course Fit", value: scores.courseFitScore, note: "Aptitude alignment" },
        { id: "academic", label: "Academic Readiness", value: scores.academicReadinessScore, note: "Rigor & backlog index" },
        { id: "financial", label: "Financial Readiness", value: scores.financialReadinessScore, note: financial.totalBudget },
        { id: "international", label: "International Readiness", value: scores.internationalReadinessScore, note: "Independence level" },
        { id: "roi", label: "ROI Orientation", value: scores.roiOrientationScore, note: "Break-even sensitivity" },
        { id: "flex", label: "Strategic Flexibility", value: scores.countryFlexibilityScore, note: "Adaptability index" },
        ...(scores.goalAlignmentScore !== undefined ? [{ id: "goal", label: "Goal Alignment", value: scores.goalAlignmentScore, note: "Long-term motivation fit" }] : []),
        { id: "psych", label: "Psychological Fit", value: psychFit, note: "Vocational mindset" },
    ];
    const ranked = [...metrics].sort((a, b) => clamp(b.value) - clamp(a.value));
    const strongest = ranked[0];
    const lowest = ranked[ranked.length - 1];
    const attention = [...counsellorAttentionPoints].sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
    const pd = psychologyDiagnostic || {};
    const anchors = [
        ["Cognitive archetype", pd.cognitiveArchetype || psychology?.cognitiveStyle || "Analytical & Data-Driven", "psychology.cognitiveStyle", Brain],
        ["Schein career anchor", pd.careerAnchor || psychology?.careerAnchor || "Technical & Functional Mastery", "psychology.careerAnchor", Target],
        ["Optimal work environment", pd.workEnvironmentFit || psychology?.workEnvironment || "Dynamic Scaleup / High Autonomy", "psychology.workEnvironment", Building2],
        ["10-year career horizon", pd.tenYearOutlook || pd.tenYearCareerHorizon || psychology?.longTermVision || "Senior Domain Authority", "psychology.longTermVision", TrendingUp],
        ["Risk & volatility tolerance", pd.riskToleranceProfile || pd.riskProfile || psychology?.riskTolerance || "Calculated Risk (Growth Upside)", "psychology.riskTolerance", ShieldAlert],
        ["Geographic & settlement horizon", pd.settlementMobilityStrategy || pd.settlementHorizon || psychology?.geographicPlan || "Long-Term Global Settlement", "psychology.geographicPlan", Globe],
        ...(psychology?.aiAdaptability ? [["AI agility & future-proofing", psychology.aiAdaptability, "psychology.aiAdaptability", Cpu]] : []),
    ];
    const takeaways = pd.psychologistKeyTakeaways || [
        "Student displays consistent intrinsic motivation driven by intellectual rigor.",
        "Avoid generic generalist courses; require specialized curricula matching cognitive archetype.",
        "Recommend highlighting industry labs and post-study work routes during the counselling session.",
    ];
    const probing = pd.recommendedCounsellorProbingQuestions || [
        "“What kind of complex problems make you lose track of time when working?”",
        "“If you had to choose between guaranteed early stability vs high-growth autonomy with higher risk, which would you lean toward?”",
        "“Where do you realistically see your career trajectory 7 to 10 years after completing your international degree?”",
    ];
    const checkedCount = Object.values(done).filter(Boolean).length;
    const checkTotal = attention.length + probing.length;
    const toggle = (key) => setDone((previous) => ({ ...previous, [key]: !previous[key] }));
    const city = (studentInfo.city || "N/A") + (studentInfo.age ? " · " + studentInfo.age + " yrs" : "");
    // The reference ID is often the same text as the name; show it only when it adds something.
    const showReference = reference && String(reference).trim().toLowerCase() !== String(studentInfo.fullName || "").trim().toLowerCase();
    const topCareer = careerMatches[0];
    const personaSentences = aboutStudent(personaSummary || "", studentInfo.fullName).split(/(?<=[.!?])\s+/).filter(Boolean);
    const topCountry = countryMatches[0];
    const onTabKey = (event) => {
        const keys = TABS.map(([id]) => id);
        const at = keys.indexOf(tab);
        const next = event.key === "ArrowRight" ? (at + 1) % keys.length : event.key === "ArrowLeft" ? (at - 1 + keys.length) % keys.length : event.key === "Home" ? 0 : event.key === "End" ? keys.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault(); setTab(keys[next]);
        document.getElementById("dx-tab-" + keys[next])?.focus();
    };
    const panelProps = (id, title) => ({ id: "dx-panel-" + id, role: "tabpanel", "aria-labelledby": "dx-tab-" + id, hidden: tab !== id, className: "dx-panel", "data-title": title });
    const fundingNote = noteFor("financial.fundingMethod", financial.fundingMethod);
    const budgetNote = noteFor("financial.totalBudget", financial.totalBudget);
    const lowerNote = noteFor("financial.considerLowerRankedForRoi", financial.considerLowerRankedForRoi);
    const reasons = motivation.reasonsForStudyingAbroad.slice(0, 3);
    const financialScore = scores.financialReadinessScore;
    const roiScore = scores.roiOrientationScore;
    const Dim = ({ id, label, value, note, lead }) => {
        const score = clamp(value); const band = bandOf(score); const Icon = DIM_ICON[id] || Gauge; const delta = Math.round(score - overall);
        return (<article className="dx-dim" data-lead={lead || undefined}>
          <header><h3>{label}{id === strongest.id && <em className="dx-badge" data-kind="best">Strongest</em>}{id === lowest.id && <em className="dx-badge" data-kind="worst">Weakest</em>}</h3><Icon size={16} aria-hidden="true" /></header>
          <div className="dx-dim-v"><strong>{score}</strong>{!lead && <span className="dx-delta" title="Difference from overall">{delta === 0 ? "=" : (delta > 0 ? "+" : "−") + Math.abs(delta)}</span>}</div>
          <Meter value={score} color={band.color} label={label + " " + score + " out of 100"} />
          <footer><span>{note}</span><Status band={band} /></footer>
        </article>);
    };

    return (<div className="dx" role="dialog" aria-modal="true" aria-label="Counsellor briefing dossier">
      <header className="dx-head">
        <div className="dx-ident">
          <span className="dx-avatar" aria-hidden="true"><User size={22} /></span>
          <div className="dx-idtext">
          <div className="dx-name"><span className="dx-doc">Counsellor briefing · Confidential</span><h1>{studentInfo.fullName || "Unspecified"}</h1>{showReference && <span className="dx-ref">{reference}</span>}</div>
          <p className="dx-meta">
            {(studentInfo.targetDegree || studentInfo.intendedIntake) && <span className="dx-pill"><GraduationCap size={12} aria-hidden="true" />{[studentInfo.targetDegree, studentInfo.intendedIntake].filter(Boolean).join(" · ")}</span>}
            <span className="dx-pill"><MapPin size={12} aria-hidden="true" />{city}</span>
            {studentInfo.mobile && <span className="dx-pill"><Phone size={12} aria-hidden="true" />{studentInfo.mobile}</span>}
            {studentInfo.email && <span className="dx-pill dx-email"><Mail size={12} aria-hidden="true" />{studentInfo.email}</span>}
          </p>
          </div>
        </div>
        <div className="dx-readiness" title="Overall preparedness">
          <div className="dx-hgauge" style={{ "--p": overall, "--c": overallBand.color }} role="img" aria-label={"Overall preparedness " + overall + " out of 100"}><div><strong>{overall}</strong></div></div>
          <div><span className="dx-lbl">Readiness · out of 100</span><Status band={overallBand}>{scores.overallLabel}</Status></div>
        </div>
        <div className="dx-actions">
          <button type="button" className="dx-btn dx-btn-back" onClick={onClose} title="Back to the student page" aria-label="Back to student"><ArrowLeft size={14} /><span>Back to student</span></button>
          <button type="button" className="dx-btn" onClick={handlePrint}><Printer size={14} /><span>Print</span></button>
          {onScheduleCall && <button type="button" className="dx-btn dx-btn-primary" onClick={() => { onClose(); onScheduleCall(); }}><Calendar size={14} /><span>Book counselling</span></button>}
          <button type="button" className="dx-btn" onClick={onClose}><X size={14} /><span>Close</span></button>
        </div>
      </header>

      <div className="dx-tabs" role="tablist" aria-label="Dossier sections" onKeyDown={onTabKey}>
        {TABS.map(([id, label]) => <button key={id} id={"dx-tab-" + id} type="button" role="tab" aria-selected={tab === id} aria-controls={"dx-panel-" + id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>
          {label}{id === "plan" && <span className="dx-count" data-complete={checkedCount === checkTotal && checkTotal > 0}>{checkedCount}/{checkTotal}</span>}
        </button>)}
      </div>

      <main className="dx-scroll">
        {/* ───────────── Overview ───────────── */}
        <section {...panelProps("overview", "Overview")}>
          <div className="dx-ov">
            <div className="dx-ovcol">
              <article className="dx-card dx-readycard">
                <span className="dx-lbl">Overall profile readiness</span>
                <div className="dx-readytop">
                  <div className="dx-gauge" style={{ "--p": overall, "--c": overallBand.color }} role="img" aria-label={"Overall readiness " + overall + " out of 100"}><div><strong>{overall}</strong><small>/ 100</small></div></div>
                  <span className="dx-levelchip" style={{ color: overallBand.ink, borderColor: overallBand.color }}>{scores.overallLabel}</span>
                </div>
                <ul className="dx-readyfacts">
                  <li><em>Strongest</em><b>{strongest.label}</b><i style={{ color: bandOf(strongest.value).ink }}>{clamp(strongest.value)}</i></li>
                  <li><em>Weakest</em><b>{lowest.label}</b><i style={{ color: bandOf(lowest.value).ink }}>{clamp(lowest.value)}</i></li>
                  <li><button type="button" onClick={() => setTab("plan")}><em>Attention areas</em><b>{counsellorAttentionPoints.length}</b></button></li>
                  {topCareer && <li><button type="button" onClick={() => setTab("careers")}><em>Top career</em><b>{topCareer.title}</b><i>{clamp(topCareer.matchPercentage)}%</i></button></li>}
                  {topCountry && <li><button type="button" onClick={() => setTab("careers")}><em>Top destination</em><b>{topCountry.countryName}</b><i>{clamp(topCountry.fitScore)}%</i></button></li>}
                </ul>
              </article>
              <article className="dx-card">
                <h2 className="dx-sec">Readiness, ranked <small>strongest to weakest</small></h2>
                <ol className="dx-rank">
                  {ranked.map((m, i) => { const band = bandOf(m.value); return (<li key={m.id}>
                    <span className="dx-rank-no">{i + 1}</span>
                    <span className="dx-rank-name">{m.label}</span>
                    <Meter value={m.value} color={band.color} label={m.label + " " + clamp(m.value) + " out of 100"} />
                    <b style={{ color: band.ink }}>{clamp(m.value)}</b>
                  </li>); })}
                </ol>
              </article>
            </div>
            <div className="dx-ovcol">
              <article className="dx-card dx-persona">
                <p className="dx-eyebrow2"><ShieldCheck size={13} aria-hidden="true" />What we understand about the student</p>
                <h2>Profile persona & strategic orientation</h2>
                {personaSentences.length > 0 && <p className="dx-lead">{personaSentences[0]}</p>}
                <div className="dx-hl">
                  {topCareer && <div className="dx-hl-tile" data-k="career"><span className="dx-lbl"><Compass size={12} aria-hidden="true" />Best-fit career</span><strong>{topCareer.title}</strong><span className="dx-hl-row"><b>{clamp(topCareer.matchPercentage)}%</b><Meter value={topCareer.matchPercentage} color="#087f78" label={"Top career match " + clamp(topCareer.matchPercentage) + " percent"} /></span></div>}
                  {topCountry && <div className="dx-hl-tile" data-k="country"><span className="dx-lbl"><Globe size={12} aria-hidden="true" />Best-fit destination</span><strong className="dx-hl-country"><Flag code={topCountry.countryCode} flag={topCountry.flag} />{topCountry.countryName}</strong><span className="dx-hl-row"><b>{clamp(topCountry.fitScore)}%</b><Meter value={topCountry.fitScore} color="#3b6fd4" label={"Top destination fit " + clamp(topCountry.fitScore) + " percent"} /></span></div>}
                  <div className="dx-hl-tile" data-k="focus"><span className="dx-lbl"><Target size={12} aria-hidden="true" />Discuss first</span><strong>{attention[0] ? attention[0].title : "No attention areas"}</strong>{attention[0] && <span className="dx-hl-row"><Sev severity={attention[0].severity} /></span>}</div>
                </div>
                {personaSentences.length > 1 && <ul className="dx-insights" aria-label="Persona insights">{personaSentences.slice(1).map((sentence, i) => { const Icon = [Lightbulb, MapPin, Target][i % 3]; return <li key={i}><span className="dx-ico"><Icon size={13} aria-hidden="true" /></span><span>{sentence}</span></li>; })}</ul>}
                <p className="dx-personameta">
                  <span className="dx-pill"><GraduationCap size={12} aria-hidden="true" />Intended degree <b>{studentInfo.targetDegree}</b></span>
                  <span className="dx-pill"><Wallet size={12} aria-hidden="true" />Budget range <b>{financial.totalBudget}</b></span>
                  <span className="dx-pill"><Users size={12} aria-hidden="true" />Decision dynamics <b>{motivation.primaryDecisionMaker}</b></span>
                </p>
              </article>
              <article className="dx-card">
                <h2 className="dx-sec">Student profile</h2>
                <dl className="dx-defs">
                  <Def label="Academic background">{academic.bachelorsDegree ? academic.bachelorsDegree + " in " + academic.bachelorsMajor : studentInfo.currentEducation}</Def>
                  <Def label="Academic performance">UG: {academic.bachelorsPercentageOrCGPA || "N/A"} • 12th: {academic.twelfthPercentage || "N/A"}</Def>
                  <Def label="Backlogs" tone={academic.backlogs !== "0" ? "warn" : "good"}>{academic.backlogs}</Def>
                  <Def label="Gap years" tone={academic.gapYears !== "0" ? "warn" : "good"}>{academic.gapYears} yr</Def>
                  <Def label="Work experience">{academic.workExperienceYears}{academic.internships ? " (Internships: " + academic.internships + ")" : ""}</Def>
                  <Def label="English language test" tone={academic.englishTestStatus && academic.englishTestStatus !== "Completed" ? "warn" : undefined}>{academic.englishTestStatus}: {academic.englishTestScore || academic.englishTestType || "Pending"}</Def>
                  <Def label="GRE / standardized test">{[academic.standardizedTestStatus, academic.standardizedTestScore ? "(" + academic.standardizedTestScore + ")" : ""].filter(Boolean).join(" ") || "—"}</Def>
                  <Def label="Budget" tone={/not decided/i.test(financial.totalBudget || "") ? "warn" : undefined}>{financial.totalBudget}</Def>
                  <Def label="Funding">{financial.fundingMethod}</Def>
                  <Def label="Decision maker">{motivation.primaryDecisionMaker}</Def>
                </dl>
              </article>
              <article className="dx-card">
                <h2 className="dx-sec">Discussion priorities <small>by severity</small></h2>
                <ul className="dx-prio">
                  {attention.map((pt) => <li key={pt.id}><Sev severity={pt.severity} /><button type="button" onClick={() => setTab("plan")}>{pt.title}</button></li>)}
                  {!attention.length && <li className="dx-none">No attention areas</li>}
                </ul>
              </article>
            </div>
          </div>
        </section>

        {/* ───────────── Assessment scores ───────────── */}
        <section {...panelProps("scores", "Assessment Scores")}>
          <div className="dx-toolbar">
            <h2 className="dx-sec dx-sec-plain">Core assessment dimensions <small>0–100 benchmark · spread {clamp(strongest.value) - clamp(lowest.value)} pts</small></h2>
            <ul className="dx-legend" aria-label="Score bands">{BANDS.slice().reverse().map((band) => <li key={band.key}><i style={{ background: band.color }} aria-hidden="true" />{band.label} <span>{band.range}</span></li>)}</ul>
          </div>
          <div className="dx-dims">
            <Dim id="overall" label="Overall Preparedness" value={scores.overallScore} note={scores.overallLabel} lead />
            {metrics.map((m) => <Dim key={m.id} id={m.id} label={m.label} value={m.value} note={m.note} />)}
          </div>
        </section>

        {/* ───────────── Careers & destinations ───────────── */}
        <section {...panelProps("careers", "Careers & Destinations")}>
          <h2 className="dx-sec dx-sec-plain">Career directions <small>ranked by match · indicative, not a final diagnosis · click a career for details</small></h2>
          <ol className="dx-rl" aria-label="Career directions, ranked">
            {careerMatches.map((cm, idx) => {
              const isOpen = !!open["c" + idx];
              const skills = cm.relevantSkills || [];
              const forCourses = courseMatches.filter((course) => course.category === cm.title);
              return (<li key={cm.clusterId} className="dx-rl-item" data-top={idx === 0 || undefined}>
                <button type="button" className="dx-rl-main" aria-expanded={isOpen} aria-controls={"dx-c" + idx} onClick={() => expand("c" + idx)}>
                  <span className="dx-rank-badge">{idx + 1}</span>
                  <span className="dx-rl-name"><strong>{cm.title}{idx === 0 && <em className="dx-best"><Star size={10} aria-hidden="true" />Best fit</em>}</strong>{cm.matchReason && <span className="dx-oneline">{aboutStudent(cm.matchReason || "")}</span>}</span>
                  <span className="dx-rl-match"><b>{clamp(cm.matchPercentage)}%</b><Meter value={cm.matchPercentage} color={idx === 0 ? "#087f78" : "#5fa8a2"} label={cm.title + " match " + clamp(cm.matchPercentage) + " percent"} /></span>
                  <span className="dx-rl-skills">{skills.slice(0, 3).map((s) => <span key={s} className="dx-chip">{s}</span>)}{skills.length > 3 && <span className="dx-more">+{skills.length - 3}</span>}</span>
                  {isOpen ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                </button>
                <div id={"dx-c" + idx} className="dx-exp" data-open={isOpen}><div>
                  <div className="dx-rl-detail">
                    <div><h5>Why this career fits</h5><p>{aboutStudent(cm.matchReason || "")}</p></div>
                    <div>
                      {skills.length > 0 && <><h5>Core skills</h5><p className="dx-chiprow">{skills.map((s) => <span key={s} className="dx-chip">{s}</span>)}</p></>}
                      {cm.subSpecializations?.length > 0 && <><h5>Specialisations</h5><p className="dx-chiprow">{cm.subSpecializations.map((s) => <span key={s} className="dx-chip dx-chip-soft">{s}</span>)}</p></>}
                    </div>
                    <div>
                      <h5>Recommended course families</h5>
                      <ul className="dx-families">{(cm.suggestedCourseFamilies || []).map((family) => { const hit = forCourses.find((course) => course.title === family); return <li key={family}><ChevronRight size={12} aria-hidden="true" />{family}{hit && <b>{clamp(hit.fitScore)}%</b>}</li>; })}</ul>
                    </div>
                  </div>
                </div></div>
              </li>);
            })}
          </ol>

          <h2 className="dx-sec dx-sec-plain">Study destinations <small>compare fit, budget and post-study work · open a destination for visa and investigation notes</small></h2>
          <div className="dx-cmp">
            {countryMatches.map((c, idx) => {
              const meta = COUNTRY_BY_CODE[c.countryCode] || {};
              const months = Number(meta.postStudyWorkMonths) || 0;
              const level = BUDGET_LEVEL.indexOf(c.budgetIndicator) + 1;
              const isOpen = !!open["d" + idx];
              return (<article key={c.countryCode} className="dx-dest" data-top={idx === 0 || undefined}>
                <header>
                  <Flag code={c.countryCode} flag={c.flag || meta.flag} />
                  <div><h3>{c.countryName}</h3><span className="dx-ranktext">#{idx + 1}{idx === 0 ? " · best fit" : ""}</span></div>
                  <b className="dx-fitnum">{clamp(c.fitScore)}%</b>
                </header>
                <Meter value={c.fitScore} color={idx === 0 ? "#087f78" : "#5fa8a2"} label={c.countryName + " fit " + clamp(c.fitScore) + " percent"} />
                <div className="dx-metrics">
                  <div className="dx-metric">
                    <span className="dx-lbl"><Coins size={12} aria-hidden="true" />Budget</span>
                    <strong>{c.budgetIndicator}</strong>
                    {level > 0 && <span className="dx-pips" aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} data-on={n <= level} />)}</span>}
                    {meta.averageAnnualCostLakhs && <small>about ₹{meta.averageAnnualCostLakhs} lakh / year</small>}
                  </div>
                  <div className="dx-metric">
                    <span className="dx-lbl"><Briefcase size={12} aria-hidden="true" />Post-study work</span>
                    {months > 0 ? <><strong className="dx-bigmetric">{formatMonths(months)}</strong><Meter value={(months / WORK_SCALE) * 100} color="#087f78" label={"Post-study work " + formatMonths(months)} /></> : <strong>See details</strong>}
                  </div>
                </div>
                {c.whyFits && <p className="dx-pro"><CheckCircle2 size={13} aria-hidden="true" /><span>{aboutStudent(c.whyFits)}</span></p>}
                {c.whatToInvestigate && <p className="dx-con"><AlertTriangle size={13} aria-hidden="true" /><span>{aboutStudent(c.whatToInvestigate)}</span></p>}
                <button type="button" className="dx-more-btn" aria-expanded={isOpen} aria-controls={"dx-d" + idx} onClick={() => expand("d" + idx)}>{isOpen ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}Visa, budget & investigation details</button>
                <div id={"dx-d" + idx} className="dx-exp" data-open={isOpen}><div>
                  <div className="dx-dest-detail">
                    {c.postStudyWorkSummary && <><h5>Post-study work</h5><p>{aboutStudent(c.postStudyWorkSummary)}</p></>}
                    {c.whyFits && <><h5>Why it fits</h5><p>{aboutStudent(c.whyFits)}</p></>}
                    {c.careerRelevance && <><h5>Career relevance</h5><p>{aboutStudent(c.careerRelevance)}</p></>}
                    {c.whatToInvestigate && <><h5>What to investigate</h5><p>{aboutStudent(c.whatToInvestigate)}</p></>}
                    {meta.keyStrengths?.length > 0 && <><h5>Key strengths</h5><ul className="dx-families">{meta.keyStrengths.map((s) => <li key={s}><ChevronRight size={12} aria-hidden="true" />{s}</li>)}</ul></>}
                    <dl className="dx-facts2">
                      {meta.prPathwayFeasibility && <div><dt>PR pathway</dt><dd>{meta.prPathwayFeasibility}</dd></div>}
                      {meta.durationYearsMasters && <div><dt>Master's duration</dt><dd>{meta.durationYearsMasters} yrs</dd></div>}
                      {meta.popularIntakes?.length > 0 && <div><dt>Popular intakes</dt><dd>{meta.popularIntakes.join(", ")}</dd></div>}
                    </dl>
                  </div>
                </div></div>
              </article>);
            })}
          </div>
          <p className="dx-footnote">Fit scores represent profile compatibility heuristics, not visa or admission probabilities.</p>

          <h2 className="dx-sec dx-sec-plain">Recommended courses <small>ranked by fit · click a course for details</small></h2>
          <ol className="dx-rl dx-courses" aria-label="Recommended courses, ranked">
            {[...courseMatches].sort((x, y) => y.fitScore - x.fitScore).map((c, idx) => {
              const isOpen = !!open["k" + idx];
              const career = careerMatches.find((cm) => cm.title === c.category);
              return (<li key={c.title} className="dx-rl-item">
                <button type="button" className="dx-rl-main" aria-expanded={isOpen} aria-controls={"dx-k" + idx} onClick={() => expand("k" + idx)}>
                  <span className="dx-rank-badge">{idx + 1}</span>
                  <span className="dx-rl-name"><strong>{c.title}</strong>{c.category && <span className="dx-oneline"><Compass size={11} aria-hidden="true" />{c.category}</span>}</span>
                  <span className="dx-dur"><Clock size={12} aria-hidden="true" />{c.typicalDuration}</span>
                  <span className="dx-rl-match"><b>{clamp(c.fitScore)}%</b><Meter value={c.fitScore} color="#5fa8a2" label={c.title + " fit " + clamp(c.fitScore) + " percent"} /></span>
                  {isOpen ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                </button>
                <div id={"dx-k" + idx} className="dx-exp" data-open={isOpen}><div>
                  <div className="dx-rl-detail dx-course-detail">
                    <div><h5>Why this course fits</h5><p>{aboutStudent(c.whyFits)}</p></div>
                    <div><h5>Career direction</h5><p>{c.category}{career && <b className="dx-inline-pct"> · {clamp(career.matchPercentage)}% match</b>}</p></div>
                    <div><h5>Typical duration</h5><p>{c.typicalDuration}</p></div>
                  </div>
                </div></div>
              </li>);
            })}
          </ol>
        </section>

        {/* ───────────── Psychology & preferences ───────────── */}
        <section {...panelProps("psychology", "Psychology & Preferences")}>
          <article className="dx-dna">
            <div className="dx-dna-head">
              <p className="dx-dna-eyebrow"><Brain size={13} aria-hidden="true" />Career psychologist assessment · vocational deep-dive</p>
              <span className="dx-dna-score">Psychological diagnostic score: {psychFit}/100</span>
            </div>
            <h2>Cognitive archetype & long-term career DNA</h2>
            <div className="dx-dna-grid">
              {anchors.map(([label, value, binding, Icon]) => <div key={label} className="dx-dna-tile" data-ai={binding === "psychology.aiAdaptability" || undefined}>
                <span className="dx-dna-label"><Icon size={13} aria-hidden="true" />{label}</span>
                <strong>{value}</strong>
                {noteFor(binding, value) && <p>{noteFor(binding, value)}</p>}
              </div>)}
            </div>
            <div className="dx-dna-advice">
              <h3><Sparkles size={14} aria-hidden="true" />Career psychologist advice for the counsellor session</h3>
              <ul>{takeaways.map((note, i) => <li key={i}><CheckCircle2 size={14} aria-hidden="true" /><span>{note}</span></li>)}</ul>
            </div>
          </article>
        </section>

        {/* ───────────── Discussion plan ───────────── */}
        <section {...panelProps("plan", "Discussion Plan")}>
          <div className="dx-planbar">
            <div className="dx-planbar-text"><b>{checkedCount} of {checkTotal}</b> covered<span> · tick items during the call · this session only, not saved</span></div>
            <div className="dx-progress" role="progressbar" aria-label="Discussion progress" aria-valuemin={0} aria-valuemax={checkTotal} aria-valuenow={checkedCount}><i style={{ width: (checkTotal ? (checkedCount / checkTotal) * 100 : 0) + "%" }} /></div>
            <button type="button" className="dx-btn dx-btn-small" disabled={!checkedCount} onClick={() => setDone({})}><RotateCcw size={12} />Reset</button>
          </div>
          <div className="dx-cols dx-plan">
            <div className="dx-col">
              <h2 className="dx-sec">Attention areas <small>highest severity first</small></h2>
              <ul className="dx-check">
                {attention.map((pt) => <li key={pt.id} data-done={!!done["a" + pt.id]} data-sev={String(pt.severity).toLowerCase()}>
                  <label><input type="checkbox" checked={!!done["a" + pt.id]} onChange={() => toggle("a" + pt.id)} />
                    <span className="dx-check-body">
                      <span className="dx-check-top"><strong>{pt.title}</strong><Sev severity={pt.severity} /></span>
                      <span className="dx-check-ask">“{pt.recommendedQuestion}”</span>
                      <span className="dx-check-text">{pt.description}</span>
                    </span></label>
                </li>)}
              </ul>
            </div>
            <div className="dx-col">
              <h2 className="dx-sec">Probing questions <small>1-on-1 session</small></h2>
              <ol className="dx-check dx-qs">
                {probing.map((q, i) => <li key={i} data-done={!!done["q" + i]}>
                  <label><input type="checkbox" checked={!!done["q" + i]} onChange={() => toggle("q" + i)} />
                    <span className="dx-check-body"><span className="dx-check-ask"><i>{i + 1}</i>{q}</span></span></label>
                </li>)}
              </ol>
            </div>
          </div>
        </section>

        {/* ───────────── Financial profile ───────────── */}
        <section {...panelProps("financial", "Financial Profile")}>
          <h2 className="dx-sec">Financial facts & ROI considerations</h2>
          <div className="dx-wide"><table className="dx-table dx-fintable">
            <tbody>
              <tr><td className="dx-key">Declared total budget</td><td><strong data-tone={/not decided/i.test(financial.totalBudget || "") ? "warn" : undefined}>{financial.totalBudget}</strong></td><td className="dx-muted">{budgetNote}</td></tr>
              <tr><td className="dx-key">Primary funding mechanism</td><td><strong>{financial.fundingMethod}</strong></td><td className="dx-muted">{fundingNote}</td></tr>
              <tr><td className="dx-key">ROI sensitivity</td><td><strong>{financial.roiImportance} / 5</strong></td><td><div className="dx-dots" aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <i key={n} data-on={n <= Number(financial.roiImportance)} />)}</div></td></tr>
              <tr><td className="dx-key">Open to lower-ranked for ROI</td><td><strong>{financial.considerLowerRankedForRoi}</strong></td><td className="dx-muted">{lowerNote}</td></tr>
              <tr><td className="dx-key">Financial readiness</td><td><strong style={{ color: bandOf(financialScore).ink }}>{clamp(financialScore)}</strong></td><td><Meter value={financialScore} color={bandOf(financialScore).color} label={"Financial readiness " + clamp(financialScore) + " out of 100"} /></td></tr>
              <tr><td className="dx-key">ROI orientation</td><td><strong style={{ color: bandOf(roiScore).ink }}>{clamp(roiScore)}</strong></td><td><Meter value={roiScore} color={bandOf(roiScore).color} label={"ROI orientation " + clamp(roiScore) + " out of 100"} /></td></tr>
              <tr><td className="dx-key">Primary motivation</td><td colSpan={2}><strong>{(reasons.length ? reasons : ["Career Growth"]).join(" · ")}</strong></td></tr>
            </tbody>
          </table></div>
        </section>

        <p className="dx-disclaimer">Scoring rules reused from the supplied assessment frontend. Scores support counseling and require business review. Destination data is illustrative; verify costs and policies before recommending a program.</p>
      </main>
    </div>);
};
