import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAlbum, cleanAlbumUrl } from '../src/photos.js';

test('parseAlbum picks photo addresses once each', () => {
  const html = 'x,["https://lh3.googleusercontent.com/pw/AP1abc_D-e",4032,3024,null,null],y["https://lh3.googleusercontent.com/a/ACg8",96,96]' +
    ',["https://lh3.googleusercontent.com/pw/AP1abc_D-e",4032,3024,null],["https://lh3.googleusercontent.com/pw/XYZ123abc",1080,1920]';
  assert.deepEqual(parseAlbum(html), [
    { u: 'https://lh3.googleusercontent.com/pw/AP1abc_D-e', w: 4032, h: 3024 },
    { u: 'https://lh3.googleusercontent.com/pw/XYZ123abc', w: 1080, h: 1920 },
  ]);
});

test('cleanAlbumUrl accepts share links only', () => {
  assert.equal(cleanAlbumUrl(' https://photos.app.goo.gl/AbC123 '), 'https://photos.app.goo.gl/AbC123');
  assert.equal(cleanAlbumUrl('https://photos.google.com/share/AF1Qip?key=abc-1'), 'https://photos.google.com/share/AF1Qip?key=abc-1');
  assert.equal(cleanAlbumUrl(''), '');
  assert.throws(() => cleanAlbumUrl('https://example.com/x'));
  assert.throws(() => cleanAlbumUrl('https://photos.google.com/album/123'));
});
