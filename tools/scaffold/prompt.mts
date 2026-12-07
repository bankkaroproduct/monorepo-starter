import {
  nextQuestion,
  type Answers,
  type Choice,
  type Question,
} from './questions.mts';

/** Terminal input and output, injectable so the prompt logic can be tested. */
export interface Io {
  /** Shows `text` and resolves with the line the user types. */
  ask(text: string): Promise<string>;
  print(text: string): void;
}

const NAME_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** Reads a typed reply as one of the choices: a number, or y/n for yes/no questions. */
export function matchChoice(
  choices: readonly Choice[],
  reply: string,
): Choice | undefined {
  const text = reply.trim().toLowerCase();
  if (/^\d+$/.test(text)) {
    return choices[Number(text) - 1];
  }
  if (text === 'y' || text === 'yes') {
    return choices.find((c) => c.value === true);
  }
  if (text === 'n' || text === 'no') {
    return choices.find((c) => c.value === false);
  }
  return undefined;
}

async function askOne(io: Io, q: Question): Promise<string | boolean> {
  io.print('');
  io.print(q.message);
  if (q.help) io.print(`  ${q.help}`);

  if (!q.choices) {
    for (;;) {
      const reply = (await io.ask('> ')).trim();
      if (NAME_PATTERN.test(reply)) return reply;
      io.print(
        'Use lowercase letters, numbers and dashes, starting with a letter, for example "order-desk".',
      );
    }
  }

  q.choices.forEach((choice, index) => {
    io.print(`  ${index + 1}) ${choice.label}`);
    io.print(`       ${choice.consequence}`);
  });
  for (;;) {
    const reply = await io.ask(`Choose 1-${q.choices.length}: `);
    const choice = matchChoice(q.choices, reply);
    if (choice) return choice.value;
    io.print(`Type a number from 1 to ${q.choices.length}.`);
  }
}

/**
 * Asks every question that `known` does not already answer and returns the
 * completed answers.
 */
export async function interview(io: Io, known: Answers = {}): Promise<Answers> {
  const answers: Answers = { ...known };
  for (;;) {
    const q = nextQuestion(answers);
    if (!q) return answers;
    (answers as Record<string, unknown>)[q.id] = await askOne(io, q);
  }
}

/** Asks a yes/no question; an empty reply means no. */
export async function confirm(io: Io, message: string): Promise<boolean> {
  const reply = (await io.ask(`${message} (y/n) `)).trim().toLowerCase();
  return reply === 'y' || reply === 'yes';
}
