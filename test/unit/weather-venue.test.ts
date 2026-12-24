import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { matchVenues } from '../../weather/venue.js';

const root = new URL('../fixtures/weather/', import.meta.url);

function load(name: string) {
  return JSON.parse(readFileSync(new URL(name, root), 'utf8')) as unknown;
}

test('an outdoor NFL venue comes from the event, including coordinates in the table', () => {
  const [place] = matchVenues(load('espn-nfl-scoreboard-venues.json'), [
    { eventId: 'bears', home: 'Chicago Bears', away: 'Green Bay Packers', commence: '2026-12-27T18:30:00Z' },
  ]);
  assert.ok(place);
  assert.equal(place.venueId, '3933');
  assert.equal(place.venueName, 'Soldier Field');
  assert.equal(place.indoor, false);
  assert.equal(place.neutralSite, false);
  assert.equal(place.coordsSource, 'table');
  assert.equal(place.lat, 41.8623);
  assert.equal(place.reason, null);
});

test('a dome venue is recorded and a team-name miss is not guessed', () => {
  const places = matchVenues(load('espn-nfl-scoreboard-venues.json'), [
    { eventId: 'colts', home: 'Indianapolis Colts', away: 'Cincinnati Bengals', commence: '2026-12-27T21:20:00Z' },
    { eventId: 'miss', home: 'Dallas Cowboys', away: 'New York Giants', commence: '2026-12-27T21:20:00Z' },
  ]);
  assert.equal(places[0]?.venueId, '3812');
  assert.equal(places[0]?.indoor, true);
  assert.equal(places[0]?.entry?.roof, 'retractable');
  assert.equal(places[1]?.reason, 'venue-not-found');
  assert.equal(places[1]?.venueId, null);
});

test('a neutral-site bowl uses the event venue, not a home stadium', () => {
  const [place] = matchVenues(load('espn-ncaaf-neutral-venues.json'), [
    { eventId: 'bowl', home: 'Alabama Crimson Tide', away: 'Michigan Wolverines', commence: '2026-12-31T21:30:00Z' },
  ]);
  assert.ok(place);
  assert.equal(place.neutralSite, true);
  assert.equal(place.venueName, 'Caesars Superdome');
  assert.equal(place.entry?.roof, 'dome');
});

test('a soccer scoreboard without an indoor flag stays outdoor', () => {
  const [place] = matchVenues(load('espn-epl-scoreboard-venues.json'), [
    { eventId: 'epl', home: 'Liverpool', away: 'Arsenal', commence: '2026-12-26T15:00:00Z' },
  ]);
  assert.ok(place);
  assert.equal(place.indoor, false);
  assert.equal(place.venueName, 'Anfield');
  assert.equal(place.country, 'GB');
});
