import { render } from '@react-email/render';
import type { ReactElement } from 'react';
import type { Problem } from '../problems.js';
import { ConfirmationTemplate } from './ConfirmationTemplate.js';
import { EmailTemplate } from './EmailTemplate.js';

/** The whole email as HTML. With a solution it explains the problem, and without one it asks it. */
export const renderEmail = (problem: Problem, solution?: string, unsubscribeUrl?: string): Promise<string> =>
	toHtml(<EmailTemplate problem={problem} solution={solution} unsubscribeUrl={unsubscribeUrl} />);

export const renderConfirmation = (confirmUrl: string, hours: number): Promise<string> =>
	toHtml(<ConfirmationTemplate confirmUrl={confirmUrl} hours={hours} />);

async function toHtml(email: ReactElement) {
	const html = await render(email);
	// render() writes an XHTML doctype of its own, and an email must have only one.
	return `<!DOCTYPE html>${html.replace(/^<!DOCTYPE[^>]*>/i, '')}`;
}
