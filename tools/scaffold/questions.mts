import type { Jobs, ManifestInput } from './blueprint.mts';

/**
 * The interview, as data. The terminal prompts render these questions; the
 * `/scaffold` skill asks the same things in conversation. Questions are in
 * product terms: nobody is asked to pick a technology.
 */

export interface Answers {
  name?: string;
  marketing?: boolean;
  platform?: boolean;
  admin?: boolean;
  mobile?: 'none' | 'android' | 'android+ios';
  /** Only asked when nothing else already requires a backend. */
  backend?: boolean;
  data?: 'postgres' | 'sqlite' | 'none';
  jobs?: Jobs;
  /** Only asked when nothing else already decides whether Redis is needed. */
  traffic?: 'single' | 'many';
  storage?: boolean;
}

export type QuestionId = keyof Answers;

export interface Choice {
  label: string;
  value: string | boolean;
  /** What picking this adds to the project, in plain English. */
  consequence: string;
}

export interface Question {
  id: QuestionId;
  message: string;
  /** Extra context shown under the question. */
  help?: string;
  /** Absent for the free-text name question. */
  choices?: Choice[];
}

const yesNo = (yes: string, no: string): Choice[] => [
  { label: 'Yes', value: true, consequence: yes },
  { label: 'No', value: false, consequence: no },
];

const QUESTIONS: Record<QuestionId, Question> = {
  name: {
    id: 'name',
    message: 'What is the project called?',
    help: 'Lowercase words joined by dashes, for example "order-desk". It becomes the folder name and the name used inside the code.',
  },
  marketing: {
    id: 'marketing',
    message:
      'Does it need a public website that people find through search engines?',
    help: 'Landing pages, marketing pages, public content.',
    choices: yesNo(
      'Adds a public website built so search engines can read it.',
      'No public website.',
    ),
  },
  platform: {
    id: 'platform',
    message: 'Will customers or partners log in and use it in a browser?',
    choices: yesNo(
      'Adds the logged-in web product, and a backend for it to talk to.',
      'No logged-in web product.',
    ),
  },
  admin: {
    id: 'admin',
    message:
      'Does your own team need a separate back-office screen to manage things?',
    help: 'For example managing users, content or orders. If you only expect a few temporary admin pages, answer No: they can live inside the logged-in product.',
    choices: yesNo(
      'Adds a separate internal admin panel, and a backend for it to talk to.',
      'No separate admin panel.',
    ),
  },
  mobile: {
    id: 'mobile',
    message: 'Does it need a phone app?',
    choices: [
      { label: 'No', value: 'none', consequence: 'No phone app.' },
      {
        label: 'Yes, Android only',
        value: 'android',
        consequence:
          'Adds an Android app, and a backend for it to talk to. iPhone can be added later.',
      },
      {
        label: 'Yes, Android and iPhone',
        value: 'android+ios',
        consequence:
          'Adds one app that runs on both Android and iPhone, and a backend for it to talk to.',
      },
    ],
  },
  backend: {
    id: 'backend',
    message:
      'Does it need its own server-side logic or stored data behind the scenes?',
    help: 'For example forms that save what people enter, or a service other systems call. A website that only shows pages does not need this.',
    choices: yesNo(
      'Adds a backend server.',
      'No backend: pages only, nothing is stored.',
    ),
  },
  data: {
    id: 'data',
    message: 'What kind of data will it hold?',
    choices: [
      {
        label:
          'A product with real customer or business data that will keep growing',
        value: 'postgres',
        consequence:
          'Uses PostgreSQL, the standard database. It runs on your machine in Docker during development.',
      },
      {
        label: 'A small internal tool or prototype used by a handful of people',
        value: 'sqlite',
        consequence:
          'Uses SQLite: the data is one file and there is no database server to run. The backend can only ever run as a single copy, and heavy background work in a separate worker is not possible.',
      },
      {
        label: 'Nothing of its own: it only passes requests on or computes',
        value: 'none',
        consequence: 'No database.',
      },
    ],
  },
  jobs: {
    id: 'jobs',
    message:
      'Does it do work that takes a while or runs on a schedule (sending emails, importing files, building reports, syncing with other systems)?',
    choices: [
      { label: 'No', value: 'none', consequence: 'No background jobs.' },
      {
        label: 'A little: one or two light tasks',
        value: 'in-process',
        consequence:
          'Runs the tasks inside the backend. This adds Redis (a small in-memory data service the job queue needs), which runs in Docker during development.',
      },
      {
        label: 'A lot: heavy, long-running or high-volume work',
        value: 'worker',
        consequence:
          'Adds a separate worker app so heavy work never slows the backend down. It is a second thing to deploy, and it needs Redis, which runs in Docker during development.',
      },
    ],
  },
  traffic: {
    id: 'traffic',
    message: 'How busy will it be?',
    choices: [
      {
        label: 'Modest: one copy of the backend is enough to start with',
        value: 'single',
        consequence:
          'Nothing extra: short-term caching is kept in memory inside the backend.',
      },
      {
        label:
          'Busy or public-facing: several copies of the backend will run at once',
        value: 'many',
        consequence:
          'Adds Redis so the copies share their cache and request limits. It runs in Docker during development.',
      },
    ],
  },
  storage: {
    id: 'storage',
    message:
      'Will people upload files that need to be kept (photos, documents, spreadsheets)?',
    choices: yesNo('Adds file storage (S3).', 'No file storage.'),
  },
};

