import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { tidyName, isSeatingChart, parseChart, pickSheet, applyCorrections } from '../scripts/import-guests.mjs';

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

describe('choosing a sheet', () => {
  const seated = [{ name: 'A', table: '1' }];
  const sheet = (name, guests = seated) => ({ sheet: name, guests });

  test('ignores sheets with no guests or no table numbers', () => {
    const r = pickSheet([sheet('WEDDING', [{ name: 'A', table: null }]), sheet('Wedding chart'), sheet('Wedding empty', [])]);
    assert.equal(r.use.sheet, 'Wedding chart');
    assert.equal(r.skipped.length, 2);
  });

  test('prefers the final arrangement over drafts', () => {
    const r = pickSheet([sheet('Wedding - Table Arrangement'), sheet('Wedding Final Table Arrangement')]);
    assert.equal(r.use.sheet, 'Wedding Final Table Arrangement');
  });

  test('changes nothing when it cannot tell which sheet is meant', () => {
    const r = pickSheet([sheet('Wedding v1'), sheet('Wedding v2')]);
    assert.equal(r.use, undefined);
    assert.match(r.error, /--sheet/);
    assert.equal(pickSheet([sheet('Homecoming', [])]).use, undefined);
  });

  test('--sheet picks a sheet by name', () => {
    assert.equal(pickSheet([sheet('Wedding v1'), sheet('Wedding v2')], ['wedding v1']).use.sheet, 'Wedding v1');
  });
});

describe('corrections', () => {
  const H = ['Table No', 'Guest Name', null, 'Table No', 'Guest Name', null];
  const guests = parseChart([H, [35, 'Mr. Dhanushka Kumara', null, 44, 'Mr. Dhanushka Kumara', null]], 'wedding');
  const fix = { remove: 'Mr. Dhanushka Kumara', table: '35', why: 'moved to 44' };

  test('removes a confirmed duplicate and drops its warning', () => {
    const fixed = applyCorrections(guests, [fix], 'wedding');
    assert.deepEqual(fixed.map((g) => g.table), ['44']);
    assert.ok(!fixed[0].id.includes('-'), 'the remaining entry gets its plain id');
    assert.ok(!fixed.notes.some((n) => n.includes('listed at tables')));
  });

  test('reports a correction the spreadsheet no longer needs', () => {
    const fixed = applyCorrections(applyCorrections(guests, [fix], 'wedding'), [fix], 'wedding');
    assert.ok(fixed.notes.some((n) => n.includes('no longer matches')));
  });

  test('adds a guest the spreadsheet is missing, next to their table-mates', () => {
    const add = { add: 'Ms.Rebecca Jayasundara', table: '35', why: 'late addition' };
    const fixed = applyCorrections(guests, [add], 'wedding');
    assert.deepEqual(fixed.map((g) => [g.name, g.table]), [
      ['Mr. Dhanushka Kumara', '35'],
      ['Ms. Rebecca Jayasundara', '35'],
      ['Mr. Dhanushka Kumara', '44'],
    ]);
    assert.ok(fixed[1].id, 'the added guest gets an id');
    const again = applyCorrections(fixed, [add], 'wedding');
    assert.equal(again.length, 3, 'never added twice');
    assert.ok(again.notes.some((n) => n.includes('already in the spreadsheet')));
  });
});
