import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { api, authorized, knownBug, newProblem, newSubscriber, sql, useSystem } from './support.mjs';

useSystem();
const refused = (response) => assert.ok([401, 403].includes(response.status), `${response.url} answered ${response.status}`);
const visitors = { 'no token': {}, 'a wrong token': { authorization: 'Bearer wrong' }, 'an empty token': { authorization: 'Bearer ' } };

describe('Access', () => {
	for (const [who, headers] of Object.entries(visitors)) {
		test(`a caller with ${who} cannot run a job or change a problem or plan`, async () => {
			const { id, slug } = newProblem();
			const body = { title: 'Changed', slug, name: 'Changed' };
			for (const job of ['send_daily_coding_problems', 'generate_unsubscribe_token', 'anonymize_user_data_cleanup']) {
				refused(await api(`/jobs/cron/run/${job}`, { headers }));
			}
			refused(await api(`/problems/${slug}`, { method: 'PUT', headers, body }));
			refused(await api('/problems', { method: 'POST', headers, body }));
			refused(await api('/study-plans', { method: 'POST', headers, body }));
			assert.notEqual(sql('select title from leetcode.problems where id = :id', { id }), 'Changed');
		});
	}

	test('subscriber records are served to nobody, not even with the token', async () => {
		const { email } = newSubscriber({ plans: [] });
		for (const headers of [{}, authorized]) {
			for (const path of ['/users', '/users/premium', `/users/${email}`]) {
				const response = await api(path, { headers });
				assert.ok([401, 403, 404].includes(response.status), `${path} answered ${response.status}`);
				// A refusal may repeat the address asked for, but nothing stored with it.
				assert.ok(!(await response.text()).includes('Europe/Paris'));
			}
		}
	});

	test('visitors can read problems and study plans', async () => {
		const { slug, title } = newProblem();
		assert.equal((await (await api(`/problems/${slug}`)).json()).title, title);
		assert.equal((await api('/study-plans')).status, 200);
	});

	test('an unknown job is refused', async () => {
		assert.equal((await api('/jobs/cron/run/no_such_job', { headers: authorized })).status, 400);
	});

	knownBug('visitors cannot read a premium solution', 'the public problem address includes the stored solution', async () => {
		const { slug, title } = newProblem({ solution: 'The paid answer' });
		const answer = await (await api(`/problems/${slug}`)).text();
		if (!answer.includes(title)) throw new Error('the problem itself was not served');
		assert.ok(!answer.includes('The paid answer'), 'the solution was served');
	});
});
