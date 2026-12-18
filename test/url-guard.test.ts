import assert from 'node:assert/strict';
import test from 'node:test';
import { assertTailnetBase } from '../decisions/judge.js';
import {
  assertPublicHost,
  assertShareUrl,
  isPrivateAddress,
  isTailnetAddress,
  ShareUrlError,
  targetFromPaste,
  unwrapShare,
} from '../intelligence/url-guard.js';
import { stripTracking } from '../shared/share-link.js';

const SAMPLE =
  'Check out this bet I placed on Hard Rock Bet! https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock://betslip/891421064219984292,8524803380690944416&utm_source=sms';

test('a noisy share message keeps the book url and drops tracking', () => {
  const target = targetFromPaste(SAMPLE);
  assert.equal(target.book, 'hardrock');
  assert.equal(target.href.includes('utm_source'), false);
  assert.equal(target.deepLink, 'hardrock://betslip/891421064219984292,8524803380690944416');
  assert.equal(
    stripTracking(
      'https://sportsbook.draftkings.com/social/post/6f63ed06-4ea0-440c-a1d2-6f6c7115cef7?slipAdd&af_click=1',
    ).search.includes('af_click'),
    false,
  );
});

test('a share url that carries the deep link encoded still names the slip', () => {
  const target = targetFromPaste(
    'https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock%3A%2F%2Fbetslip%2F891421064219984292%2C8524803380690944416%2C2171092886297379214%2C1721086519627874728',
  );
  assert.equal(target.book, 'hardrock');
  assert.equal(
    target.deepLink,
    'hardrock://betslip/891421064219984292,8524803380690944416,2171092886297379214,1721086519627874728',
  );
});

test('a hardrock deep link is parsed and not treated as a request', () => {
  const target = targetFromPaste('hardrock://betslip/891421064219984292,8524803380690944416');
  assert.equal(target.book, 'hardrock');
  assert.equal(target.href.startsWith('hardrock://'), true);
});

test('share urls reject private hosts, ports, and other sites', async () => {
  assert.throws(() => assertShareUrl('http://share.hardrock.bet/bet'), ShareUrlError);
  assert.throws(
    () =>
      assertShareUrl('https://user:pass@sportsbook.draftkings.com/social/post/6f63ed06-4ea0-440c-a1d2-6f6c7115cef7'),
    ShareUrlError,
  );
  assert.throws(
    () => assertShareUrl('https://sportsbook.draftkings.com:8443/social/post/6f63ed06-4ea0-440c-a1d2-6f6c7115cef7'),
    ShareUrlError,
  );
  assert.throws(() => assertShareUrl('https://127.0.0.1/slip'), ShareUrlError);
  assert.throws(() => assertShareUrl('https://evil.example/slip'), ShareUrlError);
  assert.equal(isPrivateAddress('10.1.1.1'), true);
  assert.equal(isPrivateAddress('8.8.8.8'), false);
  assert.equal(isPrivateAddress('100.64.0.1'), true);
  assert.equal(isPrivateAddress('100.127.255.255'), true);
  assert.equal(isPrivateAddress('100.128.0.1'), false);
  assert.equal(isPrivateAddress('192.0.0.8'), true);
  assert.equal(isPrivateAddress('192.0.1.1'), false);
  assert.equal(isPrivateAddress('198.18.0.1'), true);
  assert.equal(isPrivateAddress('198.19.1.1'), true);
  assert.equal(isPrivateAddress('224.0.0.1'), true);
  assert.equal(isPrivateAddress('255.255.255.255'), true);
  assert.equal(isPrivateAddress('::'), true);
  assert.equal(isPrivateAddress('ff02::1'), true);
  assert.equal(isPrivateAddress('fec0::1'), true);
  assert.equal(isPrivateAddress('64:ff9b::1'), true);
  assert.throws(() => assertShareUrl('https://evil.draftkings.com/slip'), ShareUrlError);
  assert.doesNotThrow(() => assertShareUrl('https://sportsbook.draftkings.com/social'));
  assert.doesNotThrow(() => assertShareUrl('https://www.il.betmgm.com/en/sports?options=1-2-3'));
  assert.throws(
    () => assertShareUrl('https://share.betmgm.com/abc123'),
    (error: unknown) => {
      assert.ok(error instanceof ShareUrlError);
      assert.match(error.message, /www\.il\.betmgm\.com/);
      return true;
    },
  );
  assert.throws(() => assertShareUrl('https://evil.betmgm.com/slip'), ShareUrlError);
  await assert.rejects(() => assertPublicHost('share.hardrock.bet', async () => ['127.0.0.1']), ShareUrlError);
  await assert.rejects(() => assertPublicHost('sportsbook.fanduel.com', async () => ['192.168.1.9']), ShareUrlError);
});

