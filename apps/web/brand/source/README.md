# Banner source

`brand/banner.png` and `brand/banner.gif` are photographs of this website, built and run again
each time, with its sign-up form used once.

`build.js` starts a throwaway PostgreSQL loaded with the database's `init.sql` and the one problem
in `sample-problem.sql`, the server in `apps/server` and a production build of this website, all on 127.0.0.1. It stops them and deletes the database afterwards, also
when you interrupt it. Every setting is a made-up value, no mail is sent, and
`zerobounce-stand-in.js` answers the email check in place of the paid ZeroBounce service.

It needs [Flox](https://flox.dev) (the Node.js and pnpm that build both), PostgreSQL
(`initdb`, `postgres`, `createdb`, `psql`), Node.js 22.12 or newer to run the script itself, ffmpeg,
`lsof` and a headless Chrome. It finds the one `npx playwright install chromium-headless-shell`
installs; set `CHROME` to use another.

From this folder:

```bash
npm ci
npm run build
```

The company logos are kept out of the pictures. The build stops if one, a price or an email address
written on the page would be photographed, or if the home page's sample frame does not show the
problem in `sample-problem.sql`.

Banner: 1600 x 800, shown 800 wide. Colors: paper FFCDB8, ink 17121F,
violet 5145DD. Badges in the README: flat-square, label 17121F, value and logo FFCDB8.

`assets/avatar.png` is the Daily Coding Problem organisation's avatar. The Geist Mono and Libre
Franklin fonts are under the SIL Open Font License, in `assets/OFL.txt` and
`assets/LibreFranklin-OFL.txt`.
