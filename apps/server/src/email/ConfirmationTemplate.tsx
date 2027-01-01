import { Body, Button, Column, Container, Head, Html, Preview, Row, Section, Text, Heading } from '@react-email/components';
import { Header, PHONE_STYLES } from './EmailTemplate.js';
import { colors, fonts } from './theme.js';

const text = { margin: '16px 0 0', fontSize: '16px', lineHeight: '24px' };

/** Asks the owner of an address to confirm a sign-up. */
export const ConfirmationTemplate = ({ confirmUrl, hours }: { confirmUrl: string; hours: number }) => (
	<Html lang="en">
		<Head>
			<title>Confirm your email address</title>
			<meta name="color-scheme" content="light" />
			<meta name="supported-color-schemes" content="light" />
			<style dangerouslySetInnerHTML={{ __html: PHONE_STYLES }} />
		</Head>
		<Body style={{ margin: 0, backgroundColor: colors.white, color: colors.ink, fontFamily: fonts.sans }}>
			<Preview>One more step before your first coding problem.</Preview>
			<Container style={{ maxWidth: '640px', width: '100%', backgroundColor: colors.white }}>
				<Header />
				<Section>
					<Row>
						<Column className="side" style={{ padding: '0 40px 40px' }}>
							<Heading as="h1" style={{ margin: '32px 0 0', fontSize: '30px', lineHeight: '36px', fontWeight: 700 }}>
								Confirm your email address
							</Heading>
							<Text style={text}>
								Someone, we hope you, signed up this address for one coding problem a day. Confirm it to start.
							</Text>
							<Button
								className="button"
								href={confirmUrl}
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
								Confirm my email address
							</Button>
							<Text style={{ ...text, marginTop: '24px', color: colors.muted }}>
								The link works for {hours} hours. If you did not sign up, ignore this email: no problem is sent unless
								the address is confirmed.
							</Text>
						</Column>
					</Row>
				</Section>
			</Container>
		</Body>
	</Html>
);
