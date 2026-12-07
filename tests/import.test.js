import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { tidyName, isSeatingChart, parseChart } from '../scripts/import-guests.mjs';

describe('tidyName', () => {
  test('spaces and punctuates titles consistently', () => {
    assert.equal(tidyName('Mr.Asanka Kodithuwakku'), 'Mr. Asanka Kodithuwakku');
    assert.equal(tidyName('Mr& Mrs.Nelum Kodithuwakku'), 'Mr. & Mrs. Nelum Kodithuwakku');
    assert.equal(tidyName('Mr  Lakshan Kodithuwakku'), 'Mr. Lakshan Kodithuwakku');
    assert.equal(tidyName('Mrs.  Bandula Sirisoma'), 'Mrs. Bandula Sirisoma');
    assert.equal(tidyName('Miss. Kithmi'), 'Miss. Kithmi');
  });

  test('capitalises names typed in lower case, and leaves initials alone', () => {
    assert.equal(tidyName('Mr. Dinal withanage'), 'Mr. Dinal Withanage');
    assert.equal(tidyName('Mrs. D.S.P. Rajakaruna'), 'Mrs. D.S.P. Rajakaruna');
    assert.equal(tidyName('Mrinal Perera'), 'Mrinal Perera');
  });
});

describe('seating chart', () => {
  const H = ['Table No', 'Guest Name', null, 'Table No', 'Guest Name', null];
  const rows = [
    ['Wedding Day Guest List', null, null, null, null, null],
    H,
    [1, 'Mr. Moji Jayamaha & Family', null, 2, 'For Band', null],
    [null, 'Mr. Moji Jayamaha & Family', 4, null, null, 6],
    [null, 'Mrs. Devika Subasinghe', null, null, null, null],
    [null, 'Daughter of Devika', null, null, null, null],
    H,
    [3, 'Mr.Kasun Perera', null, 4, 'Mr. Kasun Perera', null],
    [null, null, 2, null, null, 1],
  ];
  const guests = parseChart(rows, 'wedding');

  test('is recognised from its header row', () => {
    assert.ok(isSeatingChart(rows));
    assert.ok(!isSeatingChart([['No.', 'Name / Relation', 'Quantity']]));
  });

  test('turns repeated seats into one party and skips non-guests', () => {
    assert.deepEqual(
      guests.map(({ name, party, table }) => [name, party, table]),
      [
        ['Mr. Moji Jayamaha & Family', 2, '1'],
        ['Mrs. Devika Subasinghe', undefined, '1'],
        ['Mr. Kasun Perera', undefined, '3'],
        ['Mr. Kasun Perera', undefined, '4'],
      ],
    );
  });

  test('gives the same name at two tables different ids', () => {
    const [a, b] = guests.filter((g) => g.name === 'Mr. Kasun Perera');
    assert.notEqual(a.id, b.id);
  });

  test('reports seat counts that do not match, reserved tables and duplicates', () => {
    assert.deepEqual(guests.notes, [
      'table 2: reserved for band, not published',
      'table 3: 1 name listed but the seat count says 2',
      '"Mr. Kasun Perera" is listed at tables 3 and 4; guests will see both and choose',
    ]);
  });
});
