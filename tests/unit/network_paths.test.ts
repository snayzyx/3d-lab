import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropNetworkPaths, hostOf } from '../../js/util/network_paths.ts';

test('finds the other computer a path leads to, however it is written', () => {
	for (const path of ['\\\\host\\share\\a.png', '//host/share/a.png', '/\\host/a.png', ' //host/a', '/\t/host/a', 'file://host/share/a.png', 'FILE:\\\\host\\a', 'file:////host/share/a']) assert.equal(hostOf(path), 'host', path);
	assert.equal(hostOf('\\\\?\\UNC\\host\\share'), '?', 'the long way of writing one');
	for (const path of ['C:\\a\\b.png', 'C:/a//b.png', '/a/b', 'a/b.png', 'file:///C:/a.png', 'data:image/png;base64,//host/a', 'https://example.org/a.png', '// a remark', '//', '']) assert.equal(hostOf(path), null, path);
});
test('takes them out of what a file says, and leaves the rest', () => {
	const read = () => ({ name: 'a', textures: [{ path: '\\\\host\\s\\a.png', relative_path: 'a.png', source: 'data:x' }], n: 1, none: null });
	assert.deepEqual(dropNetworkPaths(read()), { name: 'a', textures: [{ path: '', relative_path: 'a.png', source: 'data:x' }], n: 1, none: null });
	assert.deepEqual(dropNetworkPaths(read(), 'C:\\models\\a.bbmodel').textures[0].path, '');
	assert.deepEqual(dropNetworkPaths(read(), '//HOST/s/a.bbmodel'), read(), 'a model that lies there itself may');
	assert.equal(dropNetworkPaths(read(), '//other/s/a.bbmodel').textures[0].path, '');
});
