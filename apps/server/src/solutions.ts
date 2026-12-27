import { marked } from 'marked';
import type { Ask } from './ai.js';
import type { Problem, Problems } from './problems.js';

const INSTRUCTIONS = `You are a skilled software engineer who has passed many coding interviews and helps others prepare for theirs.
A software engineer with a few years of experience is preparing for a coding interview. Explain how to solve the practice question they give you.`;

/** Writes a missing solution. Make one for each mailing: subscribers who are due the same solution then share one attempt. */
export class Solutions {
	private readonly attempts = new Map<number, Promise<string>>();

	constructor(
		private readonly problems: Problems,
		private readonly ask: Ask,
	) {}

	/** The solution as HTML. Written once, then stored for everyone. */
	async of(problem: Problem): Promise<string> {
		if (problem.solution?.trim()) return problem.solution;
		let attempt = this.attempts.get(problem.id);
		if (!attempt) {
			attempt = this.write(problem);
			this.attempts.set(problem.id, attempt);
		}
		return attempt;
	}

	private async write(problem: Problem) {
		const solution = await marked.parse(await this.ask(INSTRUCTIONS, describe(problem)));
		await this.problems.saveSolution(problem.id, solution);
		return solution;
	}
}

function describe({ title, content, difficulty, topics, companies, hints }: Problem) {
	const list = (name: string, values: string[] | null) => (values?.length ? [`${name}: ${values.join(', ')}`] : []);
	return [
		`Problem Title: ${title}`,
		`Problem Content: ${content}`,
		`Difficulty: ${difficulty}`,
		...list('Topics', topics),
		...list('Companies', companies),
		...list('Hints', hints),
		'',
		'Write a solution in Markdown for the above problem.',
		'Include only the solution, and explain it in detail.',
	].join('\n');
}
