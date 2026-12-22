const ApiError = require('../utils/ApiError');

const definition = () => import('../../../client/src/shared/assessment/assessmentQuestions.js');
const engine = () => import('../../../client/src/shared/assessment/scoringEngine.js');

// Copy known fields only. Client-supplied results, metadata, and prototype keys are discarded.
const normalizeAnswers = async (input, complete = false) => {
  const { createBlankAssessment, ASSESSMENT_QUESTIONS, QUESTION_FIELDS } = await definition();
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ApiError(422, 'Answers must be an object');
  const answers = createBlankAssessment();
  for (const [section, fields] of Object.entries(answers)) {
    for (const [key, blank] of Object.entries(fields)) {
      const value = input[section]?.[key];
      if (value === undefined) continue;
      if (Array.isArray(blank)) {
        if (!Array.isArray(value) || value.length > 30 || value.some(v => typeof v !== 'string' || v.length > 200)) {
          throw new ApiError(422, `Invalid ${section}.${key}`);
        }
        answers[section][key] = [...new Set(value)];
      } else if (typeof blank === 'number') {
        if (!Number.isInteger(value) || value < 0 || value > 5) throw new ApiError(422, `Invalid ${section}.${key}`);
        answers[section][key] = value;
      } else {
        if (typeof value !== 'string' || value.length > 500) throw new ApiError(422, `Invalid ${section}.${key}`);
        answers[section][key] = value.trim();
      }
    }
  }
  for (const question of ASSESSMENT_QUESTIONS) {
    const binding = QUESTION_FIELDS[question.id];
    if (!binding) continue; // Compound forms and three flexibility switches handled below.
    const [section, key] = binding.split('.');
    const value = answers[section][key];
    if (question.type === 'rating-scale') {
      if (complete && (value < 1 || value > 5)) throw new ApiError(422, `Please answer: ${question.title}`);
    } else if (question.options) {
      const selected = Array.isArray(value) ? value : value === '' || value === 0 ? [] : [String(value)];
      const allowed = question.options.map(o => String(o.id));
      if (selected.some(v => !allowed.includes(v)) || (question.maxSelections && selected.length > question.maxSelections)) {
        throw new ApiError(422, `Invalid choices: ${question.title}`);
      }
      if (complete && !selected.length) throw new ApiError(422, `Please answer: ${question.title}`);
    }
  }
  for (const field of ['considerAlternativeUniversities', 'considerDifferentCourseInSameArea', 'considerDifferentCountryForCareer']) {
    // The reused form previously sent Maybe for an unchecked checkbox. It
    // meant unselected (and earned no Yes bonus), so preserve that meaning for
    // existing drafts while storing the canonical Yes/No representation.
    if (answers.flexibility[field] === 'Maybe') answers.flexibility[field] = 'No';
    if (!['', 'Yes', 'No'].includes(answers.flexibility[field])) throw new ApiError(422, 'Invalid flexibility choice');
    if (complete && !answers.flexibility[field]) answers.flexibility[field] = 'No';
  }
  // These fields represent aliases of Q26 and Q27, not extra questions.
  answers.internationalReadiness.cookingAndHousehold = answers.internationalReadiness.managingFinances;
  answers.internationalReadiness.crossCulturalCommunication = answers.internationalReadiness.adaptingToCulture;
  if (complete) {
    const s = answers.studentInfo;
    for (const field of ['fullName', 'email', 'mobile', 'city', 'targetDegree', 'intendedIntake']) {
      if (!s[field]) throw new ApiError(422, `Please complete student information: ${field}`);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email) || s.mobile.replace(/\D/g, '').length < 7) {
      throw new ApiError(422, 'Please provide a valid email and mobile');
    }
    if (!["Master's", "Bachelor's", 'MBA', 'PhD', 'Diploma', 'Other'].includes(s.targetDegree)) throw new ApiError(422, 'Invalid degree level');
    const academic = answers.academic;
    const percentage = value => /^\d+(\.\d+)?\s*%?$/.test(value) && parseFloat(value) >= 0 && parseFloat(value) <= 100;
    for (const field of ['tenthPercentage', 'twelfthPercentage']) {
      if (!percentage(academic[field])) throw new ApiError(422, `Enter a percentage from 0 to 100 for ${field}`);
    }
    if (["Master's", 'MBA', 'PhD'].includes(s.targetDegree) && (!academic.bachelorsMajor || !percentage(academic.bachelorsPercentageOrCGPA))) {
      throw new ApiError(422, 'Enter your bachelor specialization and university percentage equivalent (not raw CGPA)');
    }
    for (const [field, values] of Object.entries({
      backlogs: ['0', '1-2', '3-5', '6+'], gapYears: ['0', '1', '2', '3+'],
      workExperienceYears: ['None', '<1 year', '1-2 years', '3-5 years', '5+ years'],
      englishTestStatus: ['Completed', 'Booked / In Progress', 'Planning to Take', 'Waived / English Medium'],
    })) {
      if (!values.includes(academic[field])) throw new ApiError(422, `Please complete academic information: ${field}`);
    }
    if (academic.englishTestStatus === 'Completed' && !academic.englishTestScore) throw new ApiError(422, 'Enter your completed English test score');
  }
  return answers;
};

const calculate = async answers => {
  const { calculateAssessmentResult } = await engine();
  return calculateAssessmentResult(answers);
};

module.exports = { definition, normalizeAnswers, calculate };
