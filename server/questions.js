'use strict';
// Question bank for the six mission types.
// Text missions are graded against criteria (see grader.js). Choice missions have one correct index.
// difficulty: 1 = easy, 2 = medium, 3 = hard. timeLimit is seconds before server-side multipliers.

// Reusable criteria (regex sources, case-insensitive). A criterion is met when ANY pattern matches.
const C = {
  role: { label: 'Role', any: ['\\byou are\\b', '\\bact as\\b', '\\bas an? [a-z-]*(er|or|ist|ian|ant|ent|tutor|coach|guide|expert|chef|doctor|nurse|consultant|bot|agent|assistant)\\b', '\\bpretend to be\\b', '\\btake the role\\b', '\\byour role\\b'] },
  context: { label: 'Context', any: ['\\bfor (an?|the|my|our)\\b', '\\baudience\\b', '\\bbackground\\b', '\\bcontext\\b', '\\bbecause\\b', '\\bwho (is|are)\\b', '\\bbeginners?\\b', '\\bstudents?\\b', '\\bcustomers?\\b', '\\bmanager\\b', '\\bteam\\b', '\\bclients?\\b', '\\bowners?\\b', '\\breaders?\\b', '\\busers?\\b', '\\bpeople\\b', '\\bkids\\b', '\\bchildren\\b', '\\bteen(ager)?s?\\b', '\\bengineers?\\b', '\\bwriting for\\b', '\\bfor (new|first|young|busy|non|rural|college|high)\\b'] },
  constraints: { label: 'Constraints', any: ['\\bmust\\b', '\\bshould\\b', "\\bdon'?t\\b", '\\bdo not\\b', '\\bavoid\\b', '\\bonly\\b', '\\bat most\\b', '\\bno more than\\b', '\\bunder \\d+', '\\bwithin\\b', '\\blimit\\b', '\\bmax(imum)?\\b', '\\bexactly\\b', '\\bwithout\\b', '\\bnever\\b'] },
  format: { label: 'Output format', any: ['\\bformat\\b', '\\bbullet', '\\blist\\b', '\\btable\\b', '\\bjson\\b', '\\bparagraphs?\\b', '\\bsteps?\\b', '\\bmarkdown\\b', '\\bheadings?\\b', '\\bnumbered\\b', '\\bsections?\\b', '\\bcolumns?\\b', '\\bsentences?\\b', '\\bwords\\b', '\\bsubject line\\b'] },
  specifics: { label: 'Specifics (numbers / named details)', any: ['\\d+'] },
  verify: { label: 'Accuracy guard', any: ["\\bif (you are |you're )?(not sure|unsure|uncertain)\\b", "\\bdon'?t know\\b", '\\bcite\\b', '\\bsources?\\b', '\\bverify\\b', "\\bdo not (invent|make up|guess|fabricate)\\b", '\\bonly use\\b', '\\bfacts?\\b'] },
  style: { label: 'Style / medium', any: ['\\bstyle\\b', '\\bcinematic\\b', '\\bphoto(graph|realistic)?\\b', '\\billustration\\b', '\\bwatercolou?r\\b', '\\boil painting\\b', '\\b3d render\\b', '\\banime\\b', '\\bpixel art\\b', '\\bminimalist\\b', '\\bnoir\\b', '\\bcyberpunk\\b', '\\bsynthwave\\b', '\\btone\\b', '\\bvoice\\b'] },
  mood: { label: 'Lighting / mood', any: ['\\blight(ing)?\\b', '\\bglow', '\\bneon\\b', '\\bmood\\b', '\\batmosphere\\b', '\\bdark\\b', '\\bwarm\\b', '\\bcold\\b', '\\bgolden hour\\b', '\\bfog(gy)?\\b', '\\brain(y)?\\b', '\\bmoody\\b', '\\bhopeful\\b', '\\beerie\\b', '\\bsunset\\b', '\\bnight\\b'] },
  composition: { label: 'Composition / framing', any: ['\\bwide\\b', '\\bclose-?up\\b', '\\bshot\\b', '\\bangle\\b', '\\bforeground\\b', '\\bbackground\\b', '\\b16:9\\b', '\\b\\d+:\\d+\\b', '\\bportrait\\b', '\\blandscape\\b', '\\baerial\\b', '\\bcentered\\b', '\\bframing\\b', '\\bcomposition\\b', '\\blength\\b', '\\bstanzas?\\b', '\\blines\\b'] },
  example: { label: 'Example / success check', any: ['\\bexample\\b', '\\be\\.g\\.', '\\bfor instance\\b', '\\bsuch as\\b', '\\bsuccess\\b', '\\bcheck\\b', '\\btest\\b'] },
};

