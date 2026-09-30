import test from 'node:test';
import assert from 'node:assert/strict';

import { hasContent, cleanValue, isUnknownText } from '../src/utils/unknownFields.js';

// Mirrors UNKNOWN_HERB_PROFILE in backend2/src/detection.js: the API returns
// "Unknown" for every field it could not determine.
const allUnknownProfile = {
  identification: {
    commonName: 'Unknown',
    scientificName: 'Unknown',
    ndebeleName: 'Unknown',
    shonaName: 'Unknown',
    family: 'Unknown',
    confidenceScore: 'Unknown',
    alternatives: ['Unknown'],
    keyFeatures: ['Unknown'],
  },
  uses: {
    culinary: 'Unknown',
    traditional: 'Unknown',
    medicinalEvidence: 'Unknown',
    preparation: 'Unknown',
    sideEffectsInteractions: 'Unknown',
  },
  safety: {
    classification: 'Unknown',
    toxicParts: 'Unknown',
    symptoms: 'Unknown',
    firstAid: 'Unknown',
    contraindications: 'Unknown',
    legalStatus: 'Unknown',
  },
  lookalikes: {
    dangerousLookalikes: ['Unknown'],
    keyDifferences: ['Unknown'],
    verificationChecklist: ['Unknown'],
  },
  habitatSeason: {
    nativeOrInvasive: 'Unknown',
    range: 'Unknown',
    habitat: 'Unknown',
    season: 'Unknown',
    conservationStatus: 'Unknown',
    ethicalHarvesting: 'Unknown',
  },
};

test('placeholder wording is recognised regardless of case', () => {
  for (const value of ['Unknown', 'unknown', 'UNKNOWN', 'Unknown plant', ' unknown ']) {
    assert.equal(isUnknownText(value), true, value);
  }
  for (const value of ['Not supplied', 'not available', 'N/A', 'none', '--']) {
    assert.equal(isUnknownText(value), true, value);
  }
});

test('real values are not treated as placeholders', () => {
  for (const value of ['Moringa oleifera', 'Unknownaceae', 'None known to be safe', 'Zimbabwe']) {
    assert.equal(isUnknownText(value), false, value);
  }
});

test('answers that merely begin with a placeholder word are preserved', () => {
  // Regression: a prefix match on "none" would drop the correct safety answer
  // "None known to be safe", and one on "unknown" would drop a real taxon.
  assert.equal(hasContent('None known to be safe'), true);
  assert.deepEqual(cleanValue(['None known to be safe']), ['None known to be safe']);
  assert.equal(hasContent('Unknownaceae'), true);
  assert.equal(hasContent('Not known to cause harm in normal food use'), true);
});

test('empty and missing values carry no content', () => {
  assert.equal(hasContent(''), false);
  assert.equal(hasContent('   '), false);
  assert.equal(hasContent(null), false);
  assert.equal(hasContent(undefined), false);
  assert.equal(hasContent([]), false);
  assert.equal(hasContent({}), false);
  assert.equal(hasContent(['Unknown']), false);
});

test('real values carry content', () => {
  assert.equal(hasContent('Aloe vera'), true);
  assert.equal(hasContent(['Unknown', 'Aloe vera']), true);
  assert.equal(hasContent({ a: 'Unknown', b: 'Mint' }), true);
  assert.equal(hasContent(0.82), true);
});

test('an entirely unknown profile collapses to nothing', () => {
  for (const section of Object.values(allUnknownProfile)) {
    assert.equal(hasContent(section), false, JSON.stringify(section).slice(0, 40));
  }
  assert.equal(cleanValue(allUnknownProfile), null);
});

test('known fields survive while unknown siblings are dropped', () => {
  const cleaned = cleanValue({
    commonName: 'Moringa',
    scientificName: 'Moringa oleifera',
    ndebeleName: 'Unknown',
    family: 'Moringaceae',
  });

  assert.deepEqual(cleaned, {
    commonName: 'Moringa',
    scientificName: 'Moringa oleifera',
    family: 'Moringaceae',
  });
});

test('unknown entries are removed from list fields', () => {
  assert.deepEqual(
    cleanValue({ alternatives: ['Unknown', 'Moringa oleifera', 'Unknown'] }),
    { alternatives: ['Moringa oleifera'] },
  );
});

test('a section survives when at least one field is known', () => {
  const profile = {
    ...allUnknownProfile,
    identification: {
      ...allUnknownProfile.identification,
      commonName: 'Zumbani',
      confidenceScore: '92%',
    },
  };

  const cleaned = cleanValue(profile.identification);

  assert.equal(hasContent(cleaned), true);
  assert.equal(cleaned.commonName, 'Zumbani');
  assert.equal('ndebeleName' in cleaned, false);
  assert.equal(hasContent(cleanValue(profile.uses)), false);
});

test('numeric zero is meaningful and must not be dropped', () => {
  assert.equal(hasContent(0), true);
  assert.deepEqual(cleanValue({ score: 0 }), { score: 0 });
  assert.deepEqual(cleanValue([0, 1]), [0, 1]);
});