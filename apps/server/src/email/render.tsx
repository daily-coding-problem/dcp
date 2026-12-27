import { render } from '@react-email/render';
import type { Problem } from '../problems.js';
import { EmailTemplate } from './EmailTemplate.js';

/** The whole email as HTML. With a solution it explains the problem, and without one it asks it. */
export async function renderEmail(problem: Problem, solution?: string, unsubscribeUrl?: string): Promise<string> {
	const html = await render(<EmailTemplate problem={problem} solution={solution} unsubscribeUrl={unsubscribeUrl} />);
	// render() writes an XHTML doctype of its own, and an email must have only one.
	return `<!DOCTYPE html>${html.replace(/^<!DOCTYPE[^>]*>/i, '')}`;
}
