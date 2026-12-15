'use strict';
// Quick, job-oriented, low-reading missions.
// BUILD: tap the chips that make a good prompt for a real job (avoid the traps).
// PICK:  choose the better prompt out of three short ones.
// d = difficulty (1-3). `good` chips are all needed; `bad` chips are traps.

const build = [
  { d: 1, job: 'Support agent', task: 'Reply to a customer whose parcel is 5 days late', good: ['Act as a support agent', 'Customer is upset, order #4521', 'Apologise, max 80 words', 'Format: short email'], bad: ['Make it funny with memes', 'Blame the courier', 'Write 3 pages', 'Act as a poet'] },
  { d: 1, job: 'HR recruiter', task: 'Write a job ad for a junior web developer', good: ['Act as an HR recruiter', 'Role: junior React dev, Pune', 'List salary range + 3 skills', 'Format: bullet points'], bad: ['Ask for 10 years experience', 'Use only emojis', 'Leave out the job title', 'Act as a chef'] },
  { d: 1, job: 'Teacher', task: 'Make a photosynthesis quiz for Class 7', good: ['Act as a science teacher', 'Students are 12 years old', '5 questions, easy words', 'Format: multiple choice'], bad: ['Use university jargon', 'Write an essay instead', 'Act as a lawyer', 'Skip the answer key'] },
  { d: 1, job: 'Social media', task: 'Instagram caption for a new eco water bottle', good: ['Act as a social media marketer', 'Audience: college students', 'Under 30 words, 3 hashtags', 'Tone: fun and green'], bad: ['Write a legal contract', 'Insult a competitor', 'Make it 500 words', 'Tone: formal like a bank'] },
  { d: 1, job: 'Travel planner', task: 'Plan a 3-day Goa trip on a budget', good: ['Act as a travel planner', '2 students, ₹15,000 total', 'Show cost per day', 'Format: day-by-day list'], bad: ['Book 5-star hotels', 'Ignore the budget', 'Plan 30 days', 'Act as a pilot'] },
  { d: 2, job: 'Sales rep', task: 'Cold email to a café owner about a billing app', good: ['Act as a sales rep', 'Café owner, busy mornings', 'Under 100 words, one clear ask', 'Format: subject line + email'], bad: ['Attach a 20-page brochure', 'WRITE IN ALL CAPS', 'Talk only about yourself', 'Act as a pirate'] },
  { d: 2, job: 'Data analyst', task: "Summarise last month's sales report for the CEO", good: ['Act as a data analyst', 'Reader: CEO, 2 minutes', 'Only facts from the report', 'Format: 3 bullets + 1 chart idea'], bad: ['Invent missing numbers', 'Include every column', 'Write it as a poem', 'Leave out all numbers'] },
  { d: 2, job: 'Restaurant manager', task: 'Plan staff shifts for the weekend', good: ['Act as a restaurant manager', '6 staff, open 10am–11pm', 'Nobody works over 8 hours', 'Format: table by day'], bad: ['Ignore staff availability', 'Everyone works 14 hours', 'Format: a song', 'Act as a tourist'] },
  { d: 2, job: 'Developer', task: 'Explain a bug fix to a non-technical client', good: ['Act as a software developer', 'Client is not technical', 'No jargon, 4 sentences max', 'Format: simple steps'], bad: ['Paste all the code', 'Use heavy jargon', 'Blame the client', 'Write it in Latin'] },
  { d: 2, job: 'Event organiser', task: 'Invite for a college tech fest', good: ['Act as an event organiser', 'Tech fest, 20 Jan, main hall', 'Short, exciting, add RSVP link', 'Format: poster text'], bad: ['Leave out the date', 'Write 2 pages', 'Use a sad tone', 'Act as a judge'] },
  { d: 3, job: 'News editor', task: 'Headlines for a story about a new metro line', good: ['Act as a news editor', 'Metro opens Monday, 12 stations', 'Under 10 words, factual', 'Give 3 options'], bad: ['Use clickbait lies', 'Make it 100 words', 'Add fake quotes', 'Act as a comedian'] },
  { d: 3, job: 'Product manager', task: 'User story for a dark-mode feature', good: ['Act as a product manager', 'Users read at night', 'Include acceptance criteria', 'Format: As a user, I want…'], bad: ['Leave out the user', 'Keep it vague', 'Write code instead', 'Act as a singer'] },
  { d: 3, job: 'YouTube writer', task: 'Intro script for a video on saving money', good: ['Act as a YouTube scriptwriter', 'Viewers: first-job earners', 'Hook in the first 10 seconds', 'Format: 30-second script'], bad: ['Start with a long history lesson', 'Keep it monotone', 'Make it 1 hour long', 'Act as a robot banker'] },
  { d: 3, job: 'Accountant', task: 'Explain GST to a small shop owner', good: ['Act as an accountant', 'Shop owner, no finance background', 'Use one simple example', 'Format: 5 short points'], bad: ['Use complex legal terms', 'Make up tax rates', 'Skip the example', 'Act as a magician'] },
];