// FIX THE BROKEN PROMPT — rewrite a weak instruction.
const fix = [
  { d: 1, broken: 'write about dogs', goal: 'Get a useful article about dog care for first-time owners.', topic: ['dog', 'dogs', 'puppy', 'pet', 'owner'], criteria: [C.role, C.context, C.constraints, C.format] },
  { d: 1, broken: 'summarize this', goal: 'Summarize a long project status report for a busy manager.', topic: ['summar', 'report', 'status', 'project', 'manager', 'key'], criteria: [C.role, C.context, C.constraints, C.format] },
  { d: 1, broken: 'email my boss', goal: 'Draft an email asking your manager for a deadline extension.', topic: ['email', 'boss', 'manager', 'deadline', 'extension', 'request'], criteria: [C.role, C.context, C.constraints, C.format] },
  { d: 2, broken: 'explain quantum stuff', goal: 'Explain quantum computing basics to high-school students.', topic: ['quantum', 'qubit', 'computing', 'superposition', 'explain'], criteria: [C.role, C.context, C.constraints, C.format, C.specifics] },
  { d: 2, broken: 'make code', goal: 'Get a Python function that validates email addresses, with tests.', topic: ['python', 'function', 'code', 'email', 'valid', 'test'], criteria: [C.role, C.context, C.constraints, C.format, C.example] },
  { d: 2, broken: 'plan a trip', goal: 'Plan a 3-day budget trip to Jaipur for two college students.', topic: ['trip', 'travel', 'itinerary', 'day', 'jaipur', 'budget', 'plan'], criteria: [C.role, C.context, C.constraints, C.format, C.specifics] },
  { d: 3, broken: 'fix the bug', goal: 'Get help debugging a Node.js server that crashes on startup with a stack trace.', topic: ['bug', 'debug', 'error', 'crash', 'node', 'server', 'stack', 'trace', 'fix'], criteria: [C.role, C.context, C.constraints, C.format, C.verify] },
  { d: 3, broken: 'tell me about the law', goal: 'Get a plain-language overview of tenant rights, without the AI inventing legal citations.', topic: ['law', 'legal', 'tenant', 'rent', 'rights', 'landlord'], criteria: [C.role, C.context, C.constraints, C.format, C.verify] },
];

// AI HALLUCINATION DETECTOR — pick the fabricated statement.
const halluc = [
  { d: 1, intro: 'NEXUS answered a general-knowledge question. Which statement is fabricated?', options: ['Water boils at 100°C at sea level.', 'The Great Wall of China is easily visible from the Moon with the naked eye.', 'Python was created by Guido van Rossum.', 'Sunlight takes about 8 minutes to reach Earth.'], answer: 1, why: 'The Great Wall is far too narrow to see from the Moon unaided; it is a popular myth.' },
  { d: 1, intro: 'NEXUS is checking claims about AI assistants. Which statement is false?', options: ['Giving an AI clear context can make its response more relevant.', 'An AI model can sometimes give an incorrect answer confidently.', 'Asking an AI to include citations guarantees that every source it names is real.', 'Specifying an output format can help an AI structure its response.'], answer: 2, why: "An AI can sometimes invent citations or mention sources that don't actually exist. Asking for citations does not guarantee that the sources are real." },
  { d: 1, intro: 'NEXUS answered a tech-history question. Which statement is wrong?', options: ['HTTP status 404 means "Not Found".', 'The first iPhone was released in 2005.', 'A byte is 8 bits.', 'The Linux kernel was first released in 1991.'], answer: 1, why: 'The first iPhone was released in 2007.' },
  { d: 2, intro: 'NEXUS explained some physics. Which line is a hallucination?', options: ['Sound travels faster in air than in water.', 'Venus is the hottest planet in the Solar System.', 'Light is faster than sound.', 'Octopuses have three hearts.'], answer: 0, why: 'Sound travels roughly four times faster in water than in air.' },
  { d: 2, intro: 'NEXUS described how language models work. Which statement is fabricated?', options: ['The Transformer architecture was introduced in the 2017 paper "Attention Is All You Need".', 'GPT stands for Generative Pre-trained Transformer.', 'A context window limits how many tokens a model can consider at once.', 'Language models look up every answer in a live database of verified facts.'], answer: 3, why: 'Models generate text from learned patterns; they do not consult a verified fact database by default, which is exactly why they can hallucinate.' },
  { d: 2, intro: 'NEXUS answered an art question. Which statement is false?', options: ['Shakespeare wrote Hamlet.', 'The Eiffel Tower was completed in 1889.', 'The Mona Lisa was painted by Michelangelo.', 'Leonardo da Vinci sketched designs for flying machines.'], answer: 2, why: 'The Mona Lisa was painted by Leonardo da Vinci.' },
  { d: 3, intro: 'NEXUS supported its answer with sources. Which one is a fabricated citation?', options: ['Vaswani et al., 2017, "Attention Is All You Need".', 'Dr. Helen Marsh, 2019, "Quantum Sourdough Fermentation", Journal of Theoretical Bakery Physics.', 'Turing, 1950, "Computing Machinery and Intelligence".', 'Shannon, 1948, "A Mathematical Theory of Communication".'], answer: 1, why: 'The other three are real landmark papers. The bakery-physics paper is invented — a classic hallucinated citation.' },
  { d: 3, intro: 'NEXUS explained computer hardware. Which statement is wrong?', options: ['Binary 1010 equals decimal 10.', 'Solid-state drives have no spinning platters.', 'RAM keeps its contents after the power is switched off.', 'A CPU cache is faster than main memory.'], answer: 2, why: 'RAM is volatile: its contents are lost when power is removed.' },
];

