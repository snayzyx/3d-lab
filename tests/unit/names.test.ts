import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toNodeName } from '../../js/ai/names.ts';

test('formats that forbid accents and spaces get readable names', () => {
	assert.equal(toNodeName('épée longue', '\\w'), 'epee_longue');
	assert.equal(toNodeName('aile-gauche.1', '\\w.-'), 'aile-gauche.1');
	assert.equal(toNodeName('aile-gauche', '\\w'), 'aile_gauche');
	assert.equal(toNodeName('œil', '\\w'), 'oeil');
});
test('other formats keep the name', () => assert.equal(toNodeName(' épée longue '), 'épée longue'));
test('an unusable name falls back to part', () => {
	assert.equal(toNodeName(''), 'part');
	assert.equal(toNodeName('🗡️', '\\w'), 'part');
});
