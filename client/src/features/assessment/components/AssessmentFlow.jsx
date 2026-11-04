import React, { useState, useEffect, useRef } from "react";
import { ASSESSMENT_QUESTIONS, QUESTION_FIELDS } from "../../../../../shared/assessment/assessmentQuestions.js";
import { ASSESSMENT_SECTIONS, FLEXIBILITY_FIELDS, normalizeLegacyAnswers, questionIssue } from '../assessmentProgress.js';
import AssessmentReview from './AssessmentReview.jsx';
import { Drawer } from '@mui/material';
import { ArrowLeft, ArrowRight, CheckCircle2, HelpCircle, XCircle, Flag, Grid2X2, X, Check } from 'lucide-react';

export const AssessmentFlow = ({ initialData, onComplete, onSaveProgress, onCancel, onSaveNow, initialStep = 0, initialReviewFlags = [], submitError = '', disabled = false }) => {
    const [currentStepIndex, setCurrentStepIndex] = useState(Math.min(ASSESSMENT_QUESTIONS.length - 1, Math.max(0, initialStep || 0)));
    const [assessmentState, setAssessmentState] = useState(() => normalizeLegacyAnswers(initialData));
    const [formError, setFormError] = useState(null);
    const [reviewing, setReviewing] = useState(false);
    const [editingFromReview, setEditingFromReview] = useState(false);
    const headingRef = useRef(null);
    const scrollRef = useRef(null);
    const sectionNavRef = useRef(null);
    const [reviewFlags, setReviewFlags] = useState(initialReviewFlags || []);
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [navigating, setNavigating] = useState(false);
    const totalSteps = ASSESSMENT_QUESTIONS.length;
    const currentQuestion = ASSESSMENT_QUESTIONS[currentStepIndex];
    // Save navigation metadata with the existing serialized draft
    useEffect(() => {
        onSaveProgress(assessmentState, currentStepIndex, reviewFlags);
    }, [assessmentState, currentStepIndex, reviewFlags, onSaveProgress]);
    // Scroll to top on step change
    useEffect(() => {
        headingRef.current?.focus({ preventScroll: true });
        scrollRef.current?.scrollTo({ top: 0, behavior: 'instant' });
        sectionNavRef.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [currentStepIndex, reviewing]);
    // Helpers to update nested state
    const updateStudentInfo = (fields) => {
        setAssessmentState((prev) => ({
            ...prev,
            studentInfo: { ...prev.studentInfo, ...fields }
        }));
    };
    const updateAcademic = (fields) => {
        setAssessmentState((prev) => ({
            ...prev,
            academic: { ...prev.academic, ...fields }
        }));
    };
    const validateCurrentStep = () => {
        const issue = questionIssue(currentQuestion, assessmentState, { allowEmptyFlexibility: true });
        setFormError(issue || null);
        return !issue;
    };
    const handleNext = async (returnToReview = false) => {
        if (navigating || disabled || !validateCurrentStep()) return;
        let nextAnswers = assessmentState;
        if (currentQuestion.id === 'q_flexibility_switches') {
            nextAnswers = { ...assessmentState, flexibility: { ...assessmentState.flexibility,
                ...Object.fromEntries(FLEXIBILITY_FIELDS.map(field => [field, assessmentState.flexibility[field] === 'Yes' ? 'Yes' : 'No'])) } };
            setAssessmentState(nextAnswers);
        }
        const openReview = currentStepIndex === totalSteps - 1 || returnToReview === true;
        if (openReview && !returnToReview) {
            const missing = ASSESSMENT_QUESTIONS.findIndex(question => questionIssue(question, nextAnswers));
            if (missing !== -1) {
                setCurrentStepIndex(missing);
                setFormError('Please review question ' + (missing + 1) + ': ' + questionIssue(ASSESSMENT_QUESTIONS[missing], nextAnswers));
                return;
            }
        }
        setNavigating(true);
        try {
            onSaveProgress(nextAnswers, currentStepIndex, reviewFlags);
            if (!await onSaveNow()) return;
            if (openReview) { setReviewing(true); setEditingFromReview(false); }
            else setCurrentStepIndex(previous => previous + 1);
        } finally { setNavigating(false); }
    };
    const handleBack = () => {
        setFormError(null);
        if (currentStepIndex > 0) {
            setCurrentStepIndex((prev) => prev - 1);
        }
        else {
            onCancel();
        }
    };
    // Render question inputs based on type
    const renderQuestionBody = () => {
        const q = currentQuestion;
        // COMPOUND 1: STUDENT INFO
        if (q.type === "compound-student-info") {
            const s = assessmentState.studentInfo;
            return (<div className="space-y-4 text-left">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="assessment-field-full-name" className="block text-xs font-bold text-slate-700 mb-1.5">
                Full Name *
              </label>
              <input id="assessment-field-full-name" type="text" value={s.fullName} onChange={(e) => updateStudentInfo({ fullName: e.target.value })} placeholder="e.g. Rohan Sharma" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition"/>
            </div>

            <div>
              <label htmlFor="assessment-field-email-address" className="block text-xs font-bold text-slate-700 mb-1.5">
                Email Address *
              </label>
              <input id="assessment-field-email-address" type="email" value={s.email} onChange={(e) => updateStudentInfo({ email: e.target.value })} placeholder="rohan@example.com" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition"/>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="assessment-field-mobile-number" className="block text-xs font-bold text-slate-700 mb-1.5">
                Mobile Number *
              </label>
              <input id="assessment-field-mobile-number" type="tel" value={s.mobile} onChange={(e) => updateStudentInfo({ mobile: e.target.value })} placeholder="+91 98765 43210" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition"/>
            </div>

            <div>
              <label htmlFor="assessment-field-current-city" className="block text-xs font-bold text-slate-700 mb-1.5">
                Current City *
              </label>
              <input id="assessment-field-current-city" type="text" value={s.city} onChange={(e) => updateStudentInfo({ city: e.target.value })} placeholder="e.g. Pune, Mumbai, Hyderabad" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition"/>
            </div>

            <div>
              <label htmlFor="assessment-field-age" className="block text-xs font-bold text-slate-700 mb-1.5">
                Age
              </label>
              <input id="assessment-field-age" type="number" value={s.age} onChange={(e) => updateStudentInfo({ age: e.target.value })} placeholder="e.g. 22" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition"/>
            </div>
          </div>

          <div className="pt-2">
            <label className="block text-xs font-bold text-slate-700 mb-2">
              Target International Degree *
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {["Master's", "Bachelor's", "MBA", "PhD", "Diploma", "Other"].map((deg) => (<button type="button" key={deg} onClick={() => updateStudentInfo({ targetDegree: deg })} className={`px-4 py-3 rounded-xl text-xs sm:text-sm font-semibold border text-left flex items-center justify-between transition-all ${s.targetDegree === deg
                        ? "bg-indigo-50 border-indigo-600 text-indigo-700 shadow-sm ring-2 ring-indigo-100"
                        : "bg-white border-slate-200 text-slate-700 hover:border-indigo-300 hover:bg-slate-50"}`}>
                  <span>{deg}</span>
                  {s.targetDegree === deg && <CheckCircle2 className="w-4 h-4 text-indigo-600"/>}
                </button>))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label htmlFor="assessment-field-current-highest-education-level" className="block text-xs font-bold text-slate-700 mb-1.5">
                Current / Highest Education Level
              </label>
              <input id="assessment-field-current-highest-education-level" type="text" value={s.currentEducation} onChange={(e) => updateStudentInfo({ currentEducation: e.target.value })} placeholder="e.g. Final Year B.E. / B.Com / Working Professional" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition"/>
            </div>

            <div>
              <label htmlFor="assessment-field-intended-intake" className="block text-xs font-bold text-slate-700 mb-1.5">
                Intended Intake
              </label>
              <select id="assessment-field-intended-intake" value={s.intendedIntake} onChange={(e) => updateStudentInfo({ intendedIntake: e.target.value })} className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm focus:outline-none focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition">
                <option value="">Select an option</option>
                <option value="">Select intake</option>
                {[new Date().getFullYear(), new Date().getFullYear() + 1, new Date().getFullYear() + 2].flatMap(year =>
                    ["Spring", "Fall"].map(season => <option key={`${season} ${year}`} value={`${season} ${year}`}>{season} {year}</option>))}
                <option value="Exploring for Future">Exploring for Future</option>
              </select>
            </div>
          </div>
        </div>);
        }
        // COMPOUND 2: ACADEMIC PROFILE (CONDITIONAL)
        if (q.type === "compound-academic") {
            const a = assessmentState.academic;
            const targetDegree = assessmentState.studentInfo.targetDegree;
            const isPostGrad = targetDegree === "Master's" || targetDegree === "MBA" || targetDegree === "PhD";
            return (<div className="space-y-4 text-left">
          {/* Secondary School Foundations */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="assessment-field-10th-board-percentage" className="block text-xs font-bold text-slate-700 mb-1.5">
                10th Board Percentage *
              </label>
              <input id="assessment-field-10th-board-percentage" type="text" value={a.tenthPercentage} onChange={(e) => updateAcademic({ tenthPercentage: e.target.value })} placeholder="e.g. 88% (convert CGPA to a percentage)" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition"/>
            </div>

            <div>
              <label htmlFor="assessment-field-12th-board-percentage" className="block text-xs font-bold text-slate-700 mb-1.5">
                12th Board Percentage *
              </label>
              <input id="assessment-field-12th-board-percentage" type="text" value={a.twelfthPercentage} onChange={(e) => updateAcademic({ twelfthPercentage: e.target.value })} placeholder="e.g. 82%" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition"/>
            </div>
          </div>

          {/* Conditional Undergrad details for Master's/MBA/PhD */}
          {isPostGrad && (<div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="text-xs font-bold text-indigo-600 uppercase tracking-wider">
                Undergraduate Degree Details
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="assessment-field-degree-name" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Degree Name
                  </label>
                  <input id="assessment-field-degree-name" type="text" value={a.bachelorsDegree || ""} onChange={(e) => updateAcademic({ bachelorsDegree: e.target.value })} placeholder="e.g. B.Tech / B.Sc / BBA" className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-200 text-slate-900 text-xs focus:outline-none focus:border-indigo-600 transition"/>
                </div>

                <div>
                  <label htmlFor="assessment-field-major-branch" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Major / Branch *
                  </label>
                  <input id="assessment-field-major-branch" type="text" value={a.bachelorsMajor || ""} onChange={(e) => updateAcademic({ bachelorsMajor: e.target.value })} placeholder="e.g. Computer Science, Finance, Mech" className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-200 text-slate-900 text-xs focus:outline-none focus:border-indigo-600 transition"/>
                </div>

                <div>
                  <label htmlFor="assessment-field-overall-percentage-university-percentage-equivalent" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Overall Percentage / University Percentage Equivalent *
                  </label>
                  <input id="assessment-field-overall-percentage-university-percentage-equivalent" type="text" value={a.bachelorsPercentageOrCGPA || ""} onChange={(e) => updateAcademic({ bachelorsPercentageOrCGPA: e.target.value })} placeholder="e.g. 76% (use your university conversion for CGPA)" className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-200 text-slate-900 text-xs focus:outline-none focus:border-indigo-600 transition"/>
                </div>
              </div>
            </div>)}

          {/* Academic Integrity: Backlogs & Gaps */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Total Backlogs / Arrears History
              </label>
              <div className="grid grid-cols-4 gap-2">
                {["0", "1-2", "3-5", "6+"].map((opt) => (<button type="button" key={opt} onClick={() => updateAcademic({ backlogs: opt })} className={`py-2.5 rounded-lg text-xs font-semibold border text-center transition ${a.backlogs === opt
                        ? "bg-indigo-600 border-indigo-600 text-white shadow-xs"
                        : "bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50"}`}>
                    {opt}
                  </button>))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Academic / Career Gap Years
              </label>
              <div className="grid grid-cols-4 gap-2">
                {["0", "1", "2", "3+"].map((opt) => (<button type="button" key={opt} onClick={() => updateAcademic({ gapYears: opt })} className={`py-2.5 rounded-lg text-xs font-semibold border text-center transition ${a.gapYears === opt
                        ? "bg-indigo-600 border-indigo-600 text-white shadow-xs"
                        : "bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50"}`}>
                    {opt === "0" ? "None" : `${opt} yr`}
                  </button>))}
              </div>
            </div>
          </div>

          {/* Practical Profile: Work Exp & English Test */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="assessment-field-total-work-experience" className="block text-xs font-bold text-slate-700 mb-1.5">
                Total Work Experience
              </label>
              <select id="assessment-field-total-work-experience" value={a.workExperienceYears} onChange={(e) => updateAcademic({ workExperienceYears: e.target.value })} className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-none focus:bg-white focus:border-indigo-600 transition">
                <option value="">Select an option</option>
                <option value="None">None (Fresh Graduate)</option>
                <option value="<1 year">&lt; 1 Year</option>
                <option value="1-2 years">1 – 2 Years</option>
                <option value="3-5 years">3 – 5 Years</option>
                <option value="5+ years">5+ Years</option>
              </select>
            </div>

            <div>
              <label htmlFor="assessment-field-english-proficiency-status-ielts-pte-toefl" className="block text-xs font-bold text-slate-700 mb-1.5">
                English Proficiency Status (IELTS / PTE / TOEFL)
              </label>
              <select id="assessment-field-english-proficiency-status-ielts-pte-toefl" value={a.englishTestStatus} onChange={(e) => updateAcademic({ englishTestStatus: e.target.value })} className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-none focus:bg-white focus:border-indigo-600 transition">
                <option value="">Select an option</option>
                <option value="Completed">Test Completed (Have Score)</option>
                <option value="Booked / In Progress">Booked / In Progress</option>
                <option value="Planning to Take">Planning to Take Soon</option>
                <option value="Waived / English Medium">Seeking Medium of Instruction Waiver</option>
              </select>
            </div>
          </div>

          {a.englishTestStatus === "Completed" && (<div>
              <label htmlFor="assessment-field-test-name-score-obtained" className="block text-xs font-bold text-slate-700 mb-1.5">
                Test Name & Score Obtained
              </label>
              <input id="assessment-field-test-name-score-obtained" type="text" value={a.englishTestScore || ""} onChange={(e) => updateAcademic({ englishTestScore: e.target.value })} placeholder="e.g. IELTS 7.5 (L:8, R:7.5, W:7, S:7) or PTE 72" className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 text-xs focus:outline-none focus:bg-white focus:border-indigo-600 transition"/>
            </div>)}
        </div>);
        }
        // SINGLE CHOICE
        if (q.type === "single-choice" && q.options) {
            let currentVal = "";
            if (q.id === "q_cognitive_style") {
                currentVal = assessmentState.psychology?.cognitiveStyle || "";
            }
            else if (q.id === "q_work_environment_pressure") {
                currentVal = assessmentState.psychology?.workEnvironment || "";
            }
            else if (q.id === "q_career_anchor") {
                currentVal = assessmentState.psychology?.careerAnchor || "";
            }
            else if (q.id === "q_career_clarity_level") {
                currentVal = assessmentState.careerClarity.clarityLevel?.toString() || "";
            }
            else if (q.id === "q_long_term_vision_10yr") {
                currentVal = assessmentState.psychology?.longTermVision || "";
            }
            else if (q.id === "q_career_risk_tolerance") {
                currentVal = assessmentState.psychology?.riskTolerance || "";
            }
            else if (q.id === "q_team_dynamics_role") {
                currentVal = assessmentState.psychology?.teamRole || "";
            }
            else if (q.id === "q_ai_and_tech_disruption") {
                currentVal = assessmentState.psychology?.aiAdaptability || "";
            }
            else if (q.id === "q_programme_type") {
                currentVal = assessmentState.coursePreference.programmeType;
            }
            else if (q.id === "q_geographic_plan_settlement") {
                currentVal = assessmentState.psychology?.geographicPlan || "";
            }
            else if (q.id === "q_total_budget") {
                currentVal = assessmentState.financial.totalBudget;
            }
            else if (q.id === "q_funding_method") {
                currentVal = assessmentState.financial.fundingMethod;
            }
            else if (q.id === "q_lower_ranked_for_roi") {
                currentVal = assessmentState.financial.considerLowerRankedForRoi;
            }
            else if (q.id === "q_outside_major_city") {
                currentVal = assessmentState.internationalReadiness.studyOutsideMajorCity;
            }
            else if (q.id === "q_career_values_intrinsic") {
                currentVal = assessmentState.psychology?.careerValuesIntrinsic || "";
            }
            else if (q.id === "q_decision_maker_and_success") {
                currentVal = assessmentState.motivation.primaryDecisionMaker;
            }
            const handleSelect = (optionId) => {
                if (q.id === "q_cognitive_style") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        psychology: {
                            ...prev.psychology,
                            cognitiveStyle: optionId
                        }
                    }));
                }
                else if (q.id === "q_work_environment_pressure") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        psychology: {
                            ...prev.psychology,
                            workEnvironment: optionId
                        }
                    }));
                }
                else if (q.id === "q_career_anchor") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        psychology: {
                            ...prev.psychology,
                            careerAnchor: optionId
                        }
                    }));
                }
                else if (q.id === "q_career_clarity_level") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        careerClarity: {
                            ...prev.careerClarity,
                            clarityLevel: parseInt(optionId)
                        }
                    }));
                }
                else if (q.id === "q_long_term_vision_10yr") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        psychology: {
                            ...prev.psychology,
                            longTermVision: optionId
                        }
                    }));
                }
                else if (q.id === "q_career_risk_tolerance") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        psychology: {
                            ...prev.psychology,
                            riskTolerance: optionId
                        }
                    }));
                }
                else if (q.id === "q_team_dynamics_role") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        psychology: {
                            ...prev.psychology,
                            teamRole: optionId
                        }
                    }));
                }
                else if (q.id === "q_ai_and_tech_disruption") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        psychology: {
                            ...prev.psychology,
                            aiAdaptability: optionId
                        }
                    }));
                }
                else if (q.id === "q_programme_type") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        coursePreference: {
                            ...prev.coursePreference,
                            programmeType: optionId
                        }
                    }));
                }
                else if (q.id === "q_geographic_plan_settlement") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        psychology: {
                            ...prev.psychology,
                            geographicPlan: optionId
                        }
                    }));
                }
                else if (q.id === "q_total_budget") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, totalBudget: optionId }
                    }));
                }
                else if (q.id === "q_funding_method") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        financial: { ...prev.financial, fundingMethod: optionId }
                    }));
                }
                else if (q.id === "q_lower_ranked_for_roi") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        financial: {
                            ...prev.financial,
                            considerLowerRankedForRoi: optionId
                        }
                    }));
                }
                else if (q.id === "q_outside_major_city") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        internationalReadiness: {
                            ...prev.internationalReadiness,
                            studyOutsideMajorCity: optionId
                        }
                    }));
                }
                else if (q.id === "q_career_values_intrinsic") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        psychology: {
                            ...prev.psychology,
                            careerValuesIntrinsic: optionId
                        }
                    }));
                }
                else if (q.id === "q_decision_maker_and_success") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        motivation: {
                            ...prev.motivation,
                            primaryDecisionMaker: optionId
                        }
                    }));
                }
            };
            return (<div className="assessment-choice-grid grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-left" role="radiogroup" aria-label={q.title} onKeyDown={event => {
            const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
            if (!keys.includes(event.key)) return;
            const choices = [...event.currentTarget.querySelectorAll('[role="radio"]')];
            const index = choices.indexOf(event.target);
            if (index < 0) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 :
                (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + choices.length) % choices.length;
            choices[next].focus(); choices[next].click();
          }}>
          {q.options.map((opt) => {
                    const isSelected = currentVal === opt.id;
                    return (<button type="button" role="radio" aria-checked={isSelected} key={opt.id} onClick={() => handleSelect(opt.id)} className={`assessment-choice p-4 rounded-2xl border cursor-pointer select-none transition-all flex items-start gap-3.5 group ${isSelected
                            ? "bg-indigo-50/80 border-indigo-600 text-slate-900 shadow-sm ring-2 ring-indigo-100"
                            : "bg-white border-slate-200 text-slate-700 hover:border-indigo-300 hover:bg-slate-50/80 shadow-xs"}`}>
                <span className="assessment-choice-control assessment-radio-control" aria-hidden="true">{isSelected && <span />}</span>
                <div className="flex-1">
                  <div className="text-sm font-bold flex items-center justify-between">
                    <span>{opt.label}</span>
                  </div>
                  {opt.sublabel && (<p className="text-xs text-slate-500 mt-1 leading-relaxed">
                      {opt.sublabel}
                    </p>)}
                </div>
              </button>);
                })}
        </div>);
        }
        // MULTI CHOICE (e.g. goals, activities, countries, priorities)
        if (q.type === "multi-choice" && q.options) {
            let selectedList = [];
            if (q.id === "q_career_primary_goals") {
                selectedList = assessmentState.careerClarity.primaryGoals;
            }
            else if (q.id === "q_enjoyed_activities") {
                selectedList = assessmentState.interests.selectedActivities;
            }
            else if (q.id === "q_destination_priorities") {
                selectedList = assessmentState.countryDiscovery.destinationPriorities;
            }
            else if (q.id === "q_considering_countries") {
                selectedList = assessmentState.countryDiscovery.consideringCountries;
            }
            else if (q.id === "q_flexibility_switches") {
                // synthesize
                selectedList = [];
                if (assessmentState.flexibility.considerAlternativeUniversities === "Yes")
                    selectedList.push("alternative_unis");
                if (assessmentState.flexibility.considerDifferentCourseInSameArea === "Yes")
                    selectedList.push("alternative_course");
                if (assessmentState.flexibility.considerDifferentCountryForCareer === "Yes")
                    selectedList.push("alternative_country");
            }
            else if (q.id === "q_student_motivation") {
                selectedList = assessmentState.motivation.reasonsForStudyingAbroad;
            }
            const toggleOption = (optionId) => {
                const isAlready = selectedList.includes(optionId);
                let updated;
                if (isAlready) {
                    updated = selectedList.filter((item) => item !== optionId);
                }
                else {
                    if (q.maxSelections && selectedList.length >= q.maxSelections) {
                        setFormError(`Select up to ${q.maxSelections} options. Deselect one before choosing another.`);
                        return;
                    }
                    else {
                        updated = [...selectedList, optionId];
                    }
                }
                setFormError(null);
                if (q.id === "q_career_primary_goals") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        careerClarity: { ...prev.careerClarity, primaryGoals: updated }
                    }));
                }
                else if (q.id === "q_enjoyed_activities") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        interests: { ...prev.interests, selectedActivities: updated }
                    }));
                }
                else if (q.id === "q_destination_priorities") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        countryDiscovery: { ...prev.countryDiscovery, destinationPriorities: updated }
                    }));
                }
                else if (q.id === "q_considering_countries") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        countryDiscovery: { ...prev.countryDiscovery, consideringCountries: updated }
                    }));
                }
                else if (q.id === "q_flexibility_switches") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        flexibility: {
                            ...prev.flexibility,
                            considerAlternativeUniversities: updated.includes("alternative_unis") ? "Yes" : "No",
                            considerDifferentCourseInSameArea: updated.includes("alternative_course") ? "Yes" : "No",
                            considerDifferentCountryForCareer: updated.includes("alternative_country") ? "Yes" : "No"
                        }
                    }));
                }
                else if (q.id === "q_student_motivation") {
                    setAssessmentState((prev) => ({
                        ...prev,
                        motivation: { ...prev.motivation, reasonsForStudyingAbroad: updated }
                    }));
                }
            };
            const maxText = q.maxSelections ? `(Select up to ${q.maxSelections})` : "";
            return (<div className="space-y-3 text-left">
          {q.maxSelections && (<div className="text-xs text-slate-500 flex items-center justify-between px-1">
              <span>{maxText}</span>
              <span className="font-mono text-indigo-600 font-bold">
                {selectedList.length} / {q.maxSelections} selected
              </span>
            </div>)}

          <div className="assessment-choice-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" role="group" aria-label={q.title}>
            {q.options.map((opt) => {
                    const isSelected = selectedList.includes(opt.id);
                    return (<button type="button" role="checkbox" aria-checked={isSelected} key={opt.id} onClick={() => toggleOption(opt.id)} className={`assessment-choice p-3.5 rounded-2xl border cursor-pointer select-none transition-all flex items-start gap-3 group ${isSelected
                            ? "bg-indigo-50/80 border-indigo-600 text-slate-900 shadow-sm ring-2 ring-indigo-100"
                            : "bg-white border-slate-200 text-slate-700 hover:border-indigo-300 hover:bg-slate-50/80 shadow-xs"}`}>
                  <span className="assessment-choice-control assessment-checkbox-control" aria-hidden="true">{isSelected && <Check size={13} />}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs sm:text-sm font-bold flex items-center justify-between gap-1">
                      <span className="truncate">{opt.label}</span>
                    </div>
                    {opt.sublabel && (<p className="text-[11px] text-slate-500 mt-0.5 leading-snug line-clamp-2">
                        {opt.sublabel}
                      </p>)}
                  </div>
                </button>);
                })}
          </div>
          {q.id === 'q_flexibility_switches' && <button type="button" className="assessment-none-option"
            aria-pressed={FLEXIBILITY_FIELDS.every(field => assessmentState.flexibility[field] === 'No')}
            onClick={() => setAssessmentState(previous => ({ ...previous, flexibility: { ...previous.flexibility,
              ...Object.fromEntries(FLEXIBILITY_FIELDS.map(field => [field, 'No'])) } }))}>
            None of these right now
          </button>}
        </div>);
        }
        // RATING SCALE (1 TO 5)
        if (q.type === "rating-scale") {
            let ratingVal = 0;
            if (q.id === "q_importance_practical") {
                ratingVal = assessmentState.coursePreference.practicalExposureImportance || 0;
            }
            else if (q.id === "q_importance_ranking") {
                ratingVal = assessmentState.coursePreference.universityRankingImportance || 0;
            }
            else if (q.id === "q_importance_employability") {
                ratingVal = assessmentState.coursePreference.employabilityImportance || 0;
            }
            else if (q.id === "q_importance_duration") {
                ratingVal = assessmentState.coursePreference.courseDurationImportance || 0;
            }
            else if (q.id === "q_roi_importance") {
                ratingVal = assessmentState.financial.roiImportance || 0;
            }
            else if (q.id === "q_independent_living") {
                ratingVal = assessmentState.internationalReadiness.independentLiving || 0;
            }
            else if (q.id === "q_finances_and_cooking") {
                ratingVal = assessmentState.internationalReadiness.managingFinances || 0;
            }
            else if (q.id === "q_culture_and_cross_communication") {
                ratingVal = assessmentState.internationalReadiness.adaptingToCulture || 0;
            }
            else if (q.id === "q_emotional_resilience") {
                ratingVal = assessmentState.internationalReadiness.emotionalResilience || 0;
            }
            else if (q.id === "q_flexibility_country_course") {
                ratingVal = assessmentState.flexibility.alternativeDestinationFlexibility || 0;
            }
            const setRating = (val) => {
                if (q.id === "q_importance_practical") {
                    setAssessmentState((p) => ({
                        ...p,
                        coursePreference: { ...p.coursePreference, practicalExposureImportance: val }
                    }));
                }
                else if (q.id === "q_importance_ranking") {
                    setAssessmentState((p) => ({
                        ...p,
                        coursePreference: { ...p.coursePreference, universityRankingImportance: val }
                    }));
                }
                else if (q.id === "q_importance_employability") {
                    setAssessmentState((p) => ({
                        ...p,
                        coursePreference: { ...p.coursePreference, employabilityImportance: val }
                    }));
                }
                else if (q.id === "q_importance_duration") {
                    setAssessmentState((p) => ({
                        ...p,
                        coursePreference: { ...p.coursePreference, courseDurationImportance: val }
                    }));
                }
                else if (q.id === "q_roi_importance") {
                    setAssessmentState((p) => ({
                        ...p,
                        financial: { ...p.financial, roiImportance: val }
                    }));
                }
                else if (q.id === "q_independent_living") {
                    setAssessmentState((p) => ({
                        ...p,
                        internationalReadiness: { ...p.internationalReadiness, independentLiving: val }
                    }));
                }
                else if (q.id === "q_finances_and_cooking") {
                    setAssessmentState((p) => ({
                        ...p,
                        internationalReadiness: {
                            ...p.internationalReadiness,
                            managingFinances: val,
                            cookingAndHousehold: val
                        }
                    }));
                }
                else if (q.id === "q_culture_and_cross_communication") {
                    setAssessmentState((p) => ({
                        ...p,
                        internationalReadiness: {
                            ...p.internationalReadiness,
                            adaptingToCulture: val,
                            crossCulturalCommunication: val
                        }
                    }));
                }
                else if (q.id === "q_emotional_resilience") {
                    setAssessmentState(p => ({ ...p, internationalReadiness: {
                        ...p.internationalReadiness, emotionalResilience: val
                    }}));
                }
                else if (q.id === "q_flexibility_country_course") {
                    setAssessmentState((p) => ({
                        ...p,
                        flexibility: { ...p.flexibility, alternativeDestinationFlexibility: val }
                    }));
                }
            };
            return (<div className="py-6 space-y-6">
          <div className="grid grid-cols-5 gap-3 max-w-xl mx-auto">
            {[1, 2, 3, 4, 5].map((num) => {
                    const isSelected = ratingVal === num;
                    return (<button type="button" aria-pressed={isSelected} key={num} onClick={() => setRating(num)} className={`assessment-rating h-20 sm:h-24 rounded-2xl border flex flex-col items-center justify-center transition-all ${isSelected
                            ? "bg-indigo-600 border-indigo-600 text-white font-bold shadow-md shadow-indigo-200 scale-105"
                            : "bg-white border-slate-200 text-slate-700 hover:border-indigo-300 hover:bg-slate-50 shadow-xs"}`}>
                  <span className="text-2xl sm:text-3xl font-extrabold">{num}</span>
                  <span className={`text-[10px] mt-1 font-normal ${isSelected ? "text-indigo-100" : "text-slate-400"}`}>
                    {num === 1 ? "Lowest" : num === 5 ? "Highest" : ""}
                  </span>
                </button>);
                })}
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 font-medium max-w-xl mx-auto px-2">
            <span>{q.scaleMinLabel || "1 - Minimal"}</span>
            <span>{q.scaleMaxLabel || "5 - Paramount"}</span>
          </div>
        </div>);
        }
        return null;
    };
    const answeredQuestions = ASSESSMENT_QUESTIONS.map(question => !questionIssue(question, assessmentState));
    const answeredCount = answeredQuestions.filter(Boolean).length;
    const progressPercent = Math.round(answeredCount / totalSteps * 100);
    const currentSectionIndex = ASSESSMENT_SECTIONS.findIndex(section => currentStepIndex >= section.start && currentStepIndex < section.end);
    const currentSection = ASSESSMENT_SECTIONS[currentSectionIndex];
    const busy = disabled || navigating;
    const goToQuestion = (index, fromReview = false) => {
        if (busy) return;
        setEditingFromReview(fromReview); setReviewing(false); setFormError(null);
        setCurrentStepIndex(index); setPaletteOpen(false);
    };
    const toggleFlag = index => setReviewFlags(previous => previous.includes(index) ? previous.filter(step => step !== index) : [...previous, index].sort((a, b) => a - b));
    const openProgressReview = async () => {
        if (busy) return;
        setNavigating(true);
        try {
            onSaveProgress(assessmentState, currentStepIndex, reviewFlags);
            if (await onSaveNow()) { setReviewing(true); setEditingFromReview(false); setPaletteOpen(false); setFormError(null); }
        } finally { setNavigating(false); }
    };
    const submitReviewedAnswers = () => {
        if (busy) return;
        const missing = answeredQuestions.findIndex(done => !done);
        if (missing !== -1) {
            goToQuestion(missing, true);
            setFormError('Please review question ' + (missing + 1) + ': ' + questionIssue(ASSESSMENT_QUESTIONS[missing], assessmentState));
            return;
        }
        onComplete(assessmentState);
    };
    const palette = <nav className="assessment-question-nav" aria-label="Question navigation">
      <div className="assessment-palette-heading"><h2>Question navigator</h2><span>{totalSteps} questions</span></div>
      <div className="assessment-nav-legend">
        <span><i data-state="answered"><Check size={10} /></i>Answered</span>
        <span><i data-state="unanswered" />Unanswered</span>
        <span><i data-state="current" />Current</span>
        <span><i data-state="flagged"><Flag size={10} /></i>For review</span>
      </div>
      {ASSESSMENT_SECTIONS.map(section => <section className="assessment-palette-section" key={section.id}>
        <h3>{section.tabTitle}<span>{answeredQuestions.slice(section.start, section.end).filter(Boolean).length}/{section.end - section.start}</span></h3>
        <div className="assessment-question-grid">
          {ASSESSMENT_QUESTIONS.slice(section.start, section.end).map((question, offset) => {
            const index = section.start + offset;
            const flagged = reviewFlags.includes(index);
            return <button type="button" key={question.id} disabled={busy}
              aria-label={'Go to question ' + (index + 1) + ': ' + question.title + ', ' + (answeredQuestions[index] ? 'answered' : 'unanswered') + (flagged ? ', marked for review' : '')}
              aria-current={!reviewing && currentStepIndex === index ? 'step' : undefined}
              data-answered={answeredQuestions[index]} data-flagged={flagged}
              onClick={() => goToQuestion(index, reviewing)}>
              {index + 1}{flagged ? <Flag size={9} aria-hidden="true" /> : answeredQuestions[index] ? <Check size={9} aria-hidden="true" /> : null}
            </button>;
          })}
        </div>
      </section>)}
      <div className="assessment-palette-note">Answers save automatically. Review flags help you revisit a question.</div>
    </nav>;
    const hint = currentQuestion.id === 'q_decision_maker_and_success'
        ? 'Your counselor will review your responses and discuss the next steps with you.'
        : currentQuestion.id === 'q_flexibility_country_course'
            ? 'It is okay to have a first choice. Tell us how open you are to other options.'
            : currentQuestion.id === 'q_flexibility_switches'
                ? 'Select only the options you are open to. You can also continue with none selected.'
                : currentQuestion.microcopy;
    return <div className="assessment-flow">
      <nav className="assessment-section-nav" ref={sectionNavRef} aria-label="Assessment sections">
        {ASSESSMENT_SECTIONS.map((section, index) => {
          const answered = answeredQuestions.slice(section.start, section.end).filter(Boolean).length;
          const next = answeredQuestions.findIndex((done, step) => !done && step >= section.start && step < section.end);
          return <button type="button" key={section.id} disabled={busy}
            aria-current={!reviewing && index === currentSectionIndex ? 'step' : undefined}
            aria-label={'Section ' + (index + 1) + ': ' + section.title + ', ' + answered + ' of ' + (section.end - section.start) + ' answered'}
            onClick={() => goToQuestion(next < 0 ? section.start : next)}>
            <strong>{section.tabTitle}</strong><span aria-hidden="true">·</span><small>{answered}/{section.end - section.start}</small>
          </button>;
        })}
      </nav>
      <div className="assessment-workspace-progress">
        <div className="assessment-step-heading"><strong>{reviewing ? 'Answer review' : 'Question ' + (currentStepIndex + 1) + ' of ' + totalSteps}</strong><span>{currentSection.tabTitle}</span></div>
        <div className="assessment-progress-counts" aria-label="Assessment progress">
          <span><b>{answeredCount}</b> answered</span><span><b>{totalSteps - answeredCount}</b> unanswered</span><span><Flag size={12} /><b>{reviewFlags.length}</b> flagged</span>
        </div>
        <div className="assessment-progress-actions">
          {!reviewing && <button type="button" className="assessment-progress-review" disabled={busy} onClick={openProgressReview}>Review progress</button>}
          <button type="button" className="assessment-palette-toggle" disabled={busy} onClick={() => setPaletteOpen(true)} aria-haspopup="dialog" aria-expanded={paletteOpen}><Grid2X2 size={15} />Questions</button>
        </div>
        <div className="assessment-progress-track" role="progressbar" aria-label="Questions answered" aria-valuemin={0} aria-valuemax={totalSteps} aria-valuenow={answeredCount}><div style={{ width: progressPercent + '%' }} /></div>
      </div>
      <div className="assessment-workspace-body">
        <aside className="assessment-palette-desktop">{palette}</aside>
        <main className="assessment-main" ref={scrollRef} aria-label={reviewing ? 'Review answers' : 'Assessment question'}>
          {reviewing ? <AssessmentReview answers={assessmentState} reviewFlags={reviewFlags}
            onEdit={index => goToQuestion(index, true)} onUnflag={toggleFlag} error={submitError} /> :
          <section className="assessment-question-card" aria-labelledby="assessment-question-title">
            <div className="assessment-question-kicker"><span className="assessment-section-label">{currentQuestion.sectionTitle}</span><span>{currentQuestion.type === 'multi-choice' ? 'Select your options' : currentQuestion.type === 'rating-scale' ? 'Choose a rating' : currentQuestion.type.startsWith('compound') ? 'Your details' : 'Choose one answer'}</span></div>
            <h2 id="assessment-question-title" tabIndex={-1} ref={headingRef}>{currentQuestion.title}</h2>
            {currentQuestion.subtitle && <p className="assessment-question-description">{currentQuestion.subtitle}</p>}
            {(formError || submitError) && <div className="assessment-form-error" role="alert"><XCircle size={16} /><span>{formError || submitError}</span></div>}
            <fieldset className="assessment-question-body" disabled={busy}>{renderQuestionBody()}</fieldset>
            {hint && <details className="assessment-question-hint"><summary><HelpCircle size={15} />About this question</summary><p>{hint}</p></details>}
          </section>}
        </main>
      </div>
      <Drawer anchor="right" open={paletteOpen && !disabled} onClose={() => setPaletteOpen(false)}
        slotProps={{ paper: { className: 'assessment-palette-drawer', role: 'dialog', 'aria-label': 'Question navigator' } }}>
        <div className="assessment-palette-drawer-close"><button type="button" onClick={() => setPaletteOpen(false)} aria-label="Close question navigator"><X size={18} /></button></div>
        {palette}
      </Drawer>
      <footer className="assessment-navigation" aria-label="Assessment actions">
        <button type="button" disabled={busy || !reviewing && currentStepIndex === 0} onClick={reviewing ? () => setReviewing(false) : handleBack} className="assessment-back"><ArrowLeft size={16} /><span>{reviewing ? 'Back to questions' : 'Back'}</span></button>
        {reviewing ? <span className="assessment-action-note">Check your answers before submitting.</span> :
          <button type="button" disabled={busy} aria-pressed={reviewFlags.includes(currentStepIndex)} className="assessment-review-flag" onClick={() => toggleFlag(currentStepIndex)}><Flag size={15} /><span>{reviewFlags.includes(currentStepIndex) ? 'Unmark review' : 'Mark for review'}</span></button>}
        <div className="assessment-next-actions">
          {!reviewing && editingFromReview && <button type="button" disabled={busy} className="assessment-back assessment-return-review" onClick={() => handleNext(true)}>Return to review</button>}
          <button type="button" disabled={busy} onClick={reviewing ? submitReviewedAnswers : () => handleNext()} className="assessment-continue"><span>{navigating ? 'Saving…' : reviewing ? 'Submit assessment' : currentStepIndex === totalSteps - 1 ? 'Review answers' : 'Save & Next'}</span><ArrowRight size={16} /></button>
        </div>
      </footer>
    </div>;
};
