// Preloaded into the programs build.js starts. Signing up on the website has the address checked by ZeroBounce, a paid
// service, and emails a confirmation through Resend. Both are outside this computer, so their answers are given here and
// nothing is sent.
const answers = [
  ['https://api.zerobounce.net/', 'ZeroBounce', { status: 'valid', sub_status: '' }],
  ['https://api.resend.com/', 'Resend', { id: 'stand-in' }],
];
const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const answer = answers.find(([address]) => String(input?.url ?? input).startsWith(address));
  if (!answer) return real(input, init);
  console.log(`${answer[1]} stand-in answered`);
  return Promise.resolve(Response.json(answer[2]));
};