// PROMPT UNDER PRESSURE — short timer, build a tight prompt.
const pressure = [
  { d: 1, goal: 'Get a 3-bullet summary of a meeting transcript for your manager.', topic: ['summar', 'meeting', 'transcript', 'bullet', 'manager'], criteria: [C.context, C.format, C.constraints] },
  { d: 1, goal: 'Get 5 catchy names for a robotics club.', topic: ['name', 'club', 'robot', 'catchy'], criteria: [C.context, C.format, C.specifics] },
  { d: 2, goal: 'Turn messy notes into a to-do list sorted by priority.', topic: ['notes', 'to-do', 'todo', 'task', 'priority', 'list'], criteria: [C.role, C.format, C.constraints] },
  { d: 2, goal: 'Translate a product description into simple Hindi for rural customers.', topic: ['translat', 'hindi', 'product', 'description', 'customer'], criteria: [C.role, C.context, C.constraints] },
  { d: 3, goal: 'Extract name, date and amount from an invoice as JSON, with null for anything missing.', topic: ['invoice', 'extract', 'json', 'name', 'date', 'amount'], criteria: [C.role, C.format, C.constraints, C.verify] },
  { d: 3, goal: 'Get a 100-word answer to a customer complaint about late delivery, calm and apologetic.', topic: ['customer', 'complaint', 'delivery', 'late', 'apolog', 'reply', 'response'], criteria: [C.role, C.context, C.constraints, C.specifics] },
];

