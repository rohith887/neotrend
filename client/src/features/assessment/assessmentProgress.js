import { QUESTION_FIELDS } from '../../shared/assessment/assessmentQuestions.js';

export const ASSESSMENT_SECTIONS = [
  { id: 'profile', title: 'Your background', tabTitle: 'Background', description: 'Profile and academic foundation', start: 0, end: 2 },
  { id: 'career', title: 'Career & interests', tabTitle: 'Career', description: 'Your goals and working style', start: 2, end: 12 },
  { id: 'preferences', title: 'Study preferences', tabTitle: 'Preferences', description: 'Courses, universities and destinations', start: 12, end: 20 },
  { id: 'finance', title: 'Budget & funding', tabTitle: 'Budget', description: 'Your financial plans and priorities', start: 20, end: 24 },
  { id: 'readiness', title: 'Life abroad', tabTitle: 'Life', description: 'Independence, culture and readiness', start: 24, end: 29 },
  { id: 'motivation', title: 'Your next chapter', tabTitle: 'Goals', description: 'Flexibility, motivation and decisions', start: 29, end: 34 },
];

const readable = value => value === '' || value == null ? 'Not provided' : String(value);
export const answerEntries = (question, answers) => {
  if (question.id === 'q_student_info') return Object.entries({ fullName: 'Full name', email: 'Email', mobile: 'Mobile', city: 'City',
    age: 'Age', currentEducation: 'Current education', targetDegree: 'Degree level', intendedIntake: 'Intake' })
    .map(([key, label]) => ({ label, value: readable(answers.studentInfo?.[key]) }));
  if (question.id === 'q_academic_scores') {
    const fields = { tenthPercentage: '10th percentage', twelfthPercentage: '12th percentage',
      ...(["Master's", 'MBA', 'PhD'].includes(answers.studentInfo?.targetDegree) ? { bachelorsDegree: "Bachelor's degree", bachelorsMajor: 'Specialization', bachelorsPercentageOrCGPA: 'University percentage equivalent' } : {}),
      backlogs: 'Backlogs', gapYears: 'Gap years', workExperienceYears: 'Work experience', englishTestStatus: 'English test status',
      ...(answers.academic?.englishTestStatus === 'Completed' ? { englishTestScore: 'English test score' } : {}) };
    return Object.entries(fields).map(([key, label]) => ({ label, value: readable(answers.academic?.[key]) }));
  }
  if (question.id === 'q_flexibility_switches') return FLEXIBILITY_FIELDS.map((field, index) => ({
    label: ['Alternative universities', 'Related courses', 'Another study destination'][index], value: readable(answers.flexibility?.[field]),
  }));
  const [group, field] = (QUESTION_FIELDS[question.id] || '').split('.');
  const value = answers[group]?.[field];
  if (question.type === 'rating-scale') return [{ label: 'Your rating', value: value ? `${value} of 5` : 'Not answered' }];
  const label = selected => question.options?.find(option => String(option.id) === String(selected))?.label || readable(selected);
  return [{ label: '', value: Array.isArray(value) ? value.length ? value.map(label).join(' · ') : 'Not answered' : value === '' || value == null ? 'Not answered' : label(value) }];
};

export const FLEXIBILITY_FIELDS = ['considerAlternativeUniversities', 'considerDifferentCourseInSameArea', 'considerDifferentCountryForCareer'];
export const normalizeLegacyAnswers = answers => ({ ...answers, flexibility: { ...answers.flexibility,
  ...Object.fromEntries(FLEXIBILITY_FIELDS.map(field => [field, answers.flexibility?.[field] === 'Maybe' ? 'No' : answers.flexibility?.[field] || ''])) } });
// Single source for the contact checks, used by questionIssue and the profile card.
export const isValidEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
export const isValidMobile = value => String(value || '').replace(/\D/g, '').length >= 7;
const percentage = value => typeof value === 'string' && /^\d+(\.\d+)?\s*%?$/.test(value.trim()) && parseFloat(value) >= 0 && parseFloat(value) <= 100;

// Readiness for the form, not a score. The server still validates all responses.
export const questionIssue = (question, answers, { allowEmptyFlexibility = false } = {}) => {
  if (question.id === 'q_student_info') {
    const s = answers.studentInfo;
    if (!s.fullName?.trim() || !s.city?.trim() || !s.targetDegree || !s.intendedIntake) return 'Complete your name, city, degree level, and intake.';
    if (!isValidEmail(s.email) || !isValidMobile(s.mobile)) return 'Enter a valid email address and mobile number.';
    return '';
  }
  if (question.id === 'q_academic_scores') {
    const a = answers.academic;
    if (!percentage(a.tenthPercentage) || !percentage(a.twelfthPercentage)) return 'Enter your 10th and 12th percentages from 0 to 100.';
    if (["Master's", 'MBA', 'PhD'].includes(answers.studentInfo.targetDegree) && (!a.bachelorsMajor?.trim() || !percentage(a.bachelorsPercentageOrCGPA))) return "Enter your Bachelor's specialization and university percentage equivalent.";
    if (!['0', '1-2', '3-5', '6+'].includes(a.backlogs) || !['0', '1', '2', '3+'].includes(a.gapYears) ||
      !['None', '<1 year', '1-2 years', '3-5 years', '5+ years'].includes(a.workExperienceYears) ||
      !['Completed', 'Booked / In Progress', 'Planning to Take', 'Waived / English Medium'].includes(a.englishTestStatus)) return 'Complete backlogs, gap years, work experience, and English test status.';
    if (a.englishTestStatus === 'Completed' && !a.englishTestScore?.trim()) return 'Enter your completed English test score.';
    return '';
  }
  if (question.id === 'q_flexibility_switches') {
    return FLEXIBILITY_FIELDS.every(field => ['Yes', 'No'].includes(answers.flexibility?.[field]) || allowEmptyFlexibility && !answers.flexibility?.[field]) ? '' : 'Choose the options you are open to, or continue with none selected.';
  }
  const [section, field] = (QUESTION_FIELDS[question.id] || '').split('.');
  const value = answers[section]?.[field];
  if (question.type === 'rating-scale') return Number.isInteger(value) && value >= 1 && value <= 5 ? '' : 'Please select a rating from 1 to 5.';
  if (question.options) {
    const selected = Array.isArray(value) ? value : value === '' || value == null ? [] : [String(value)];
    if (!selected.length) return question.type === 'multi-choice' ? 'Please select at least one option.' : 'Please select an option.';
    if (question.maxSelections && selected.length > question.maxSelections) return `Select up to ${question.maxSelections} options.`;
    if (selected.some(item => !question.options.some(option => String(option.id) === item))) return 'Review your selected options.';
  }
  return '';
};
