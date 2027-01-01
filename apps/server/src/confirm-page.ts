const page = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - Daily Coding Problem</title>
<style>
body { font-family: system-ui, sans-serif; max-width: 28rem; margin: 4rem auto; padding: 0 1rem; }
button { font: inherit; padding: .6rem 1.2rem; cursor: pointer; }
</style>
</head>
<body>
${body}
</body>
</html>
`;

// A mail scanner opens every link it sees, so a visit only shows this page and the button does the work.
// The form has no action, which posts back to the address opened, token included, without repeating it.
export const CONFIRM_PAGE = page(
	'Confirm your email',
	`<h1>Confirm your email address</h1>
<p>Confirm that this address is yours and that you want one coding problem a day.</p>
<form method="post">
<button type="submit">Confirm my email address</button>
</form>`,
);

export const CONFIRMED_PAGE = page(
	'Subscribed',
	`<h1>You are subscribed</h1>
<p>Your first problem comes with the next daily email.</p>`,
);

export const LINK_EXPIRED_PAGE = page(
	'Link no longer works',
	`<h1>This link no longer works</h1>
<p>If you already confirmed, you are subscribed and have nothing else to do. If not, sign up again to get a new link.</p>`,
);
