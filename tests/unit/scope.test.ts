import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkScope } from '../../js/ai/scope.ts';

// sword > (blade > edge, tip), guard ; other
const parents: Record<string, string | null> = { sword: null, blade: 'sword', edge: 'blade', tip: 'blade', guard: 'sword', other: null };
const parentOf = (id: string) => parents[id] ?? null;
const check = (target: any, action: any, id: string | null, face?: any) => checkScope(target, parentOf, action, id, face);
const blade = { nodes: ['blade'], faces: {} };

test('without a target everything is allowed', () => assert.equal(check(null, 'delete', 'other'), null));
test('a targeted group covers itself and its content', () => {
	assert.equal(check(blade, 'shape', 'blade'), null);
	assert.equal(check(blade, 'delete', 'edge'), null);
});
test('neighbours and parents are refused', () => {
	for (const id of ['guard', 'sword', 'other']) assert.match(check(blade, 'shape', id)!, /outside the user's selection/);
	assert.match(check(blade, 'color', 'guard')!, /outside/);
});
test('new parts may go inside the target or beside it, nowhere else', () => {
	assert.equal(check(blade, 'create', 'blade'), null);
	assert.equal(check(blade, 'create', 'sword'), null);
	assert.match(check(blade, 'create', 'guard')!, /outside/);
	assert.match(check(blade, 'create', null)!, /outside/);
	assert.equal(check({ nodes: ['other'], faces: {} }, 'create', null), null);
});
test('a face target allows only the colour of those faces', () => {
	const face = { nodes: ['edge'], faces: { edge: ['up'] } };
	assert.equal(check(face, 'color', 'edge', 'up'), null);
	assert.match(check(face, 'color', 'edge', 'north')!, /face/);
	assert.match(check(face, 'color', 'edge')!, /face/);
	assert.match(check(face, 'shape', 'edge')!, /face/);
	assert.match(check(face, 'delete', 'edge')!, /face/);
	assert.match(check(face, 'create', 'blade')!, /face/);
});
test('a deleted target still says where its replacement goes', () => {
	const gone = { nodes: ['removed'], faces: {}, beside: ['sword'] };
	assert.equal(check(gone, 'create', 'sword'), null);
	assert.match(check(gone, 'create', null)!, /outside/);
});
