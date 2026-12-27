// A mail scanner opens every link it sees, so a visit only shows this page and the button does the work.
// The form has no action, which posts back to the address opened, token included, without repeating it.
export const UNSUBSCRIBE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Unsubscribe - Daily Coding Problem</title>
<style>
body { font-family: system-ui, sans-serif; max-width: 28rem; margin: 4rem auto; padding: 0 1rem; }
button { font: inherit; padding: .6rem 1.2rem; cursor: pointer; }
</style>
</head>
<body>
<h1>Unsubscribe from Daily Coding Problem?</h1>
<p>You will stop receiving the daily problem emails.</p>
<form method="post">
<button type="submit">Unsubscribe</button>
</form>
</body>
</html>
`;