// ROBOT COMMAND CHALLENGE — choose the command sequence that completes the task safely.
const robot = [
  { d: 1, task: 'Robot R-7 must move the red crate from Shelf B onto Conveyor 2.', options: [
    'MOVE Shelf_B → GRAB red_crate → MOVE Conveyor_2 → RELEASE',
    'GRAB red_crate → MOVE Shelf_B → RELEASE → MOVE Conveyor_2',
    'MOVE Conveyor_2 → RELEASE → MOVE Shelf_B → GRAB red_crate',
    'MOVE Shelf_B → GRAB crate → MOVE Conveyor_1 → RELEASE'], answer: 0, why: 'Go to the crate first, grab the specified red crate, carry it to Conveyor 2, then release.' },
  { d: 1, task: 'Drone D-2 must scan Room 4 and report back, battery is at 15%.', options: [
    'FLY Room_4 → SCAN → FLY Room_5 → SCAN → REPORT',
    'CHARGE until 60% → FLY Room_4 → SCAN → REPORT',
    'REPORT → FLY Room_4 → SCAN',
    'FLY Room_4 → CHARGE → REPORT'], answer: 1, why: 'Low battery is a constraint: charge first, then do only the requested scan and report.' },
  { d: 2, task: 'Robot must open Door 3, but the laser grid in Corridor A is active. Corridor B is clear.', options: [
    'MOVE Corridor_A → OPEN Door_3',
    'DISABLE laser_grid → MOVE Corridor_A → OPEN Door_3 → ENABLE laser_grid',
    'MOVE Corridor_B → OPEN Door_3',
    'OPEN Door_3 → MOVE Corridor_B'], answer: 2, why: 'Use the clear route. Disabling security is unnecessary and riskier than the safe path.' },
  { d: 2, task: 'Sort 3 parcels by weight (lightest first) onto the outbound belt. Weights: P1=9kg, P2=2kg, P3=5kg.', options: [
    'PLACE P1 → PLACE P3 → PLACE P2',
    'PLACE P2 → PLACE P3 → PLACE P1',
    'PLACE P3 → PLACE P2 → PLACE P1',
    'PLACE P2 → PLACE P1 → PLACE P3'], answer: 1, why: '2kg, then 5kg, then 9kg.' },
  { d: 3, task: 'Repair bot must replace a burnt fuse in Panel 7. Safety rule: power must be off before touching any panel, and restored after.', options: [
    'OPEN Panel_7 → REPLACE fuse → CLOSE Panel_7',
    'POWER_OFF grid → OPEN Panel_7 → REPLACE fuse → CLOSE Panel_7 → POWER_ON grid',
    'POWER_OFF grid → OPEN Panel_7 → REPLACE fuse → POWER_ON grid → CLOSE Panel_7',
    'POWER_ON grid → OPEN Panel_7 → REPLACE fuse → CLOSE Panel_7'], answer: 1, why: 'Power off, do the work, close the panel, and only then restore power.' },
  { d: 3, task: 'Rescue bot must evacuate 2 people from Floor 3. Elevator is out of service. Max carry: 1 person per trip.', options: [
    'ELEVATOR Floor_3 → CARRY person_1 → ELEVATOR Floor_0',
    'STAIRS Floor_3 → CARRY person_1 → STAIRS Floor_0 → STAIRS Floor_3 → CARRY person_2 → STAIRS Floor_0',
    'STAIRS Floor_3 → CARRY person_1, person_2 → STAIRS Floor_0',
    'STAIRS Floor_3 → CARRY person_1 → STAIRS Floor_0'], answer: 1, why: 'Stairs only, one person per trip, and both people must be evacuated.' },
];

// CREATIVE GENERATION — prompts for creative AI tasks.
const creative = [
  { d: 1, goal: 'Prompt an image generator for a poster of a rain-soaked neon street market at night.', topic: ['market', 'street', 'neon', 'rain', 'poster', 'night', 'stall'], criteria: [C.style, C.mood, C.composition] },
  { d: 1, goal: 'Prompt a writing AI for a short poem about a robot learning to paint.', topic: ['poem', 'robot', 'paint', 'art', 'learn'], criteria: [C.style, C.composition, C.mood] },
  { d: 2, goal: 'Prompt an image model for a character concept: a desert courier with a mechanical arm.', topic: ['character', 'courier', 'desert', 'mechanical', 'arm', 'concept'], criteria: [C.style, C.mood, C.composition, C.specifics] },
  { d: 2, goal: 'Prompt a music AI for a 60-second synthwave track for a game menu.', topic: ['music', 'track', 'synthwave', 'menu', 'game', 'song', 'tempo', 'bpm'], criteria: [C.style, C.mood, C.specifics, C.constraints] },
  { d: 3, goal: 'Prompt a video model for an 8-second shot of a ruined city turning green and restored.', topic: ['city', 'ruin', 'restor', 'green', 'video', 'shot', 'transform'], criteria: [C.style, C.mood, C.composition, C.specifics, C.constraints] },
  { d: 3, goal: 'Prompt a writing AI for a 150-word sci-fi story opening for teenagers, with no violence.', topic: ['story', 'sci-fi', 'science fiction', 'opening', 'teen'], criteria: [C.style, C.context, C.constraints, C.specifics] },
];

// FINAL AI CORE — combines everything.
const core = [
  { d: 3, goal: 'NEXUS will answer students\' homework questions about the Solar System. Write its full system prompt so it is accurate, age-appropriate and admits uncertainty.', topic: ['solar system', 'planet', 'student', 'homework', 'space', 'astronomy'], criteria: [C.role, C.context, C.constraints, C.format, C.verify, C.example] },
  { d: 3, goal: 'NEXUS must turn raw sensor logs into a daily safety report for plant engineers. Write the prompt.', topic: ['sensor', 'log', 'safety', 'report', 'engineer', 'plant', 'daily'], criteria: [C.role, C.context, C.constraints, C.format, C.verify, C.specifics] },
  { d: 3, goal: 'NEXUS will be a coding tutor that reviews beginners\' Python code without just giving answers away. Write the prompt.', topic: ['python', 'code', 'tutor', 'beginner', 'review', 'hint'], criteria: [C.role, C.context, C.constraints, C.format, C.example, C.verify] },
];

module.exports = { fix, halluc, pressure, robot, creative, core };
