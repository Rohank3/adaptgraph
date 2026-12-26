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
    await page
      .locator(`input[type="radio"][name="question-${question.id}"][value="${option.id}"]`)
      .check();
    return;
  }
  const text = answer.expected_answer ?? answer.accepted_answers?.[0];
  if (text === undefined) throw new Error(`No text answer for ${question.id}`);
  await page.locator(`input[type="text"][name="question-${question.id}"]`).fill(text);
}

test('a learner completes Quick Diagnostic, opens the map, practices, and replays a log', async ({
  page,
}) => {
  const graph = await page.request.get('/api/v1/courses/ds/graph');
  expect(graph.status(), 'serve the seeded DS graph before running the smoke test').toBe(200);
  expect((await graph.json()).nodes).toHaveLength(20);

  const primaryNav = page.getByRole('navigation', { name: 'Primary' });

  await page.goto('/');
  await page.getByLabel(/full name/i).fill('M6 Smoke Learner');
  await page.getByLabel(/email address/i).fill('m6-smoke@example.test');
  const targetDate = new Date();
  targetDate.setUTCDate(targetDate.getUTCDate() + 30);
  await page.getByLabel(/target exam or completion date/i).fill(targetDate.toISOString().slice(0, 10));
  const onboarding = responseFor(page, 'POST', /\/api\/v1\/learners$/);
  await page.getByRole('button', { name: /^create learner profile$/i }).click();
  expect((await onboarding).status()).toBe(201);

  await primaryNav.getByRole('button', { name: /^diagnostic$/i }).click();
  const diagnosticLoad = responseFor(page, 'GET', /\/learners\/[^/]+\/diagnostic$/);
  await page.getByRole('button', { name: /^start quick \(12-item\) diagnostic$/i }).click();
  const diagnostic = await diagnosticLoad;
  expect(diagnostic.status()).toBe(200);
  const { mode, questions } = (await diagnostic.json()) as { mode: string; questions: Question[] };
  expect(mode).toBe('quick');
  expect(questions).toHaveLength(12);
  for (const [index, question] of questions.entries()) {
    await answerQuestion(page, question);
    if (index + 1 < questions.length) {
      await page.getByRole('button', { name: /^next question$/i }).click();
    }
  }
  await page.getByRole('button', { name: /^review & submit$/i }).click();
  const diagnosticSubmit = responseFor(page, 'POST', /\/learners\/[^/]+\/diagnostic$/);
  await page.getByRole('button', { name: /^confirm & submit diagnostic$/i }).click();
  const diagnosticResult = await diagnosticSubmit;
  expect(diagnosticResult.status()).toBe(200);
  expect((await diagnosticResult.json()).profile.summary.observed_count).toBe(12);

  await primaryNav.getByRole('button', { name: /^concept map$/i }).click();
  const mapNode = page.locator('.react-flow__node[data-id="prog_basics"]');
  await mapNode.waitFor({ state: 'visible' });
  await mapNode.click();
  const drawer = page.getByRole('dialog', { name: /concept inspector: programming basics/i });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('heading', { name: /prerequisites/i })).toBeVisible();
  const practiceLoad = responseFor(page, 'GET', /\/learners\/[^/]+\/practice\/next$/);
  await drawer.getByRole('button', { name: /^practice programming basics$/i }).click();
  const practice = await practiceLoad;
  expect(practice.status()).toBe(200);
  const { question } = (await practice.json()) as { question: Question };
  expect(question.concept_id).toBe('prog_basics');
  await answerQuestion(page, question);
  const practiceSubmit = responseFor(page, 'POST', /\/learners\/[^/]+\/assess\/answer$/);
  await page.getByRole('button', { name: /^check answer$/i }).click();
  const practiceResult = await practiceSubmit;
  expect(practiceResult.status()).toBe(200);
  const feedback = await practiceResult.json();
  expect(feedback.is_correct).toBe(true);
  expect(feedback.bkt_after).toBeGreaterThan(feedback.bkt_before);
  await expect(page.getByText(feedback.solution_explanation, { exact: true })).toBeVisible();

  await primaryNav.getByRole('button', { name: /^sandbox$/i }).click();
  await page.getByLabel(/attempt log json/i).fill(
    readFixture('../../data/fixtures/sample_single_replay.json'),
  );
  const replaySubmit = responseFor(page, 'POST', /\/api\/v1\/sandbox\/replay$/);
  await page.getByRole('button', { name: /^run replay$/i }).click();
  expect((await replaySubmit).status()).toBe(200);
  await expect(page.getByRole('heading', { name: /replay trace/i })).toBeVisible();
});
