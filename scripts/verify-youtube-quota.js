// Search quota rules, against a real Redis and a stand-in for YouTube (no key, no quota).
// Build shared + api first, then: REDIS_URL=redis://... npm run test:youtube
process.env.YOUTUBE_API_KEY = 'test-key';

const calls = [];
let searchFails = false;
const video = (id, title) => ({ id: { videoId: id }, snippet: { title, channelTitle: 'Sing King', thumbnails: {} } });
globalThis.fetch = async (input) => {
  const url = new URL(input);
  const resource = url.pathname.split('/').pop();
  calls.push(resource);
  if (resource === 'search') {
    if (searchFails) return new Response('{"error":{"errors":[{"reason":"quotaExceeded"}]}}', { status: 403 });
    return Response.json({ items: [video('aaaaaaaaaaa', 'Metallica - Seek and Destroy (Karaoke)')] });
  }
  const ids = url.searchParams.get('id').split(',');
  return Response.json({
    items: ids.map((id) => ({ id, status: { embeddable: true, privacyStatus: 'public', uploadStatus: 'processed' }, contentDetails: {} })),
  });
};

const yt = await import('../apps/api/dist/services/youtubeClient.js');
const { redis } = await import('../apps/api/dist/config/redis.js');

let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};
const searches = () => calls.filter((c) => c === 'search').length;

const keys = await redis.keys('yt:*');
if (keys.length) await redis.del(keys);

// more songs than the 100 the old catalog search looked at
await yt.saveToCatalog(
  Array.from({ length: 300 }, (_, i) => ({ youtubeVideoId: `song${String(i).padStart(7, '0')}`, title: `Rock Anthem ${i} (Karaoke)`, channelTitle: 'Test', thumbnailUrl: null })),
);
await yt.saveToCatalog([{ youtubeVideoId: 'bbbbbbbbbbb', title: 'Soda Stereo - De Música Ligera (Karaoke)', channelTitle: 'Test', thumbnailUrl: null }]);

check((await yt.searchLocalCatalog('anthem 299')).length === 1, 'finds any saved song, not only the first 100');
check((await yt.searchLocalCatalog('de musica ligera')).length === 1, 'accents do not matter');
check((await yt.searchLocalCatalog('soda anthem')).length === 0, 'every word must match');
check(searches() === 0, 'searching saved songs spends no YouTube search');

await yt.searchKaraoke('seek and destroy');
await yt.searchKaraoke('Seek  and Destroy');
check(searches() === 1, 'the same search asks YouTube once');
check((await redis.ttl('yt:search:seek and destroy')) > 86400 * 6, 'results are kept for a week');

searchFails = true;
const out = await yt.searchKaraoke('a song nobody has saved');
check(out.length === 0, 'out of quota offers nothing instead of unrelated songs');
check(await yt.isQuotaExhausted(), 'search marked as used up');
check(!(await yt.isQuotaExhausted('other')), 'video checks keep working');
const ttl = await redis.ttl('yt:quota_exhausted:search');
check(Math.abs(ttl - yt.secondsToQuotaReset()) < 5, `waits until midnight Pacific (${Math.round(ttl / 3600)}h)`);
const before = searches();
check((await yt.searchKaraoke('rock anthem 7')).length > 0 && searches() === before, 'saved songs still answer, without calling YouTube');
check((await redis.get('yt:search:a song nobody has saved')) === null, 'a failed search is not remembered');
check(yt.secondsToQuotaReset(new Date('2026-01-15T07:30:00Z')) === 1800, 'reset time is right half an hour before midnight PT');

const left = await redis.keys('yt:*');
if (left.length) await redis.del(left);
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
