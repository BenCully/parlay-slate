import assert from 'node:assert/strict';
import test from 'node:test';
import { stripTracking } from '../shared/share-link.js';
import { assertPublicHost, assertShareUrl, isPrivateAddress, ShareUrlError, targetFromPaste, unwrapShare } from '../intelligence/url-guard.js';

const SAMPLE = 'Check out this bet I placed on Hard Rock Bet! https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock://betslip/891421064219984292,8524803380690944416&utm_source=sms';

test('a noisy share message keeps the book url and drops tracking', () => {
  const target = targetFromPaste(SAMPLE);
  assert.equal(target.book, 'hardrock');
  assert.equal(target.href.includes('utm_source'), false);
  assert.equal(target.deepLink, 'hardrock://betslip/891421064219984292,8524803380690944416');
  assert.equal(stripTracking('https://sportsbook.draftkings.com/social/post/6f63ed06-4ea0-440c-a1d2-6f6c7115cef7?slipAdd&af_click=1').search.includes('af_click'), false);
});

test('a hardrock deep link is parsed and not treated as a request', () => {
  const target = targetFromPaste('hardrock://betslip/891421064219984292,8524803380690944416');
  assert.equal(target.book, 'hardrock');
  assert.equal(target.href.startsWith('hardrock://'), true);
});

test('share urls reject private hosts, ports, and other sites', async () => {
  assert.throws(() => assertShareUrl('http://share.hardrock.bet/bet'), ShareUrlError);
  assert.throws(() => assertShareUrl('https://user:pass@sportsbook.draftkings.com/social/post/6f63ed06-4ea0-440c-a1d2-6f6c7115cef7'), ShareUrlError);
  assert.throws(() => assertShareUrl('https://sportsbook.draftkings.com:8443/social/post/6f63ed06-4ea0-440c-a1d2-6f6c7115cef7'), ShareUrlError);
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
  await assert.rejects(() => assertPublicHost('share.hardrock.bet', async () => ['127.0.0.1']), ShareUrlError);
  await assert.rejects(() => assertPublicHost('sportsbook.fanduel.com', async () => ['192.168.1.9']), ShareUrlError);
});

test('redirects stop when the next host is not a sportsbook', async () => {
  await assert.rejects(() => unwrapShare('https://share.hardrock.bet/Pt0T/bet', async () => ({
    url: 'https://share.hardrock.bet/Pt0T/bet',
    status: 302,
    location: 'https://evil.example/steal',
    body: null,
  }), async () => ['8.8.8.8']), ShareUrlError);
});