test('link-local and 6to4 follow the address, and a mapped public address is not private', () => {
  assert.equal(isPrivateAddress('fe80::1'), true);
  assert.equal(isPrivateAddress('fe81::1'), true);
  assert.equal(isPrivateAddress('fea0::1'), true);
  assert.equal(isPrivateAddress('febf::1'), true);
  assert.equal(isPrivateAddress('fe7f::1'), false);
  assert.equal(isPrivateAddress('2002:a9fe:a9fe::'), true);
  assert.equal(isPrivateAddress('2002:a00:1::'), true);
  assert.equal(isPrivateAddress('2002:808:808::'), false);
  assert.equal(isPrivateAddress('::ffff:8.8.8.8'), false);
  assert.equal(isPrivateAddress('::ffff:808:808'), false);
  assert.equal(isPrivateAddress('::ffff:10.0.0.1'), true);
  assert.equal(isPrivateAddress('::ffff:a00:1'), true);
  assert.equal(isTailnetAddress('::ffff:808:808'), false);
  assert.equal(isTailnetAddress('::ffff:a00:1'), true);
  assert.equal(isTailnetAddress('64:ff9b::8.8.8.8'), false);
  assert.equal(isTailnetAddress('64:ff9b::808:808'), false);
  assert.equal(isTailnetAddress('2002:a00:1::'), false);
  assert.equal(isTailnetAddress('100.64.0.1'), true);
  assert.equal(isTailnetAddress('fd7a:115c:a1e0::1'), true);
  assert.equal(isTailnetAddress('8.8.8.8'), false);
});

test('a mapped public address and nat64 are not an autojev target', async () => {
  await assert.rejects(() => assertTailnetBase('http://[::ffff:8.8.8.8]/v1'), /AUTOJEV_URL/);
  await assert.rejects(() => assertTailnetBase('http://[::ffff:808:808]/v1'), /AUTOJEV_URL/);
  await assert.rejects(() => assertTailnetBase('http://[64:ff9b::8.8.8.8]/v1'), /AUTOJEV_URL/);
  await assert.rejects(() => assertTailnetBase('http://8.8.8.8/v1'), /AUTOJEV_URL/);
  await assert.rejects(
    () => assertTailnetBase('http://model.example/v1', async () => [{ address: '::ffff:808:808' }]),
    /AUTOJEV_URL/,
  );
  await assert.rejects(
    () => assertTailnetBase('http://model.example/v1', async () => [{ address: '64:ff9b::8.8.8.8' }]),
    /AUTOJEV_URL/,
  );
  await assert.rejects(
    () => assertTailnetBase('http://box.tailnet.ts.net/v1', async () => [{ address: '::ffff:8.8.8.8' }]),
    /AUTOJEV_URL/,
  );
  assert.equal(await assertTailnetBase('http://100.64.0.8/v1'), 'http://100.64.0.8/v1');
  assert.equal(await assertTailnetBase('http://[::ffff:10.0.0.1]/v1/'), 'http://[::ffff:10.0.0.1]/v1');
  assert.equal(await assertTailnetBase('http://[::ffff:a00:1]/v1'), 'http://[::ffff:a00:1]/v1');
  assert.equal(
    await assertTailnetBase('http://box.tailnet.ts.net/v1/', async () => [{ address: '100.64.0.8' }]),
    'http://box.tailnet.ts.net/v1',
  );
  assert.equal(
    await assertTailnetBase('http://box.tailnet.ts.net/v1/', async () => {
      throw new Error('ENOTFOUND');
    }),
    'http://box.tailnet.ts.net/v1',
  );
});

test('redirects stop when the next host is not a sportsbook', async () => {
  await assert.rejects(
    () =>
      unwrapShare(
        'https://share.hardrock.bet/Pt0T/bet',
        async () => ({
          url: 'https://share.hardrock.bet/Pt0T/bet',
          status: 302,
          location: 'https://evil.example/steal',
          body: null,
        }),
        async () => ['8.8.8.8'],
      ),
    ShareUrlError,
  );
});
