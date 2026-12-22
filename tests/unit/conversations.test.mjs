import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ConversationStore } from '../../electron/ai/conversations.js';

test('keeps one conversation per file path', async () => {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lab-conv-'));
	const store = new ConversationStore(path.join(dir, 'sub'));
	assert.equal(await store.load('C:\\a\\é.bbmodel'), null);
	await store.save('C:\\a\\é.bbmodel', { items: [1] });
	await store.save('C:\\b.bbmodel', { items: [2] });
	assert.deepEqual(await store.load('C:\\a\\é.bbmodel'), { items: [1] });
	if (process.platform == 'win32') assert.deepEqual(await store.load('c:/A/é.bbmodel'), { items: [1] });
	await store.save('C:\\a\\é.bbmodel', null);
	assert.equal(await store.load('C:\\a\\é.bbmodel'), null);
	assert.deepEqual(await store.load('C:\\b.bbmodel'), { items: [2] });
});
test('a damaged file counts as no conversation', async () => {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lab-conv-'));
	const store = new ConversationStore(dir);
	await store.save('x', { items: [] });
	await fs.writeFile(path.join(dir, (await fs.readdir(dir))[0]), '{oops');
	assert.equal(await store.load('x'), null);
});
