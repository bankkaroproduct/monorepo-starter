import { describe, expect, it } from 'vitest';
import { loadBlueprint } from './blueprint.mts';
import { confirm, interview, matchChoice, type Io } from './prompt.mts';
import {
  nextQuestion,
  question,
  toManifestInput,
  type Answers,
  type QuestionId,
} from './questions.mts';

const { resolveManifest } = loadBlueprint();

/** An Io that replies from a script and records everything shown. */
function scripted(
  replies: string[],
): Io & { shown: string[]; asked: string[] } {
  const shown: string[] = [];
  const asked: string[] = [];
  return {
    shown,
    asked,
    async ask(text) {
      asked.push(text);
      const reply = replies.shift();
      if (reply === undefined)
        throw new Error(`No scripted reply for: ${text}`);
      return reply;
    },
    print: (text) => shown.push(text),
  };
}

/** Ids of the questions asked for a fixed set of answers. */
function path(answers: Answers): QuestionId[] {
  const ids: QuestionId[] = [];
  const given: Answers = {};
  for (;;) {
    const q = nextQuestion(given);
    if (!q) return ids;
    ids.push(q.id);
    const value = answers[q.id];
    if (value === undefined) throw new Error(`Test gave no answer for ${q.id}`);
    (given as Record<string, unknown>)[q.id] = value;
  }
}

describe('nextQuestion', () => {
  it('asks only about apps and a backend for a pages-only website', () => {
    expect(
      path({
        name: 'site',
        marketing: true,
        platform: false,
        admin: false,
        mobile: 'none',
        backend: false,
      }),
    ).toEqual(['name', 'marketing', 'platform', 'admin', 'mobile', 'backend']);
  });

  it('does not ask whether a backend is needed when an app requires one', () => {
    const ids = path({
      name: 'shop',
      marketing: false,
      platform: true,
      admin: false,
      mobile: 'none',
      data: 'postgres',
      jobs: 'none',
      traffic: 'single',
      storage: false,
    });
    expect(ids).not.toContain('backend');
    expect(ids).toEqual([
      'name',
      'marketing',
      'platform',
      'admin',
      'mobile',
      'data',
      'jobs',
      'traffic',
      'storage',
    ]);
  });

  it('does not ask about traffic when jobs already bring Redis', () => {
    const ids = path({
      name: 'shop',
      marketing: false,
      platform: true,
      admin: true,
      mobile: 'android',
      data: 'postgres',
      jobs: 'worker',
      storage: true,
    });
    expect(ids).not.toContain('traffic');
  });

  it('does not offer the separate worker, or ask about traffic, with SQLite', () => {
    const base: Answers = {
      name: 'tool',
      marketing: false,
      platform: false,
      admin: true,
      mobile: 'none',
      data: 'sqlite',
    };
    const jobs = nextQuestion(base);
    expect(jobs?.id).toBe('jobs');
    expect(jobs?.choices?.map((c) => c.value)).toEqual(['none', 'in-process']);
    expect(nextQuestion({ ...base, jobs: 'none' })?.id).toBe('storage');
  });

  it('never asks about sign-in, hosting or monitoring, and explains every choice', () => {
    const ids: QuestionId[] = [
      'name',
      'marketing',
      'platform',
      'admin',
      'mobile',
      'backend',
      'data',
      'jobs',
      'traffic',
      'storage',
    ];
    for (const id of ids) {
      const q = question(id);
      const text = [q.message, q.help, ...(q.choices ?? []).map((c) => c.label)]
        .join(' ')
        .toLowerCase();
      expect(text).not.toMatch(
        /auth|sign-in|password|deploy|hosting|observab|monitor|tracing|sentry/,
      );
      for (const choice of q.choices ?? []) {
        expect(choice.consequence.length).toBeGreaterThan(5);
      }
    }
  });
});

