import { expect, test, type Page, type Response } from '@playwright/test';
import { readFileSync } from 'node:fs';

type Question = {
  id: string;
  concept_id: string;
  format: 'mcq' | 'complexity' | 'trace_output' | 'fill_blank';
  options?: { id: string; text: string }[];
};
type AnswerKey = Question & {
  correct_option_id?: string;
  expected_answer?: string;
  accepted_answers?: string[];
};

function responseFor(page: Page, method: string, route: RegExp): Promise<Response> {
  return page.waitForResponse((response) =>
    response.request().method() === method && route.test(new URL(response.url()).pathname),
  );
}

function readFixture(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8');
}

const conceptIds = new Set(
  (JSON.parse(readFixture('../../data/courses/ds/concepts.json')) as { concept_id: string }[])
    .map((concept) => concept.concept_id),
);

async function answerQuestion(page: Page, question: Question): Promise<void> {
  if (!conceptIds.has(question.concept_id)) {
    throw new Error(`Unknown DS concept ${question.concept_id}`);
  }
  const bank = JSON.parse(
    readFixture(`../../data/courses/ds/questions/${question.concept_id}.json`),
  ) as { questions: AnswerKey[] };
  const answer = bank.questions.find((row) => row.id === question.id);
  if (!answer) throw new Error(`No course-pack answer key for ${question.id}`);
  if (question.format === 'mcq' || question.format === 'complexity') {
    const option = question.options?.find((row) => row.id === answer.correct_option_id);
    if (!option) throw new Error(`No displayed correct option for ${question.id}`);
    await page.getByText(option.text, { exact: true }).click();
    return;
  }
  const text = answer.expected_answer ?? answer.accepted_answers?.[0];
  if (text === undefined) throw new Error(`No text answer for ${question.id}`);
  await page.getByRole('textbox', { name: /answer/i }).fill(text);
}

test('a learner completes Quick Diagnostic, opens the map, practices, and replays a log', async ({
  page,
}) => {
  const graph = await page.request.get('/api/v1/courses/ds/graph');
  expect(graph.status(), 'serve the seeded DS graph before running the smoke test').toBe(200);
  expect((await graph.json()).nodes).toHaveLength(20);

  await page.goto('/');
  await page.getByLabel(/^name$/i).fill('M6 Smoke Learner');
  await page.getByLabel(/^email$/i).fill('m6-smoke@example.test');
  const targetDate = new Date();
  targetDate.setUTCDate(targetDate.getUTCDate() + 30);
  await page.getByLabel(/target date/i).fill(targetDate.toISOString().slice(0, 10));
  const onboarding = responseFor(page, 'POST', /\/api\/v1\/learners$/);
  await page.getByRole('button', { name: /create profile|create learner|start learning|get started/i }).click();
  expect((await onboarding).status()).toBe(201);

  const diagnosticLoad = responseFor(page, 'GET', /\/learners\/[^/]+\/diagnostic$/);
  await page.getByRole('link', { name: /^diagnostic$/i }).click();
  const quickStart = page.getByRole('button', { name: /^(?:start )?quick(?: diagnostic)?$/i });
  await Promise.race([
    diagnosticLoad,
    quickStart.waitFor({ state: 'visible' }).then(() => quickStart.click()),
  ]);
  const diagnostic = await diagnosticLoad;
  expect(diagnostic.status()).toBe(200);
  const { mode, questions } = (await diagnostic.json()) as { mode: string; questions: Question[] };
  expect(mode).toBe('quick');
  expect(questions).toHaveLength(12);
  for (const [index, question] of questions.entries()) {
    await answerQuestion(page, question);
    if (index + 1 < questions.length) {
      await page.getByRole('button', { name: /^next(?: question)?$/i }).click();
    }
  }
  const diagnosticSubmit = responseFor(page, 'POST', /\/learners\/[^/]+\/diagnostic$/);
  await page.getByRole('button', { name: /submit diagnostic|finish diagnostic/i }).click();
  const diagnosticResult = await diagnosticSubmit;
  expect(diagnosticResult.status()).toBe(200);
  expect((await diagnosticResult.json()).profile.summary.observed_count).toBe(12);

  await page.getByRole('link', { name: /^concept map$/i }).click();
  await page.getByText('Programming Basics', { exact: true }).click();
  await expect(page.getByText(/^prerequisites$/i)).toBeVisible();
  const practiceLoad = responseFor(page, 'GET', /\/learners\/[^/]+\/practice\/next$/);
  await page.getByRole('button', { name: /^(?:start )?practice$/i }).or(
    page.getByRole('link', { name: /^(?:start )?practice$/i }).and(page.locator('main a')),
  ).click();
  const practice = await practiceLoad;
  expect(practice.status()).toBe(200);
  const { question } = (await practice.json()) as { question: Question };
  expect(question.concept_id).toBe('prog_basics');
  await answerQuestion(page, question);
  const practiceSubmit = responseFor(page, 'POST', /\/learners\/[^/]+\/assess\/answer$/);
  await page.getByRole('button', { name: /submit answer|check answer/i }).click();
  const practiceResult = await practiceSubmit;
  expect(practiceResult.status()).toBe(200);
  const feedback = await practiceResult.json();
  expect(feedback.is_correct).toBe(true);
  expect(feedback.bkt_after).toBeGreaterThan(feedback.bkt_before);
  await expect(page.getByText(feedback.solution_explanation, { exact: true })).toBeVisible();

  await page.getByRole('link', { name: /^sandbox$/i }).click();
  await page.getByRole('textbox', { name: /attempt log|json/i }).fill(
    readFixture('../../data/fixtures/sample_single_replay.json'),
  );
  const replaySubmit = responseFor(page, 'POST', /\/api\/v1\/sandbox\/replay$/);
  await page.getByRole('button', { name: /run replay|replay log/i }).click();
  expect((await replaySubmit).status()).toBe(200);
  await expect(page.getByRole('heading', { name: /replay (?:trace|results)/i })).toBeVisible();
});
