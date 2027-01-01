import { Body, Button, Column, Container, Head, Heading, Hr, Html, Img, Link, Preview, Row, Section, Text } from '@react-email/components';
import type { ReactNode } from 'react';
import type { Problem } from '../problems.js';
import { styleContent, summarize } from './content.js';
import { colors, fonts } from './theme.js';

const LOGO = 'https://raw.githubusercontent.com/daily-coding-problem/.github/main/assets/brand/avatar.png';

// Only improves phones: a mail app that ignores it shows the same email with wider sides
export const PHONE_STYLES =
	'@media (max-width:480px){.side{padding-left:20px!important;padding-right:20px!important}.button{display:block!important;text-align:center!important}.code{font-size:12px!important;line-height:19px!important}}';

interface EmailProps {
	problem: Problem;
	solution?: string | undefined;
	unsubscribeUrl?: string | undefined;
}

/**
 * When changing it, keep the HTML under 102 KB, where Gmail cuts an email off, text contrast at 4.5:1 or more, and the
 * email readable with its pictures blocked. Resend makes the plain-text version from the HTML.
 */
export const EmailTemplate = ({ problem, solution, unsubscribeUrl }: EmailProps) => {
	const { title } = problem;
	const content = problem.content ?? '';

	return (
		<Html lang="en">
			<Head>
				<title>{title}</title>
				<meta name="color-scheme" content="light" />
				<meta name="supported-color-schemes" content="light" />
				<style dangerouslySetInnerHTML={{ __html: PHONE_STYLES }} />
			</Head>
			<Body style={{ margin: 0, backgroundColor: colors.white, color: colors.ink, fontFamily: fonts.sans }}>
				<Preview>{solution ? `How to solve ${title}, step by step.` : summarize(content)}</Preview>
				<Container style={{ maxWidth: '640px', width: '100%', backgroundColor: colors.white }}>
					<Header />
					{solution ? (
						<Solution problem={problem} solution={styleContent(solution, 2)} content={styleContent(content, 3)} />
					) : (
						<Question problem={problem} content={styleContent(content, 2)} />
					)}
					<Footer unsubscribeUrl={unsubscribeUrl} />
				</Container>
			</Body>
		</Html>
	);
};

export const Header = () => (
	<Section>
		<Row>
			<Column className="side" style={{ padding: '28px 40px 0' }}>
				<table role="presentation" cellPadding="0" cellSpacing="0" border={0}>
					<tbody>
						<tr>
							<td style={{ width: '40px' }}>
								<Img src={LOGO} width="40" height="40" alt="" />
							</td>
							<td style={{ paddingLeft: '12px', fontSize: '16px', lineHeight: '22px', fontWeight: 700 }}>Daily Coding Problem</td>
						</tr>
					</tbody>
				</table>
			</Column>
		</Row>
	</Section>
);

const Title = ({ children, details }: { children: ReactNode; details: string }) => (
	<>
		<Heading as="h1" style={{ margin: '32px 0 0', fontSize: '30px', lineHeight: '36px', fontWeight: 700 }}>
			{children}
		</Heading>
		{details && <Text style={{ margin: '8px 0 0', fontSize: '16px', lineHeight: '24px', color: colors.muted }}>{details}</Text>}
	</>
);

const LeetCodeButton = ({ href, children }: { href: string | null; children: ReactNode }) => (
	<Button
		className="button"
		href={href ?? undefined}
		style={{
			boxSizing: 'border-box',
			marginTop: '24px',
			padding: '13px 24px',
			backgroundColor: colors.violet,
			color: colors.white,
			fontSize: '16px',
			lineHeight: '22px',
			fontWeight: 700,
			textDecoration: 'none',
		}}
	>
		{children}
	</Button>
);

const Question = ({ problem, content }: { problem: Problem; content: string }) => (
	<Section>
		<Row>
			<Column className="side" style={{ padding: '0 40px' }}>
				<Title details={[problem.difficulty, problem.questionId && `LeetCode problem ${problem.questionId}`].filter(Boolean).join(', ')}>
					{problem.title}
				</Title>
				<LeetCodeButton href={problem.link}>Solve on LeetCode</LeetCodeButton>
				<div style={{ paddingTop: '12px' }} dangerouslySetInnerHTML={{ __html: content }} />
			</Column>
		</Row>
	</Section>
);

const Solution = ({ problem, solution, content }: { problem: Problem; solution: string; content: string }) => (
	<Section>
		<Row>
			<Column className="side" style={{ padding: '0 40px' }}>
				<Title details={[problem.difficulty, problem.topics?.length && `Topics: ${problem.topics.join(', ')}`].filter(Boolean).join('. ')}>
					{`How to solve ${problem.title}`}
				</Title>
				<div dangerouslySetInnerHTML={{ __html: solution }} />
				<LeetCodeButton href={problem.link}>Try it on LeetCode</LeetCodeButton>
				<Hr style={{ margin: '40px 0 0', border: 0, borderTop: `1px solid ${colors.line}` }} />
				<Heading as="h2" style={{ margin: '32px 0 0', fontSize: '22px', lineHeight: '28px', fontWeight: 700 }}>
					The problem
				</Heading>
				<div dangerouslySetInnerHTML={{ __html: content }} />
			</Column>
		</Row>
	</Section>
);

// The padding makes the link 44px high, enough for a finger
const linkStyle = { display: 'inline-block', padding: '11px 0', color: colors.muted, textDecoration: 'underline' };

const Footer = ({ unsubscribeUrl }: { unsubscribeUrl: string | undefined }) => (
	<Section style={{ marginTop: '40px', borderTop: `1px solid ${colors.line}` }}>
		<Row>
			<Column className="side" style={{ padding: '24px 40px' }}>
				<Text style={{ margin: 0, fontSize: '14px', lineHeight: '22px', color: colors.muted }}>
					You get this email because you signed up for one coding problem a day.
					<br />
					{unsubscribeUrl ? (
						<Link rel="unsubscribe" href={unsubscribeUrl} style={linkStyle}>
							Unsubscribe
						</Link>
					) : (
						<Link href="#" style={linkStyle}>
							Unsubscribe
						</Link>
					)}
				</Text>
			</Column>
		</Row>
	</Section>
);
