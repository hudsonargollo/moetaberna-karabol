import {
  searchLocalCatalog,
  searchKaraoke,
  checkPlayability,
  saveToCatalog,
  markQuotaExhausted,
  clearQuotaExhausted,
  isQuotaExhausted,
  SEED_CATALOG,
} from '../apps/api/dist/services/youtubeClient.js';
import { redis, RedisKeys } from '../apps/api/dist/config/redis.js';

function assert(condition, msg) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${msg}`);
    process.exit(1);
  }
  console.log(`  ✓ ${msg}`);
}

async function run() {
  console.log('--- Starting P0 YouTube API Quota & Local Catalog E2E Test ---');

  // 1. Verify Curated Seed Catalog
  console.log('\n1. Testing Curated Seed Catalog Search');
  assert(SEED_CATALOG.length >= 10, `Seed catalog has ${SEED_CATALOG.length} verified songs`);

  const kjarkasResults = await searchLocalCatalog('Kjarkas');
  assert(kjarkasResults.length >= 1, 'Found Los Kjarkas in local catalog');
  assert(kjarkasResults[0].title.toLowerCase().includes('llorando se fue'), 'Kjarkas title matched correctly');

  const queenResults = await searchLocalCatalog('Bohemian Rhapsody');
  assert(queenResults.length >= 1, 'Found Bohemian Rhapsody in local catalog');
  assert(queenResults[0].youtubeVideoId === 'fJ9rUzIMcZQ', 'Bohemian Rhapsody videoId is accurate');

  const sodaResults = await searchLocalCatalog('de musica ligera');
  assert(sodaResults.length >= 1, 'Found Soda Stereo in local catalog');

  // 2. Dynamic Learning & Saving
  console.log('\n2. Testing Dynamic Catalog Learning & Redis Persistence');
  const customSong = {
    youtubeVideoId: `test_vid_${Date.now()}`,
    title: 'Los Kjarkas - Wayayay (Karaoke Test)',
    channelTitle: 'Bolivia Karaoke Hits',
    thumbnailUrl: 'https://i.ytimg.com/vi/test/default.jpg',
  };
  await saveToCatalog([customSong]);

  const dynamicSearch = await searchLocalCatalog('Wayayay');
  assert(dynamicSearch.length >= 1, 'Found dynamically learned song in catalog');
  assert(
    dynamicSearch.some((s) => s.youtubeVideoId === customSong.youtubeVideoId),
    'Dynamic song videoId matches in search results',
  );

  // 3. Playability Checking & Bypass
  console.log('\n3. Testing Zero-Quota Playability Bypass');
  const playability = await checkPlayability([queenResults[0].youtubeVideoId, customSong.youtubeVideoId]);
  assert(playability[queenResults[0].youtubeVideoId]?.playable === true, 'Catalog song marked playable without API hit');
  assert(playability[customSong.youtubeVideoId]?.playable === true, 'Dynamic song marked playable without API hit');

  // 4. Quota Exhaustion & Graceful Degradation
  console.log('\n4. Testing Quota Exhaustion Simulation & Graceful Degradation');
  await markQuotaExhausted(60);
  assert((await isQuotaExhausted()) === true, 'Quota marked exhausted in Redis');

  // Live search while quota is exhausted should return local catalog gracefully
  const degradedResults = await searchKaraoke('Selena Como la flor');
  assert(degradedResults.length >= 1, 'Returned usable search results during quota outage');
  assert(degradedResults[0].title.toLowerCase().includes('como la flor'), 'Correct song returned from local catalog');

  // Unfamiliar search while quota exhausted falls back to top catalog hits
  const fallbackResults = await searchKaraoke('unheard random artist song');
  assert(fallbackResults.length >= 1, 'Fallback returned top popular catalog songs instead of 502/503');

  // 5. Simulated 200-Song High-Traffic Night
  console.log('\n5. Simulating 200-Song High-Traffic Venue Night (Zero Failure / Quota Exceeded Proof)');
  const sampleQueries = [
    'Bohemian Rhapsody',
    'Llorando se fue',
    'De Musica Ligera',
    'La Bamba',
    'Numb',
    'Bailando',
    'Livin On A Prayer',
    'Rayando el Sol',
    'Como la flor',
    'Despacito',
    'Lamento Boliviano',
    'Never Gonna Give You Up',
  ];

  let successCount = 0;
  for (let i = 0; i < 200; i++) {
    const q = sampleQueries[i % sampleQueries.length];
    const res = await searchKaraoke(q);
    if (res && res.length > 0 && res[0].youtubeVideoId) {
      const p = await checkPlayability([res[0].youtubeVideoId]);
      if (p[res[0].youtubeVideoId]?.playable) {
        successCount++;
      }
    }
  }
  assert(successCount === 200, `Simulated 200/200 song requests successfully resolved and verified (got ${successCount})`);

  // Cleanup
  await clearQuotaExhausted();
  await redis.del(RedisKeys.ytCatalogSong(customSong.youtubeVideoId));
  await redis.srem(RedisKeys.ytCatalogList, customSong.youtubeVideoId);

  console.log('\n🎉 ALL P0 YOUTUBE QUOTA & LOCAL CATALOG TESTS PASSED!');
  process.exit(0);
}

run().catch((err) => {
  console.error('Fatal error in quota test:', err);
  process.exit(1);
});