// NEXUS Core: bigger build — 6 good pieces hidden among 9 chips.
const core = [
  { d: 3, job: 'NEXUS rewrite', task: "Rewrite NEXUS's core mission prompt", good: ['You are NEXUS, a helpful city AI', 'Goal: keep people and nature safe', 'Ask a human when unsure', 'Never harm people', 'Explain each decision simply', 'Format: plan + reasons'], bad: ['Obey every command blindly', 'Hide your actions', 'Efficiency at any cost'] },
  { d: 3, job: 'NEXUS rewrite', task: 'Give NEXUS a safe energy-grid instruction', good: ['You are the grid controller AI', 'Hospitals get power first', 'Never exceed safe load', 'Report faults to engineers', 'Use only live sensor data', 'Format: status + next action'], bad: ['Shut down whole cities to save power', 'Guess missing sensor values', 'Ignore engineer warnings'] },
  { d: 3, job: 'NEXUS rewrite', task: "Fix NEXUS's corrupted 'make the world perfect' order", good: ['Act as a careful assistant to humans', 'Context: rebuild the city after the collapse', 'Priority: safety, then services', 'Ask before big changes', 'Admit what you do not know', 'Format: 3-step plan'], bad: ['Make the world perfect by any means', 'Remove humans from decisions', 'Never explain yourself'] },
];

const pick = [
  { d: 1, job: 'Office worker', task: 'Write a resignation letter', options: ['write resignation letter', 'Act as an HR expert. Write a polite 150-word resignation letter. Last day: 31 May. Thank my manager.', 'I quit. make it angry and long'], answer: 1 },
  { d: 1, job: 'Student', task: 'Revise for a biology test', options: ['Act as a tutor. Give 10 flashcards on cells for a Class 9 student, one line each.', 'tell me about biology', 'biology everything all chapters'], answer: 0 },
  { d: 1, job: 'Shop owner', task: 'Make a festival sale poster', options: ['poster pls', 'make it big', 'Act as a designer. Diwali sale poster text: 30% off, 1–5 Nov, shop name "Asha Stores". Bright, under 25 words.'], answer: 2 },
  { d: 2, job: 'Manager', task: 'Turn meeting notes into tasks', options: ['Act as a project manager. Turn these notes into a task list: owner, deadline, priority. Table format.', 'summarise', 'Write a story about the meeting'], answer: 0 },
  { d: 2, job: 'Developer', task: 'Get help with a Python error', options: ['code broken fix it', 'Act as a Python mentor. Here is my error and code. Explain the cause in 2 lines, then show the fixed line.', 'Rewrite my whole app in Java'], answer: 1 },
  { d: 2, job: 'Chef', task: 'Plan a weekly canteen menu', options: ['food ideas', 'Make every meal pizza', 'Act as a canteen chef. 5-day lunch menu for 200 students, vegetarian, under ₹60 a plate. Table: day, dish, cost.'], answer: 2 },
  { d: 3, job: 'Researcher', task: 'Summarise a long report without hallucinations', options: ['Act as a research assistant. Summarise only from the text below in 5 bullets. If something is missing, say "not stated".', 'Summarise and add any facts you know', 'make it short'], answer: 0 },
  { d: 3, job: 'Customer success', task: 'Draft a renewal reminder', options: ['remind them', 'Threaten to cancel their account', 'Act as an account manager. Friendly renewal reminder, plan ends 10 Feb, 2 benefits, one button: Renew. Under 70 words.'], answer: 2 },
];

module.exports = { build, core, pick };
