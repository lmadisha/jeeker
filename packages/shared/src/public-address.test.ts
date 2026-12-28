import { describe, expect, test } from 'vitest';

import { addressInText } from './public-address';

/** [address, public text, refused] */
const rows: [string, string, boolean][] = [
  ['12 Main Road', 'Meet at 12 MAIN rd.', true],
  ['Flat 4, 12 Main Road', '12 Main Rd', true],
  ['Unit 7\n12 Main Road\nGardens', '12, Main-Rd', true],
  ['12A Main Road', '12 a Main Road', true],
  ['12-14 Main Road', '12 Main Road', true],
  ['4/12 Main Road', '12 Main Road', true],
  ['12, Main Road', '12 Main Road', true],
  ['House 12, Main Road', '12 Main Road', true],
  ['12 Main Road', 'Main Road 12', true],
  ['12 Main Road', 'In Main Road, house number 12', true],
  ['Main Road 12, Paarl', '12 Main Road', true],
  ['Main Road, 12, Gardens', 'Main Road 12', true],
  ['Main Road, 12, Gardens', '12 Main Road', true],
  ['Kerk Straat 12', 'Help by Kerkstraat 12', true],
  ['7 Kloofnek, Tamboerskloof', 'at 7 Kloofnek', true],
  ['1 Jan Smuts Avenue, Braamfontein', 'Come to 1 Jan Smuts, Braamfontein', true],
  ['1 Jan Smuts Avenue', 'Jan Smuts Avenue 1', true],
  ['Jan Smuts Avenue 1', '1 Jan Smuts Avenue', true],
  ['12 Müller Street', '12 Muller str', true],
  ['14 5th Avenue', '14 5th Ave', true],
  ['1st Floor, 12 Main Road', '12 Main Road', true],
  ['12 Main Road', 'Collect at house 12', true],
  ['12 Main Road', 'We are at no. 12', true],
  ['12 Main Road', 'Paint the wall.\n12\nMain Road', true],
  ['12 Main Road, Gardens, 8001', '12 Main Road', true],
  ['Stand 1234, Extension 7, Cosmo City', 'Stand 1234', true],
  ['1234 Extension 7', '1234 Ext. 7', true],
  ['2211 Zone 6, Diepkloof', 'House 2211', true],
  ['House 2211, Zone 6', '2211 Zone 6', true],
  ['12 NY 108, Gugulethu', '12 NY 108', true],
  ['Plot 45, Rietfontein', 'plot 45', true],
  ['Unit 7 Palm Court, Gardens', 'Come to unit 7 Palm Court', true],
  ['Unit 7, Palm Court, 15 Kloof Nek Road', 'Unit 7, Palm Court', true],
  ['Main Road', 'Meet on Main Rd', true],
  ['Main Road, Gardens, 8001', 'Meet on Main Road', true],
  ['Flat 4, Main Road', 'Meet on Main Road', true],
  ['5th Avenue', 'in 5th ave', true],
  ['Corner of Bree and Church Street, Cape Town, 8001', 'on the corner of Bree and Church St', true],
  ['Cnr Long and Wale Streets, Cape Town', 'Cnr Long and Wale Streets', true],
  ['Cnr Bree & Long, Cape Town', 'cnr. Bree & Long', true],
  ['Groenfontein Farm, Paarl', 'Pick apples at Groenfontein farm', true],
  ['12, Main Road Cape Town 8001', 'Painting at 12, Main Road Cape Town 8001', true],
  ['Flat 4, Main Road, 8001', 'Meet on Main Road', true],
  ['12 Kloof 8001', '12 Kloof', true],
  ['12 NY 108 Gugulethu', 'Meet at 12 NY 108', true],
  ['12, NY 108, Gugulethu', '12 NY 108', true],
  ['Diepkloof Zone 6, 2211', 'Diepkloof Zone 6, 2211', true],
  ['Palm Court, Flat 4, Gardens, Cape Town 8001', 'I live in Palm Court, Flat 4', true],
  ['2211 Zone 6, Diepkloof', 'Come to house 2211 Diepkloof', true],
  ['12 Main Road', 'Come to house 12 in Gardens', true],
  ['12 Main Road', 'It is house 12. Bring gloves', true],
  ['12 Main Road', 'Meet at house 12 opposite the school', true],
  ['12 Main Road', 'Come to house 12 and ring the bell', true],
  ['12 Main Road', 'Clean the block. 12 Main Road', true],
  ['Block H, 1234, Soshanguve', 'Block H, 1234, Soshanguve', true],
  ['1234 Block H, Soshanguve', 'The stand is 1234 block H', true],
  ['1234 Extension 7B, Cosmo City', '1234 Ext. 7B', true],
  ['Palm Court, Flat 4, 12 Main Road', 'Collect the boxes from Palm Court, Flat 4', true],
  ['House 5, Acacia Estate, Cedar Road', 'House 5, Acacia Estate', true],
  ['Room 12, Block A, Student Village', 'Room 12, Block A', true],
  ['Farm Groenfontein, Paarl', 'Picking grapes at Farm Groenfontein, Paarl', true],
  ['Portion 5, Farm Rietfontein 123', 'Farm Rietfontein 123', true],
  ['Farm 123', 'Pick grapes at Farm 123', true],
  ['Flat 4 No. 12, Main Road, Gardens', 'Collect from 12 Main Road', true],
  ['Flat 4 Palm Court Kerkstraat 12', 'Collect from 12 Kerkstraat', true],
  ['1st Floor, 12 Main Road', 'Ring the bell of house 12', true],
  ['1234 Extension 7, Cosmo City', 'Collect at 1234 Ext7', true],
  ['1234 Unit 8, Mabopane', 'Unit 8, 1234', true],
  ['Kloofnek 12, Gardens', 'Come to Kloofnek 12', true],
  ['The Palms 12, Rivonia Road', 'Come to The Palms 12', true],
  ['NY 108, 12', 'Come to 12 NY 108', true],
  ['Site B, Khayelitsha, House 1234', 'Come to Site B, Khayelitsha, House 1234', true],
  ['12 Vilakazi Street, Orlando West', 'Job site - 12A Vilakazi Street', true],
  ['O.R. Tambo Parade, Durban', 'Meet on O.R. Tambo Parade', true],
  ['Bree Street, Cape Town, 8001, South Africa', 'Meet in Bree Street', true],
  ['12 Main Road', 'House 12 has a green gate', true],

  ['12 Main Road', '112 Main Road', false],
  ['12 Main Road', 'Zone 6, Extension 12', false],
  ['12 Main Road', 'Paint a wall near Main Road', false],
  ['House 12, Main Road', 'Paint a wall near Main Road', false],
  ['12 Main Road', 'Set out 12 main course tables', false],
  ['12 Main Road', 'Set up stand 12', false],
  ['12 Main Road', 'Need 12 people from 8 to 12', false],
  ['12 Main Road', 'Help a grade 12 learner', false],
  ['12 Main Road', '', false],
  ['10 Long Street', 'Carry 10 long tables', false],
  ['8 Church Street', 'Clean 8 house windows', false],
  ['1 Jan Smuts Avenue', 'Party on 1 Jan', false],
  ['14 5th Avenue', 'Near 5th Avenue', false],
  ['Corner of Bree and Church Street', 'Near Church Street', false],
  ['Flat 4, 12 Main Road', 'Clean flat 4', false],
  ['Flat 4, 12 Main Road', 'Collect it from 4 Main Road', false],
  ['Unit 7, Gardens', 'Unit 7', false],
  ['Stand 1234, Extension 7, Cosmo City', 'Extension 7, Cosmo City', false],
  ['2211 Zone 6, Diepkloof', 'Zone 6, Diepkloof', false],
  ['12 Main Road, Gardens, Cape Town 8001', 'Gardens, Cape Town 8001', false],
  ['Shop 12, Mall of Africa, Midrand 1686', 'Midrand 1686', false],
  ['Close to the mall', 'Close to the shops', false],
  ['Gardens', 'Gardens', false],
  ['Gardens, Cape Town, 8001', 'Gardens, Cape Town, 8001', false],
  ['1234 Diepkloof Zone 6, 1864', 'Diepkloof Zone 6, 1864', false],
  ['12 NY 108, Gugulethu', 'Pick up at 12 NY 110', false],
  ['2 Long Street', 'Clean the house 2 days a week', false],
  ['2 Long Street', 'Wash the house 2x a week', false],
  ['2 Long Street', 'A house 2.5 km from town', false],
  ['3 Long Street', 'Clean my house: 3 bedrooms, 2 bathrooms', false],
  ['3 Long Street', 'Clean a house, 3-bedroom', false],
  ['12 Main Road', 'No 12 hour shifts', false],
  ['1 Long Street', 'You are the number 1 DJ', false],
  ['Stand 12, Extension 7', 'Set up a stand 12 metres from the gate', false],
  ['2 Long Street', 'Clean the house 2-3 times a week', false],
  ['2 Long Street', 'Clean the house 2 to 3 times a week', false],
  ['12 Main Road', 'Paint block 12 of the parking', false],
  ['12 Main Road, Gardens, 8001', 'Please quote order number 8001', false],
  ['12 NY 108, Gugulethu', 'Near NY 108, Gugulethu', false],
  ['Block H, 1234, Soshanguve', 'Block H, Soshanguve', false],
  ['Farm Groenfontein, Paarl', 'Pick grapes on a farm in Paarl', false],
  ['Farm 12, Paarl', 'A farm 12 km from town', false],
  ['Old Farm Road, Paarl', 'Clean an old farm', false],
  ['12 NY 108, Gugulethu', 'Collect order number 108', false],
  ['Main Road, No. 12', 'Paint a wall near Main Road', false],
  ['Main Road, 12, Gardens', 'Water 12 gardens', false],
  ['at 12 Main Road', 'Start at 12', false],
  ['3 Long Street', 'Build a Wendy house 3 by 4 metres', false],
  ['3 Long Street', 'Build a Wendy house 3m x 4m', false],
  ['2 Long Street', 'Clean the house 2\u20133 times a week', false],
  ['12 Bree Street, Cape Town, 8001, South Africa', 'Cape Town, 8001', false],
];

