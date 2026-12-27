import type { Database } from './database.js';

export interface Problem {
	id: number;
	questionId: number | null;
	title: string;
	slug: string;
	content: string | null;
	difficulty: string | null;
	topics: string[] | null;
	companies: string[] | null;
	hints: string[] | null;
	link: string | null;
	solution: string | null;
}

export interface StudyPlan {
	id: number;
	slug: string;
	name: string;
	description: string | null;
	expectedNumberOfProblems: number | null;
}

const PROBLEM = `id, question_id as "questionId", title, slug, content, difficulty, topics, companies, hints, link, solution`;
// Some problems are imported without their text, because LeetCode shows it only to paying members.
export const HAS_TEXT = `coalesce(content, '') <> '' and coalesce(link, '') <> ''`;
const PLAN = `id, slug, name, description, expected_number_of_problems as "expectedNumberOfProblems"`;

export class Problems {
	constructor(private readonly database: Database) {}

	async all() {
		return (await this.database.query<Problem>(`select ${PROBLEM} from leetcode.problems order by id`)).rows;
	}

	byId(id: number) {
		return this.one(`select ${PROBLEM} from leetcode.problems where id = $1`, [id]);
	}

	bySlug(slug: string) {
		return this.one(`select ${PROBLEM} from leetcode.problems where slug = $1`, [slug]);
	}

	random() {
		return this.one(`select ${PROBLEM} from leetcode.problems where ${HAS_TEXT} order by random() limit 1`, []);
	}

	create(problem: Partial<Problem>) {
		return this.one(
			`insert into leetcode.problems (title, content, difficulty, topics, companies, hints, link, solution, slug, question_id)
			values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning ${PROBLEM}`,
			[...editable(problem), problem.slug, problem.questionId],
		);
	}

	update(slug: string, problem: Partial<Problem>) {
		return this.one(
			`update leetcode.problems set title = $1, content = $2, difficulty = $3, topics = $4, companies = $5, hints = $6,
			link = $7, solution = $8 where slug = $9 returning ${PROBLEM}`,
			[...editable(problem), slug],
		);
	}

	async saveSolution(id: number, solution: string) {
		await this.database.query('update leetcode.problems set solution = $2 where id = $1', [id, solution]);
	}

	async plans() {
		return (await this.database.query<StudyPlan>(`select ${PLAN} from leetcode.study_plans order by id`)).rows;
	}

	async planBySlug(slug: string) {
		return (await this.database.query<StudyPlan>(`select ${PLAN} from leetcode.study_plans where slug = $1`, [slug])).rows[0];
	}

	async createPlan(plan: Partial<StudyPlan>) {
		const { rows } = await this.database.query<StudyPlan>(
			`insert into leetcode.study_plans (slug, name, description, expected_number_of_problems)
			values ($1, $2, $3, $4) returning ${PLAN}`,
			[plan.slug, plan.name, plan.description, plan.expectedNumberOfProblems],
		);
		return rows[0];
	}

	private async one(query: string, values: unknown[]): Promise<Problem | undefined> {
		return (await this.database.query<Problem>(query, values)).rows[0];
	}
}

const editable = (problem: Partial<Problem>) => [
	problem.title,
	problem.content,
	problem.difficulty,
	problem.topics,
	problem.companies,
	problem.hints,
	problem.link,
	problem.solution,
];