/** True when an app that cannot work without a backend has been selected. */
export function backendForced(answers: Answers): boolean {
  return (
    answers.platform === true ||
    answers.admin === true ||
    (answers.mobile !== undefined && answers.mobile !== 'none')
  );
}

function hasBackend(answers: Answers): boolean {
  return backendForced(answers) || answers.backend === true;
}

/**
 * The next question to ask given what has been answered so far, or `undefined`
 * when the interview is complete. Questions whose answer is already decided by
 * an earlier one are never asked.
 */
export function nextQuestion(answers: Answers): Question | undefined {
  for (const id of [
    'name',
    'marketing',
    'platform',
    'admin',
    'mobile',
  ] as const) {
    if (answers[id] === undefined) return QUESTIONS[id];
  }
  if (!backendForced(answers) && answers.backend === undefined) {
    return QUESTIONS.backend;
  }
  if (!hasBackend(answers)) return undefined;

  if (answers.data === undefined) return QUESTIONS.data;
  if (answers.jobs === undefined) {
    if (answers.data !== 'sqlite') return QUESTIONS.jobs;
    // SQLite allows one process only, so the separate worker is not offered.
    return {
      ...QUESTIONS.jobs,
      help: 'Heavy work in a separate worker is not offered because you chose the small single-file database.',
      choices: QUESTIONS.jobs.choices?.filter((c) => c.value !== 'worker'),
    };
  }
  // Jobs already bring Redis; SQLite means a single copy, so Redis adds nothing.
  if (
    answers.jobs === 'none' &&
    answers.data !== 'sqlite' &&
    answers.traffic === undefined
  ) {
    return QUESTIONS.traffic;
  }
  if (answers.storage === undefined) return QUESTIONS.storage;
  return undefined;
}

/** Maps interview answers onto the fields `resolveManifest` takes. */
export function toManifestInput(answers: Answers): ManifestInput {
  const input: ManifestInput = {
    name: answers.name ?? '',
    marketing: answers.marketing ?? false,
    platform: answers.platform ?? false,
    admin: answers.admin ?? false,
    mobile: answers.mobile ?? 'none',
  };
  if (!hasBackend(answers)) {
    input.api = false;
    return input;
  }
  input.api = true;
  input.database = answers.data ?? 'postgres';
  input.jobs = answers.jobs ?? 'none';
  input.storage = answers.storage ?? false;
  // Left undefined otherwise so the manifest rules derive it from the jobs.
  if (answers.traffic === 'many') input.redis = true;
  return input;
}

export function question(id: QuestionId): Question {
  return QUESTIONS[id];
}