describe('addressInText', () => {
  const empty = { title: '', description: '', area: '' };

  test.each(rows)('address %j, text %j: refused %s', (address, text, refused) => {
    for (const field of ['title', 'description', 'area'] as const) {
      expect(addressInText({ ...empty, address, [field]: text })).toBe(refused ? field : undefined);
    }
  });

  test('every way to write an address: a copy is refused, the suburb and everyday text pass', () => {
    const refused = (address: string, title: string) => addressInText({ ...empty, address, title }) === 'title';
    const wrong: string[][] = [];
    for (const unit of ['', 'Flat 4', 'Unit 7, Palm Court', 'Palm Court, Flat 4B', 'Unit 9 Block C', '1st Floor']) {
      for (const house of ['12', 'No. 12', 'House No 12', '12A', '12-14', '#12']) {
        for (const street of ['Main Road', 'Jan Smuts Avenue', '5th Avenue', 'Kerkstraat', 'Old Farm Rd', 'The Crescent']) {
          for (const place of [`${house} ${street}`, `${house}, ${street}`, `${street} ${house}`, `${street}, ${house}`]) {
            for (const town of ['', 'Gardens', 'Gardens, Cape Town, 8001']) {
              const address = [unit, place, town].filter(Boolean).join(', ');
              const plain = house.replace(/^\D+/, '');
              const copies = [address, address.replaceAll(',', '').toLowerCase(), `${plain} ${street}`, `${street} ${plain}`, 'house 12'];
              const fine = [town, `near ${street}`, unit.startsWith('Flat') ? unit : '', 'Need 12 people from 8 to 12', 'Wash 12 windows and 4 doors in 2 days'];
              for (const text of copies) if (!refused(address, `Come to ${text}`)) wrong.push([address, text]);
              for (const text of fine) if (refused(address, text)) wrong.push([address, text]);
            }
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  test('names the title first, then the description, then the area; no area is fine', () => {
    const address = '12 Main Road';
    const job = { title: address, description: address, area: address, address };
    expect(addressInText(job)).toBe('title');
    expect(addressInText({ ...job, title: 'Paint' })).toBe('description');
    expect(addressInText({ ...job, title: 'Paint', description: 'A wall' })).toBe('area');
    expect(addressInText({ title: 'Paint', description: 'A wall', area: null, address })).toBeUndefined();
    expect(addressInText({ title: 'Paint', description: 'A wall', address })).toBeUndefined();
  });
});