describe('toManifestInput', () => {
  it('maps a full product onto a valid manifest', () => {
    const input = toManifestInput({
      name: 'shop',
      marketing: false,
      platform: true,
      admin: true,
      mobile: 'android',
      data: 'postgres',
      jobs: 'worker',
      storage: true,
    });
    expect(resolveManifest(input)).toEqual({
      name: 'shop',
      scope: '@shop',
      apps: {
        api: true,
        platform: true,
        admin: true,
        marketing: false,
        mobile: 'android',
      },
      database: 'postgres',
      jobs: 'worker',
      redis: true,
      storage: true,
    });
  });

  it('derives Redis from traffic rather than asking for it by name', () => {
    const base: Answers = {
      name: 'shop',
      marketing: false,
      platform: true,
      admin: false,
      mobile: 'none',
      data: 'postgres',
      jobs: 'none',
      storage: false,
    };
    expect(
      resolveManifest(toManifestInput({ ...base, traffic: 'many' })).redis,
    ).toBe(true);
    expect(
      resolveManifest(toManifestInput({ ...base, traffic: 'single' })).redis,
    ).toBe(false);
  });

  it('maps a pages-only website to no backend at all', () => {
    const manifest = resolveManifest(
      toManifestInput({
        name: 'site',
        marketing: true,
        platform: false,
        admin: false,
        mobile: 'none',
        backend: false,
      }),
    );
    expect(manifest).toMatchObject({
      apps: { api: false, marketing: true },
      database: 'none',
      redis: false,
    });
  });

  it('produces an input the manifest rules reject when nothing is selected', () => {
    const input = toManifestInput({
      name: 'nothing',
      marketing: false,
      platform: false,
      admin: false,
      mobile: 'none',
      backend: false,
    });
    expect(() => resolveManifest(input)).toThrow('Select at least one app.');
  });

  it('yields a valid manifest for every path through the interview', () => {
    const options: { [K in QuestionId]?: Answers[K][] } = {
      marketing: [true, false],
      platform: [true, false],
      admin: [true, false],
      mobile: ['none', 'android', 'android+ios'],
      backend: [true, false],
      traffic: ['single', 'many'],
      storage: [true, false],
    };
    let count = 0;
    const walk = (answers: Answers): void => {
      const q = nextQuestion(answers);
      if (!q) {
        const input = toManifestInput(answers);
        const nothing = !answers.marketing && input.api === false;
        if (nothing) {
          expect(() => resolveManifest(input)).toThrow(
            'Select at least one app.',
          );
        } else {
          expect(() => resolveManifest(input)).not.toThrow();
        }
        count++;
        return;
      }
      const values = q.choices
        ? q.choices.map((c) => c.value)
        : (options[q.id] ?? []);
      for (const value of values) {
        walk({ ...answers, [q.id]: value });
      }
    };
    walk({ name: 'walk' });
    expect(count).toBeGreaterThan(100);
  });
});

describe('interview', () => {
  it('asks the questions in order and returns the answers', async () => {
    const io = scripted([
      'Bad Name',
      'order-desk',
      'n', // marketing
      'y', // platform
      '2', // admin: No
      '1', // mobile: none
      '1', // data: postgres
      '9', // jobs: out of range
      '3', // jobs: worker
      'yes', // storage
    ]);
    const answers = await interview(io);
    expect(answers).toEqual({
      name: 'order-desk',
      marketing: false,
      platform: true,
      admin: false,
      mobile: 'none',
      data: 'postgres',
      jobs: 'worker',
      storage: true,
    });
    expect(io.shown.join('\n')).toContain('Use lowercase letters');
    expect(io.shown.join('\n')).toContain('Type a number from 1 to 3.');
    expect(io.shown.join('\n')).toContain('Adds a separate worker app');
  });

  it('skips questions that are already answered', async () => {
    const io = scripted(['y', 'n', 'n', '1', 'n']);
    const answers = await interview(io, { name: 'site' });
    expect(answers).toMatchObject({
      name: 'site',
      marketing: true,
      backend: false,
    });
    expect(io.shown.join('\n')).not.toContain('What is the project called?');
  });
});

describe('matchChoice and confirm', () => {
  const choices = question('mobile').choices ?? [];

  it('matches numbers only for multiple-choice questions', () => {
    expect(matchChoice(choices, ' 2 ')?.value).toBe('android');
    expect(matchChoice(choices, '0')).toBeUndefined();
    expect(matchChoice(choices, 'y')).toBeUndefined();
    expect(matchChoice(choices, 'android')).toBeUndefined();
  });

  it('treats anything but yes as no', async () => {
    expect(await confirm(scripted(['Y']), 'Create it?')).toBe(true);
    expect(await confirm(scripted(['']), 'Create it?')).toBe(false);
    expect(await confirm(scripted(['nope']), 'Create it?')).toBe(false);
  });
});
